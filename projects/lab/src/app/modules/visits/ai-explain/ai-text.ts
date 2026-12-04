/** A run of an AI answer's line: plain, or between `**`. */
export interface AiTextPart {
  text: string;
  bold: boolean;
}

/** One line of an AI answer, as the dialog draws it. */
export interface AiTextBlock {
  kind: 'heading' | 'bullet' | 'paragraph';
  parts: AiTextPart[];
}

/**
 * An AI answer's text as headings, bullets and paragraphs, with its `**bold**`
 * — the little Markdown a model writes — drawn as elements, never as HTML: the
 * text is a provider's, and nothing in it is trusted as markup. Blank lines
 * separate; anything else is a paragraph, with the markers taken off.
 */
export function aiTextBlocks(text: string): AiTextBlock[] {
  const blocks: AiTextBlock[] = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^[-*_]{3,}$/.test(line)) continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const bullet = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (heading) blocks.push({ kind: 'heading', parts: parts(heading[1]) });
    else if (bullet) blocks.push({ kind: 'bullet', parts: parts(bullet[1]) });
    else blocks.push({ kind: 'paragraph', parts: parts(line) });
  }
  return blocks;
}

/** A line's runs, split on `**`; an unpaired marker is kept as text. */
function parts(line: string): AiTextPart[] {
  const pieces = line.split('**');
  if (pieces.length % 2 === 0) return [{ text: line.replace(/\*\*/g, ''), bold: false }];
  return pieces.map((text, index) => ({ text, bold: index % 2 === 1 })).filter((part) => part.text !== '');
}
