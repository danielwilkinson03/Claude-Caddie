import type Anthropic from '@anthropic-ai/sdk';
import { collectHisWords, collectTyped, collectYards, type KnownDistances } from './distanceGuard';

type MessageParam = Anthropic.Beta.BetaMessageParam;

/** A saved conversation. `messages` is exactly what the API needs to continue it. */
export interface Chat {
  id: string;
  title: string;
  roundId: string | null;
  createdAt: number;
  updatedAt: number;
  messages: MessageParam[];
}

export interface ChatLine {
  from: 'golfer' | 'claude';
  text: string;
}

const DATA_START = '<app_data>';
const DATA_END = '</app_data>';

export function questionMessage(question: string, appData: unknown): MessageParam {
  return {
    role: 'user',
    content: [
      // "<" is escaped so that no saved name can close the app_data block early.
      ...(appData === null
        ? []
        : [{ type: 'text' as const, text: DATA_START + JSON.stringify(appData).replace(/</g, '\\u003c') + DATA_END }]),
      { type: 'text' as const, text: question },
    ],
  };
}

const isAppData = (text: string) => text.startsWith(DATA_START) && text.endsWith(DATA_END);

function parse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null; // an error message rather than data
  }
}

/** Every distance this conversation has been given, so answers can be checked against them. */
export function knownDistances(messages: MessageParam[]): KnownDistances {
  const known: KnownDistances = { yards: new Set(), typed: new Set() };
  for (const message of messages) {
    if (message.role !== 'user' || !Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (block.type === 'tool_result' && typeof block.content === 'string') {
        collectYards(parse(block.content), known.yards);
        collectHisWords(parse(block.content), known.typed);
      } else if (block.type === 'text') {
        if (isAppData(block.text)) {
          collectYards(parse(block.text.slice(DATA_START.length, -DATA_END.length)), known.yards);
          collectHisWords(parse(block.text.slice(DATA_START.length, -DATA_END.length)), known.typed);
        } else {
          collectTyped(block.text, known.typed);
        }
      }
    }
  }
  return known;
}

/** The conversation as shown on screen, without app data, lookups or thinking. */
export function chatLines(messages: MessageParam[]): ChatLine[] {
  const lines: ChatLine[] = [];
  for (const message of messages) {
    if (!Array.isArray(message.content)) continue;
    const text = message.content
      .flatMap((block) => (block.type === 'text' && !isAppData(block.text) ? [block.text] : []))
      .join('')
      .trim();
    if (!text) continue;
    const from = message.role === 'user' ? 'golfer' : 'claude';
    const last = lines.at(-1);
    if (from === 'claude' && last?.from === 'claude') last.text += '\n\n' + text;
    else lines.push({ from, text });
  }
  return lines;
}

export function titleFor(question: string): string {
  const flat = question.replace(/\s+/g, ' ').trim();
  return flat.length > 60 ? flat.slice(0, 57) + '...' : flat;
}
