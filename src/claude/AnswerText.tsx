import { Fragment } from 'react';

/** Shows Claude's answer as text only: paragraphs, "- " lists and **bold**. Never as HTML. */
export function AnswerText({ text }: { text: string }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of text.split('\n')) {
    const item = /^\s*(?:[-*•]|\d+\.)\s+/.exec(line);
    const last = blocks.at(-1);
    if (!line.trim()) blocks.push({ list: false, lines: [] });
    else if (item) {
      if (last?.list) last.lines.push(line.slice(item[0].length));
      else blocks.push({ list: true, lines: [line.slice(item[0].length)] });
    } else if (last && !last.list) last.lines.push(line.replace(/^#+\s*/, ''));
    else blocks.push({ list: false, lines: [line.replace(/^#+\s*/, '')] });
  }
  return blocks
    .filter((block) => block.lines.length > 0)
    .map((block, i) =>
      block.list ? (
        <ul key={i}>
          {block.lines.map((line, j) => (
            <li key={j}>
              <Bold text={line} />
            </li>
          ))}
        </ul>
      ) : (
        <p key={i}>
          <Bold text={block.lines.join(' ')} />
        </p>
      ),
    );
}

function Bold({ text }: { text: string }) {
  return text
    .split(/\*\*(.+?)\*\*/g)
    .map((part, i) =>
      i % 2 ? <strong key={i}>{part}</strong> : <Fragment key={i}>{part.replace(/\*\*/g, '')}</Fragment>,
    );
}
