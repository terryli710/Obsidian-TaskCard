import type { Editor, EditorPosition } from 'obsidian';
import { blockStructureParser } from '../utils/markdownBlocks';

const blocks = blockStructureParser();
const isBlank = (line: string | undefined) => line === undefined || line.trim() === '';

export interface InsertionPlan {
  insertFrom: EditorPosition;
  insertText: string;
  /** line the inserted text starts on */
  line: number;
}

function frontmatterEnd(lines: readonly string[]): number {
  if (!/^---\s*$/.test(lines[0] ?? '')) return -1;
  return lines.findIndex((line, index) => index > 0 && /^(?:---|\.\.\.)\s*$/.test(line));
}

/**
 * Where to put `text` as a block of its own near the cursor without changing
 * what the surrounding lines belong to. Right below the cursor line is wrong
 * inside a list item (its subtasks would move to the new task), a paragraph,
 * a code block, a table or the frontmatter, so the text goes after the block
 * the cursor is in. An empty line outside all of those is filled in place.
 */
export function planBlockInsertion(
  lines: readonly string[], cursorLine: number, text: string
): InsertionPlan {
  const bodyStart = frontmatterEnd(lines) + 1;
  // keep line numbers, hide the frontmatter from the Markdown parser
  const tokens = blocks.parse(lines.map((line, index) => index < bodyStart ? '' : line).join('\n'), {})
    .filter(token => token.map && token.nesting >= 0);
  const blockAt = (line: number) => {
    const holds = (token: { map: [number, number] | null }) => token.map[0] <= line && line < token.map[1];
    const top = tokens.find(token => token.level === 0 && holds(token));
    return top && /list_open$/.test(top.type)
      ? tokens.find(token => token.level === 1 && token.type === 'list_item_open' && holds(token)) ?? top
      : top;
  };
  const lastLineOf = (line: number) => {
    let end = (blockAt(line)?.map[1] ?? line + 1) - 1;
    while (end > line && isBlank(lines[end])) end--;
    return end;
  };

  let after = cursorLine < bodyStart ? bodyStart - 1 : lastLineOf(cursorLine);
  // indented text below, even past blank lines, would become part of a new list item
  const textBelow = () => lines.findIndex((line, index) => index > after && !isBlank(line));
  for (let below = textBelow(); below > 0 && /^\s/.test(lines[below]); below = textBelow()) after = lastLineOf(below);
  // text directly below a list item continues it: keep a blank line between
  const gap = !isBlank(lines[after + 1]) && blockAt(after + 1)?.type === 'paragraph_open' ? '\n' : '';
  // an HTML block, a plain paragraph to this parser, only ends at a blank line
  const above = blockAt(after);
  const lead = above?.type === 'paragraph_open' && /^ {0,3}<[a-z/!?]/i.test(lines[above.map[0]]) ? '\n' : '';
  const fill = after === cursorLine && after >= bodyStart && isBlank(lines[after]);
  return fill
    ? { insertFrom: { line: after, ch: lines[after]?.length ?? 0 }, insertText: text + gap, line: after }
    : { insertFrom: { line: after, ch: lines[after].length }, insertText: `\n${lead}${text}${gap}`, line: after + 1 + lead.length };
}

/**
 * Put the cursor at `position` and the keyboard with it. In a table cell,
 * Obsidian types into an editor of the cell's own, and `editor.focus()` goes
 * back to that one, so the note's own editor view has to take the focus.
 */
export function moveCursor(editor: Editor, position: EditorPosition): void {
  editor.setCursor(position);
  (editor as Editor & { cm?: { focus(): void } }).cm?.focus();
}

/** Append a block to a note's text, leaving the last line of text as it is. */
export function appendBlock(content: string, text: string): string {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  if (content.trim() === '') return text + eol;
  return content.replace(/(?:\r?\n[ \t]*)+$/, '') + eol + text + eol;
}
