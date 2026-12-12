export type Page = { page: number; text: string };
export type Chunk = { page: number; content: string };

const MAX_CHARS = 2000;

/** A line that looks like a table row: tab-separated, pipe-separated, or 3+ columns split by wide gaps. */
export function isTableRow(line: string) {
  return line.includes("\t") || (line.match(/\|/g)?.length ?? 0) >= 2 || line.trim().split(/\s{2,}/).length >= 3;
}

/** Split a line longer than MAX_CHARS at sentence ends (or spaces), so no chunk exceeds the embedding input limit. */
export function splitLongLine(line: string, max = MAX_CHARS): string[] {
  const parts: string[] = [];
  let rest = line;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    let cut = Math.max(window.lastIndexOf(". "), window.lastIndexOf("? "), window.lastIndexOf("! "));
    if (cut < max / 2) cut = window.lastIndexOf(" ");
    if (cut < max / 2) cut = max - 1; // no good boundary: hard cut
    parts.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1);
  }
  if (rest.trim()) parts.push(rest.trim());
  return parts;
}

/**
 * Page-aware chunker. Never crosses a page (so every chunk has one exact page), keeps lines whole except
 * lines longer than MAX_CHARS, which are split on sentence or space boundaries, and when a table continues
 * into a new chunk, repeats the table's header row so the rows keep their meaning.
 */
export function chunkPages(pages: Page[]): Chunk[] {
  const chunks: Chunk[] = [];
  for (const { page, text } of pages) {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+$/, ""))
      .filter((l) => l.trim())
      .flatMap((l) => splitLongLine(l));
    let buf: string[] = [];
    let size = 0;
    let tableHeader: string | null = null;
    let prevWasTable = false;

    const flush = () => {
      if (buf.length) chunks.push({ page, content: buf.join("\n") });
      buf = [];
      size = 0;
    };

    for (const line of lines) {
      const table = isTableRow(line);
      if (table && !prevWasTable) tableHeader = line;
      if (!table) tableHeader = null;

      if (size + line.length > MAX_CHARS && buf.length) {
        flush();
        if (table && tableHeader && tableHeader !== line) {
          buf.push(tableHeader);
          size += tableHeader.length;
        }
      }
      buf.push(line);
      size += line.length + 1;
      prevWasTable = table;
    }
    flush();
  }
  return chunks;
}
