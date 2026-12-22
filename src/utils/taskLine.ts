export interface TaskLine {
  /** Exact source through the whitespace following the checkbox. */
  prefix: string;
  status: string;
  body: string;
  statusOffset: number;
  bodyOffset: number;
}

/** Markdown tabs advance to the next four-column stop. */
export function markdownColumn(text: string, initial = 0): number {
  let column = initial;
  for (const char of text) column += char === '\t' ? 4 - column % 4 : 1;
  return column;
}

/** Read a native Markdown task without normalizing its list or quote prefix. */
export function parseTaskLine(line: string): TaskLine | null {
  const match = /^([ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])[ \t]+\[)([^\]\r\n])(\][ \t]+)([^\r\n]*)/.exec(line);
  if (!match) return null;
  const bodyOffset = match[1].length + match[2].length + match[3].length;
  return {
    prefix: line.slice(0, bodyOffset),
    status: match[2],
    body: match[4],
    statusOffset: match[1].length,
    bodyOffset
  };
}

/**
 * Indented continuation lines owned by a task, inside the same quote. Blank
 * lines between description lines belong to the task; trailing ones do not.
 * Inside a fenced code block blank lines never end the description.
 */
export function countTaskDescriptionLines(lines: string[], taskIndex = 0): number {
  const source = lines[taskIndex] ?? '';
  if (!parseTaskLine(source)) return 0;
  const quotePrefix = source.match(/^[ \t]*(?:>[ \t]*)+/)?.[0] ?? '';
  const depth = (quotePrefix.match(/>/g) ?? []).length;
  const quote = new RegExp(`^[ \\t]*(?:>[ \\t]?){${depth}}`);
  const unwrap = (line: string) => depth ? line.replace(quote, '') : line;
  const indentation = (line: string) => markdownColumn(line.match(/^[ \t]*/)[0]);
  const unwrapped = unwrap(source);
  const task = parseTaskLine(unwrapped);
  const contentIndent = markdownColumn(unwrapped.slice(0, task.statusOffset - 1));
  // Blank lines count only when a later description line follows them, so
  // trailing blanks stay outside the task's span.
  // A blank run is bridged only below the deepest list item content column
  // plus four; deeper text is indented code and is left alone.
  let count = 0;
  let pendingBlanks = 0;
  let deepest = contentIndent;
  let fence = '';
  for (let i = taskIndex + 1; i < lines.length; i++) {
    if (depth && !quote.test(lines[i])) break;
    const line = unwrap(lines[i]);
    if (!line.trim()) {
      pendingBlanks++;
      continue;
    }
    const indent = indentation(line);
    if (indent < contentIndent) break;
    if (!fence && pendingBlanks && indent >= deepest + 4) break;
    count += pendingBlanks + 1;
    pendingBlanks = 0;
    const text = line.trim();
    if (fence) {
      if (text.startsWith(fence) && /^(`+|~+)$/.test(text)) fence = '';
      continue;
    }
    const code = text.replace(/^(?:[-*+]|\d+[.)])[ \t]+/, '');
    fence = /^(?:`{3,}(?!.*`)|~{3,})/.exec(code)?.[0] ?? '';
    const marker = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/.exec(line);
    if (marker) deepest = Math.max(deepest, markdownColumn(marker[0]));
  }
  return count;
}

/**
 * Pick the task line for an identity that may be written on several lines.
 * A single match is returned as is. With duplicates, the cached start line is
 * accepted only when it is one of the matches AND the text there (the whole
 * span for multi-line tasks) equals the known source snapshot exactly AND no
 * other match also equals it (identical copies cannot be told apart, so a
 * stale cached line could land on the wrong one). Text alone never
 * disambiguates. No snapshot, or any mismatch, returns null.
 */
export function pickDuplicateIdentityMatch(
  matches: number[], cachedStart: number | null | undefined,
  snapshot: string | null | undefined, textAt: (start: number) => string
): number | null {
  if (matches.length === 1) return matches[0];
  if (matches.length === 0 || snapshot == null || cachedStart == null) return null;
  if (!matches.includes(cachedStart) || textAt(cachedStart) !== snapshot) return null;
  return matches.filter(index => textAt(index) === snapshot).length === 1 ? cachedStart : null;
}
