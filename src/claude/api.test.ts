import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ask, checkKey, createClient, sendable, type AskOptions, type ProblemKind } from './api';
import { chatLines, knownDistances, questionMessage } from './chat';
import { SYSTEM_PROMPT } from './prompt';

// A stand-in for api.anthropic.com, so no test needs a key, a connection or money.
type Reply = { status?: number; body: string; type?: string } | 'no signal' | 'hangs';
type Block = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: unknown };

const event = (data: { type: string }) => `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;

function streamed(blocks: Block[], stop: string, { cutShort = false } = {}): Reply {
  const usage = { input_tokens: 1000, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const events = [
    {
      type: 'message_start',
      message: {
        id: 'm',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-6',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage,
      },
    },
    ...blocks.flatMap((block, index) => [
      {
        type: 'content_block_start',
        index,
        content_block: block.type === 'text' ? { type: 'text', text: '' } : { ...block, input: {} },
      },
      {
        type: 'content_block_delta',
        index,
        delta:
          block.type === 'text'
            ? { type: 'text_delta', text: block.text }
            : { type: 'input_json_delta', partial_json: JSON.stringify(block.input) },
      },
      { type: 'content_block_stop', index },
    ]),
    {
      type: 'message_delta',
      delta: { stop_reason: stop, stop_sequence: null },
      usage: { ...usage, output_tokens: 500 },
    },
    { type: 'message_stop' },
  ];
  return { body: (cutShort ? events.slice(0, -2) : events).map(event).join(''), type: 'text/event-stream' };
}

const apiError = (status: number, type: string, message: string): Reply => ({
  status,
  body: JSON.stringify({ type: 'error', error: { type, message } }),
});

function fakeClaude(...replies: Reply[]) {
  const sent: { url: string; headers: Headers; body: any }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    sent.push({
      url: String(url),
      headers: new Headers(init.headers),
      body: init.body ? JSON.parse(String(init.body)) : null,
    });
    const reply = replies[Math.min(sent.length, replies.length) - 1]!;
    if (reply === 'no signal') throw new TypeError('Failed to fetch');
    if (reply === 'hangs') {
      const body = new ReadableStream({
        start: (c) => init.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))),
      });
      return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
    }
    return new Response(reply.body, {
      status: reply.status ?? 200,
      headers: { 'content-type': reply.type ?? 'application/json' },
    });
  });
  return sent;
}

const client = (streamIdleTimeout = 5000) => createClient('sk-ant-made-up', { maxRetries: 0, streamIdleTimeout });
const base = (over: Partial<AskOptions> = {}): AskOptions => ({
  client: client(),
  messages: [questionMessage('What club?', null)],
  data: { rounds: [], clubs: [{ id: 'a', name: '7 iron', carryYards: 145, order: 0 }] },
  quick: true,
  signal: new AbortController().signal,
  canSpend: () => true,
  onSpend: () => {},
  onText: () => {},
  ...over,
});
const fails = (options: AskOptions, kind: ProblemKind) => expect(ask(options)).rejects.toMatchObject({ kind });

afterEach(() => vi.unstubAllGlobals());

describe('ask', () => {
  it('sends the question and returns the answer', async () => {
    const sent = fakeClaude(streamed([{ type: 'text', text: 'Hit 7 iron.' }], 'end_turn'));
    const seen: string[] = [];
    let spent = 0;
    const messages = await ask(base({ onText: (t) => seen.push(t), onSpend: (d) => (spent += d) }));
    expect(sent[0]!.url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    expect(sent[0]!.headers.get('authorization')).toBe('Bearer sk-ant-made-up');
    expect(sent[0]!.body).toMatchObject({
      model: 'claude-opus-5-6',
      system: SYSTEM_PROMPT,
      output_config: { effort: 'low' },
      stream: true,
    });
    expect(JSON.stringify(sent[0]!.body)).not.toContain('sk-ant-made-up');
    expect(seen).toEqual(['Hit 7 iron.']);
    expect(spent).toBeCloseTo(0.014);
    expect(chatLines(messages)).toEqual([
      { from: 'golfer', text: 'What club?' },
      { from: 'claude', text: 'Hit 7 iron.' },
    ]);
  });

  it('looks up data Claude asks for and allows those distances in the answer', async () => {
    const sent = fakeClaude(
      streamed([{ type: 'tool_use', id: 't1', name: 'get_club_stats', input: {} }], 'tool_use'),
      streamed([{ type: 'text', text: 'Your 7 iron carries 145 yards.' }], 'end_turn'),
    );
    const messages = await ask(base());
    expect(sent[1]!.body.messages.at(-1).content[0]).toMatchObject({
      type: 'tool_result',
      tool_use_id: 't1',
      is_error: false,
    });
    expect(knownDistances(messages).yards.has(145)).toBe(true);
    expect(chatLines(messages)).toHaveLength(2);
  });

  it('sends back only what is accepted after a second model took over', () => {
    const reply = ['thinking', 'text', 'tool_use', 'fallback', 'thinking', 'tool_use'].map((type, n) => ({ type, n }));
    const kept = sendable(reply as unknown as Parameters<typeof sendable>[0]) as unknown as typeof reply;
    expect(kept.map((block) => block.n)).toEqual([1, 3, 4, 5]);
    expect(sendable(reply.slice(4) as unknown as Parameters<typeof sendable>[0])).toHaveLength(2);
  });

  it('checks the limit before every paid request', async () => {
    const sent = fakeClaude(streamed([{ type: 'tool_use', id: 't1', name: 'get_club_stats', input: {} }], 'tool_use'));
    let spent = 0;
    await fails(base({ canSpend: () => spent === 0, onSpend: (d) => (spent += d) }), 'limit');
    expect(sent).toHaveLength(1);
  });

  it('counts the cost of an answer that lost signal part-way, and does not save it', async () => {
    fakeClaude(streamed([{ type: 'text', text: 'Hit' }], 'end_turn', { cutShort: true }));
    let spent = 0;
    const messages = [questionMessage('What club?', null)];
    await expect(ask(base({ messages, onSpend: (d) => (spent += d) }))).rejects.toBeTruthy();
    // The real size never arrives, so it is counted as a long answer: 1,000 tokens in and 4,000 out.
    expect(spent).toBeCloseTo(0.084);
    expect(messages).toHaveLength(1);
  });

  it('gives up when nothing arrives', async () => {
    fakeClaude('hangs');
    await fails(base({ client: client(30) }), 'offline');
  });

  it('stops when asked', async () => {
    fakeClaude('hangs');
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 20);
    await fails(base({ signal: stop.signal }), 'stopped');
  });

  it.each<[string, Reply, ProblemKind]>([
    ['no signal', 'no signal', 'offline'],
    ['a rejected key', apiError(401, 'authentication_error', 'invalid x-api-key'), 'key'],
    [
      'no credit',
      apiError(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.'),
      'credit',
    ],
    ['rate limits', apiError(429, 'rate_limit_error', 'slow down'), 'busy'],
    ['overload', apiError(529, 'overloaded_error', 'Overloaded'), 'busy'],
    ['a refusal', streamed([], 'refusal'), 'refused'],
    ['a cut-off answer', streamed([{ type: 'text', text: 'Well' }], 'max_tokens'), 'cut-off'],
    [
      'an overload part-way',
      {
        body: event({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } } as never),
        type: 'text/event-stream',
      },
      'busy',
    ],
  ])('explains %s', async (_name, reply, kind) => {
    fakeClaude(reply);
    await fails(base(), kind);
  });
});

it('checks a key without generating anything', async () => {
  const sent = fakeClaude({ body: JSON.stringify({ id: 'claude-opus-5-6', type: 'model' }) });
  await checkKey(client());
  expect(sent[0]!.url).toContain('/v1/models/claude-opus-5-6');
});
