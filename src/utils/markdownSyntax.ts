/** Protect inline Markdown while extracting TaskCard metadata. This only
 * separates literal/link syntax from task fields; Obsidian renders Markdown.
 * Placeholders also retain spaces inside code while task fields normalize.
 */
/** Yield the non-overlapping matches of `pattern` that start at a whole
 * delimiter run. `startChars` must match every character a `pattern` match
 * can begin with: positions holding any other character cannot start a match,
 * so the scan jumps straight to the next candidate instead of running the
 * sticky regex at every index (this scan dominated task indexing time).
 */
export function* wholeDelimiterMatches(source: string, pattern: RegExp, startChars: RegExp) {
  const anchored = new RegExp(pattern.source, pattern.flags.replace('g', 'y'));
  const candidates = new RegExp(startChars.source, 'g');
  for (let index = 0; index < source.length;) {
    candidates.lastIndex = index;
    const candidate = candidates.exec(source);
    if (!candidate) return;
    index = candidate.index;
    const delimiter = source[index];
    if ((delimiter === '`' || delimiter === '$') && source[index - 1] === delimiter) {
      // Skip partial runs before matching to avoid retrying every suffix.
      index++;
      continue;
    }
    anchored.lastIndex = index;
    const match = anchored.exec(source);
    if (match) {
      yield match;
      index = anchored.lastIndex;
    } else {
      index++;
    }
  }
}

function inlineLinkRanges(source: string) {
  const ranges: Array<{ from: number; to: number }> = [];
  function closingDelimiter(from: number, open: string, close: string, codeInLabel = false) {
    let depth = 1;
    for (let i = from + 1; i < source.length; i++) {
      if (source[i] === '\n') return -1;
      if (source[i] === '\\') { i++; continue; }
      if (codeInLabel && source[i] === '`') {
        const code = source.slice(i).match(/^(`+)(?!`)[^\n]*?[^`\n]\1(?!`)/);
        if (code) { i += code[0].length - 1; continue; }
      }
      if (source[i] === open) depth++;
      if (source[i] === close && --depth === 0) return i;
    }
    return -1;
  }
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\\') { i++; continue; }
    if (source[i] !== '[') continue;
    const labelEnd = closingDelimiter(i, '[', ']', true);
    if (labelEnd < 0) continue;
    // Inline fields remain metadata; other bracket labels may be shortcut,
    // collapsed or full reference links. Their label text stays in place even
    // when the corresponding definition lives elsewhere in the note.
    const label = source.slice(i + 1, labelEnd);
    const footnote = source[i - 1] === '^';
    const explicitLink = source[labelEnd + 1] === '(' || source[labelEnd + 1] === '[';
    if (!footnote && !explicitLink &&
        (/^[A-Za-z][A-Za-z0-9_-]*::/.test(label) || label.trim().length <= 1)) continue;
    let destinationEnd = labelEnd;
    if (source[labelEnd + 1] === '(') {
      destinationEnd = closingDelimiter(labelEnd + 1, '(', ')');
      if (destinationEnd < 0) continue;
    } else if (source[labelEnd + 1] === '[') {
      const referenceEnd = closingDelimiter(labelEnd + 1, '[', ']');
      if (referenceEnd >= 0) destinationEnd = referenceEnd;
    }
    ranges.push({ from: /[!^]/.test(source[i - 1] ?? '') ? i - 1 : i, to: destinationEnd + 1 });
    i = destinationEnd;
  }
  return ranges;
}

export function protectMarkdownSyntax(source: string, options: {
  legacyNotation?: { start: string; end: string };
} = {}) {
  const fragments: string[] = [];
  const ranges: Array<{ from: number; to: number }> = [];
  let prefix = '\uE000';
  while (source.includes(prefix)) prefix += '\uE000';
  // Backtick delimiters must have the same length. Link destinations support
  // parentheses, wikilinks include aliases/anchors, and escapes are literal.
  const protectedSyntax = /\\[\s\S]|(`+)(?!`)[\s\S]*?[^`]\1(?!`)|!?\[\[(?:\\.|[^\]])*\]\]|%%[\s\S]*?%%|<!--[\s\S]*?-->|<[^>\n]+>|https?:\/\/[^\s<>\])]+|\$\$(?!\$)(?:\\.|[^$]|\$(?!\$))*?\$\$(?!\$)|\$(?!\$)(?:\\.|[^$\n])+\$(?!\$)|==(?=\S)(?:\\.|[^\n])*?\S==/g;
  // First characters of every protectedSyntax alternative, in order.
  const protectedSyntaxStart = /[\\`![%<h$=]/;
  const candidates = [...wholeDelimiterMatches(source, protectedSyntax, protectedSyntaxStart)]
    .filter(match => {
      const legacy = options.legacyNotation;
      return !legacy?.start || !legacy.end ||
        !match[0].startsWith(legacy.start) || !match[0].endsWith(legacy.end);
    })
    .map(match => ({ from: match.index, to: match.index + match[0].length }));
  candidates.push(...inlineLinkRanges(source));
  candidates.sort((a, b) => a.from - b.from || b.to - a.to);
  let text = '';
  let cursor = 0;
  for (const range of candidates) {
    if (range.from < cursor) continue;
    const fragment = source.slice(range.from, range.to);
    ranges.push(range);
    const index = fragments.push(fragment) - 1;
    text += source.slice(cursor, range.from) + `${prefix}${index}\uE001`;
    cursor = range.to;
  }
  text += source.slice(cursor);
  return {
    text,
    contains(position: number) { return ranges.some(range => range.from <= position && position < range.to); },
    restore(value: string) {
      return value.replace(new RegExp(`${prefix}(\\d+)\uE001`, 'g'), (_, index) => fragments[Number(index)]);
    }
  };
}

/** Dataview scans innerHTML for fields, even inside code. Shield its delimiter
 * during native rendering, then restore only code text after postprocessing.
 * The stored source and rendered formatting remain untouched.
 */
export function protectCodeFields(source: string) {
  let marker = '\uE002';
  while (source.includes(marker)) marker += '\uE002';
  const codeSyntax = /\\[\s\S]|(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g;
  let markdown = '';
  let cursor = 0;
  for (const match of wholeDelimiterMatches(source, codeSyntax, /[\\`]/)) {
    const fragment = match[0];
    markdown += source.slice(cursor, match.index) +
      (fragment.startsWith('`') && !fragment.includes('\n')
        ? fragment.replace(/::/g, marker) : fragment);
    cursor = match.index + fragment.length;
  }
  markdown += source.slice(cursor);
  return {
    markdown,
    restore(host: HTMLElement) {
      for (const code of host.querySelectorAll('code')) {
        const walker = host.ownerDocument.createTreeWalker(code, 4 /* SHOW_TEXT */);
        let text: Node | null;
        while ((text = walker.nextNode())) text.nodeValue = text.nodeValue.split(marker).join('::');
      }
    }
  };
}
