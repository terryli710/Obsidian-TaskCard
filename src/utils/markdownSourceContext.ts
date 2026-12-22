import { blockStructureParser } from './markdownBlocks';
import { parseTaskLine } from './taskLine';

const blocks = blockStructureParser();
const blank = (text: string) => text.replace(/[^\r\n]/g, ' ');

type Token = ReturnType<typeof blocks.parse>[number];
interface SourceRange { from: number; to: number }

export interface MarkdownSourceContext {
  taskLines: Set<number>;
  maskedLines: string[];
  unsafeRewriteLines: Set<number>;
}

/** Locate actual source list items, retaining UTF-16 line/column geometry.
 * Markdown's block parser owns list nesting, callouts/quotes and code fences;
 * mask Obsidian's additional frontmatter and comment syntax before discovery.
 */
export function markdownSourceContext(lines: readonly string[]): MarkdownSourceContext {
  const visibleLines = [...lines];
  if (/^\uFEFF?---\s*$/.test(lines[0] ?? '')) {
    let end = 1;
    while (end < lines.length && !/^(?:---|\.\.\.)\s*$/.test(lines[end])) end++;
    for (let i = 0; i <= Math.min(end, lines.length - 1); i++) visibleLines[i] = blank(lines[i]);
  }
  const source = visibleLines.join('\n');
  const starts: number[] = [];
  let offset = 0;
  for (const line of visibleLines) { starts.push(offset); offset += line.length + 1; }
  let parsedText: string;
  let tokens: Token[];
  let inlineBlocks: SourceRange[];
  let code: SourceRange[];
  const updateBlocks = (visible: string) => {
    parsedText = visible;
    tokens = blocks.parse(visible, {});
    const rangesOf = (wanted: (token: Token) => boolean) => tokens
      .filter(token => wanted(token) && token.map)
      .map(token => ({ from: starts[token.map[0]], to: starts[token.map[1]] ?? source.length }));
    inlineBlocks = rangesOf(token => token.type === 'inline');
    code = rangesOf(token => token.type === 'fence' || token.type === 'code_block');
  };
  updateBlocks(source);

  const unsafeRewriteLines = new Set<number>();
  // Everything between two of these characters is copied as it stands, so the
  // scan jumps from one to the next. Both block lists are in document order
  // and the scan only moves forward: a cursor into each replaces a search.
  const special = /[\\`%<]/g;
  let codeIndex = 0;
  let inlineIndex = 0;
  let lineIndex = 0;
  const masked: string[] = [];
  for (let i = 0; i < source.length;) {
    while (codeIndex < code.length && code[codeIndex].to <= i) codeIndex++;
    const codeRange = code[codeIndex];
    if (codeRange && codeRange.from <= i) {
      masked.push(source.slice(i, codeRange.to));
      i = codeRange.to;
      continue;
    }
    special.lastIndex = i;
    const next = Math.min(special.exec(source)?.index ?? source.length, codeRange?.from ?? source.length);
    if (next > i) { masked.push(source.slice(i, next)); i = next; continue; }
    if (source[i] === '\\') { masked.push(source.slice(i, i + 2)); i += 2; continue; }
    if (source[i] === '`') {
      // Code spans belong to one Markdown inline block. A stray backtick in
      // an earlier paragraph must not consume a later comment delimiter.
      while (inlineIndex < inlineBlocks.length && inlineBlocks[inlineIndex].to <= i) inlineIndex++;
      const block = inlineBlocks[inlineIndex];
      const inline = block && block.from <= i && source.slice(i, block.to).match(/^(`+)(?!`)[\s\S]*?[^`]\1(?!`)/);
      if (inline) { masked.push(inline[0]); i += inline[0].length; continue; }
    }
    const close = source.startsWith('%%', i) ? '%%' : source.startsWith('<!--', i) ? '-->' : null;
    if (close) {
      const end = source.indexOf(close, i + (close === '%%' ? 2 : 4));
      const to = end < 0 ? source.length : end + close.length;
      // A comment can hide a fence opener the preliminary block parse saw.
      // That fence cannot suppress recognition of later comment delimiters.
      const hidesOpener = code.some(range => i <= range.from && range.from < to);
      // A line formatter cannot safely move fields/ids across a comment
      // whose closing delimiter lives on another line (or is still absent).
      if (end < 0 || source.slice(i, to).includes('\n')) {
        while (lineIndex + 1 < starts.length && starts[lineIndex + 1] <= i) lineIndex++;
        for (let index = lineIndex; index < starts.length && starts[index] < to; index++) unsafeRewriteLines.add(index);
      }
      masked.push(blank(source.slice(i, to)));
      if (hidesOpener) {
        updateBlocks(masked.join('') + source.slice(to));
        codeIndex = 0;
        inlineIndex = 0;
      }
      i = to;
      continue;
    }
    masked.push(source[i++]);
  }
  const maskedText = masked.join('');
  // Notes without comments mask to themselves: the first parse already is the answer.
  if (maskedText !== parsedText) updateBlocks(maskedText);
  const maskedLines = maskedText.split('\n');
  const taskLines = new Set<number>();
  for (const token of tokens) {
    if (token.type === 'list_item_open' && token.map && parseTaskLine(maskedLines[token.map[0]])) {
      taskLines.add(token.map[0]);
    }
  }
  return { taskLines, maskedLines, unsafeRewriteLines };
}

let latest: { text: string; lines: string[]; context: MarkdownSourceContext } | null = null;

/** Context of a whole note's text, kept for the latest text. Obsidian renders
 * a note section by section and hands every section the same full text, so one
 * parse serves them all. Read only: callers must not change the result.
 */
export function noteSourceContext(text: string): { lines: readonly string[]; context: MarkdownSourceContext } {
  if (latest?.text !== text) {
    const lines = text.split('\n');
    latest = { text, lines, context: markdownSourceContext(lines) };
  }
  return latest;
}
