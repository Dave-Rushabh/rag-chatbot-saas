export interface PagePassage {
  page: number;
  text: string;
}

/**
 * Splits the text of each page into passages of at most `size` characters.
 *
 * - A passage never crosses a page, so the page number shown to a visitor is always right.
 * - It ends at the end of a sentence where possible.
 * - The last sentence is repeated at the start of the next passage, so that a fact next to
 *   a border keeps its context.
 */
export function splitPages(pages: string[], size = 800): PagePassage[] {
  return pages.flatMap((raw, index) =>
    splitText(clean(raw), size).map((text) => ({ page: index + 1, text })),
  );
}

/** Removes control characters (PostgreSQL refuses some of them) and extra spaces. */
function clean(text: string): string {
  return text
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitText(text: string, size: number): string[] {
  const sentences = (text.match(/.+?(?:[.!?]+(?=\s)|$)\s*/gu) ?? []).flatMap((sentence) =>
    cutLong(sentence.trim(), size),
  );
  const passages: string[] = [];
  let current: string[] = [];
  let length = 0;
  for (const sentence of sentences) {
    if (current.length > 0 && length + sentence.length + 1 > size) {
      passages.push(current.join(' '));
      const last = current.at(-1) ?? '';
      const repeat = last.length <= size / 4 && last.length + sentence.length + 1 <= size;
      current = repeat ? [last] : [];
      length = repeat ? last.length : 0;
    }
    length += sentence.length + (current.length > 0 ? 1 : 0);
    current.push(sentence);
  }
  if (current.length > 0) passages.push(current.join(' '));
  return passages;
}

/** A "sentence" longer than a passage, such as a table, is cut between words. */
function cutLong(sentence: string, size: number): string[] {
  const parts: string[] = [];
  let rest = sentence;
  while (rest.length > size) {
    const space = rest.lastIndexOf(' ', size);
    const end = space > 0 ? space : size;
    parts.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}
