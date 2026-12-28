import Anthropic, { type ClientOptions } from '@anthropic-ai/sdk';
import { SYSTEM_PROMPT } from './prompt';
import { costOf } from './spending';
import { TOOLS, runTool, type GameData } from './tools';

type MessageParam = Anthropic.Beta.BetaMessageParam;

export const MODEL = 'claude-opus-5-6';
const MAX_LOOKUPS = 8;

export type ProblemKind = 'offline' | 'key' | 'credit' | 'limit' | 'busy' | 'refused' | 'cut-off' | 'stopped' | 'other';

const PROBLEM_TEXT: Record<ProblemKind, string> = {
  offline: "Couldn't reach Claude. Check your signal and try again.",
  key: 'Claude rejected the saved key. Add a new one in Settings.',
  credit: 'Your Claude credit has run out. Add more at platform.claude.com, or wait for your plan to refill it.',
  limit: "You've reached the monthly limit you set for Claude. You can change it in Settings.",
  busy: 'Claude is busy right now. Try again in a minute.',
  refused: "Claude couldn't answer that one. Try asking it another way.",
  'cut-off': 'The answer was cut short. Try a narrower question.',
  stopped: 'Stopped.',
  other: 'Something went wrong talking to Claude. Try again.',
};

export class ClaudeProblem extends Error {
  readonly kind: ProblemKind;
  constructor(kind: ProblemKind) {
    super(PROBLEM_TEXT[kind]);
    this.kind = kind;
  }
}

export function toProblem(error: unknown): ClaudeProblem {
  if (error instanceof ClaudeProblem) return error;
  if (error instanceof Anthropic.APIUserAbortError) return new ClaudeProblem('stopped');
  if (error instanceof Anthropic.APIConnectionError) return new ClaudeProblem('offline');
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new ClaudeProblem('key');
  }
  if (error instanceof Anthropic.APIError) {
    // The API has no separate error class for an empty balance, only this wording.
    if (error.status === 402 || /credit balance/i.test(error.message)) return new ClaudeProblem('credit');
    if (error.status === 429 || error.status === 529 || (error.status ?? 0) >= 500) return new ClaudeProblem('busy');
    // An error sent part-way through a stream has no status.
    if (error.status === undefined) return new ClaudeProblem('busy');
    return new ClaudeProblem('other');
  }
  // Losing signal part-way through an answer surfaces as a plain fetch or stream error.
  return new ClaudeProblem('offline');
}

export function createClient(apiKey: string, options: ClientOptions = {}): Anthropic {
  return new Anthropic({
    apiKey,
    // Weak signal can leave a connection open with nothing arriving. Say so instead of waiting
    // the default minutes.
    timeout: 30_000,
    streamIdleTimeout: 45_000,
    maxRetries: 1,
    ...options,
    // Allowed because the key is Daniel's own, typed on his phone, and used only there.
    dangerouslyAllowBrowser: true,
  });
}

/** Free: looks the model up without generating anything. */
export async function checkKey(client: Anthropic): Promise<void> {
  try {
    await client.models.retrieve(MODEL);
  } catch (error) {
    throw toProblem(error);
  }
}

/** An answer cut short never reports its output, so assume this much, which is more than a usual answer. */
const CUT_SHORT_TOKENS = 4_000;

/**
 * The part of a reply that may be sent back. When a second model took over midway, the first one's thinking and
 * lookups are refused, but its text and the marker between them must stay.
 */
export function sendable(content: Anthropic.Beta.BetaContentBlock[]): Anthropic.Beta.BetaContentBlock[] {
  const handover = content.map((block) => block.type).lastIndexOf('fallback');
  return content.filter((block, i) => i >= handover || block.type === 'text' || block.type === 'fallback');
}

export interface AskOptions {
  client: Anthropic;
  /** The conversation, ending with the new question. */
  messages: MessageParam[];
  data: GameData;
  /** Mid-round questions trade some depth for a faster answer. */
  quick: boolean;
  signal: AbortSignal;
  /** Called before every paid request. */
  canSpend: () => boolean;
  onSpend: (dollars: number) => void;
  /** All answer text so far, and the conversation it should be checked against. */
  onText: (text: string, messages: MessageParam[]) => void;
}

/**
 * Asks one question, running any lookups Claude asks for, and returns the whole
 * conversation including the answer. On failure it throws a ClaudeProblem and the
 * caller keeps its original conversation, so a half-finished turn is never saved.
 */
export async function ask(options: AskOptions): Promise<MessageParam[]> {
  const { client, data, quick, signal, canSpend, onSpend, onText } = options;
  const messages = [...options.messages];
  let earlierText = '';

  for (let turn = 0; turn < MAX_LOOKUPS; turn++) {
    if (signal.aborted) throw new ClaudeProblem('stopped');
    if (!canSpend()) throw new ClaudeProblem('limit');

    const stream = client.beta.messages.stream(
      {
        model: MODEL,
        max_tokens: 16_000,
        system: SYSTEM_PROMPT,
        tools: TOOLS,
        messages,
        cache_control: { type: 'ephemeral' },
        output_config: { effort: quick ? 'low' : 'medium' },
        // An app update can change the prompt or lookups between two questions of a saved
        // chat. That makes old thinking unusable, and this drops it instead of failing.
        thinking: { type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'drop_block' } },
        fallbacks: 'default',
        betas: ['thinking-binding-controls-2026-08-01', 'server-side-fallback-2026-07-01'],
      },
      { signal },
    );

    let text = '';
    let usage: Anthropic.Beta.BetaUsage | null = null;
    let finished = false;
    stream.on('streamEvent', (event, soFar) => {
      if (event.type === 'message_delta') finished = true;
      usage = soFar.usage;
    });
    stream.on('text', (delta) => {
      text += delta;
      onText(earlierText + text, messages);
    });

    let reply: Anthropic.Beta.BetaMessage;
    try {
      reply = await stream.finalMessage();
    } catch (error) {
      throw toProblem(error);
    } finally {
      // An interrupted answer is still billed for what was produced.
      if (usage) {
        const seen: Anthropic.Beta.BetaUsage = usage;
        onSpend(costOf(finished ? seen : { ...seen, output_tokens: Math.max(seen.output_tokens, CUT_SHORT_TOKENS) }));
      }
    }

    if (reply.stop_reason === 'refusal') throw new ClaudeProblem('refused');
    if (!['end_turn', 'stop_sequence', 'tool_use'].includes(reply.stop_reason ?? ''))
      throw new ClaudeProblem('cut-off');
    const content = sendable(reply.content);
    messages.push({ role: 'assistant', content });

    if (reply.stop_reason !== 'tool_use') {
      if (!(earlierText + text).trim()) throw new ClaudeProblem('other');
      return messages;
    }

    messages.push({
      role: 'user',
      content: content
        .filter((block) => block.type === 'tool_use')
        .map((block) => {
          const result = runTool(block.name, block.input, data);
          return { type: 'tool_result', tool_use_id: block.id, content: result.content, is_error: result.isError };
        }),
    });
    if (text.trim()) earlierText += text + '\n\n';
  }
  throw new ClaudeProblem('other');
}
