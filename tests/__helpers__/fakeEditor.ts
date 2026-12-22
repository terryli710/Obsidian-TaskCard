/** The part of Obsidian's Editor the commands use, over a plain array of lines. */
export function fakeEditor(content: string, cursor: { line: number; ch: number }) {
  let lines = content.split('\n');
  let at = cursor;
  let focused = 'cell';
  return {
    getValue: () => lines.join('\n'),
    getCursor: () => at,
    /** in a table cell, focus() returns to the cell's editor; only the note's own view leaves it */
    focus() { focused = 'cell'; },
    cm: { focus() { focused = 'note'; } },
    focused: () => focused,
    getLine: (line: number) => lines[line],
    lineCount: () => lines.length,
    replaceRange(text: string, from: { line: number; ch: number }) {
      const head = lines[from.line].slice(0, from.ch);
      const tail = lines[from.line].slice(from.ch);
      const before = lines.slice(0, from.line);
      const after = lines.slice(from.line + 1);
      lines = [...before, ...(head + text + tail).split('\n'), ...after];
    },
    /** the whole note is selected */
    getSelection: () => lines.join('\n'),
    replaceSelection(text: string) { lines = text.split('\n'); },
    setCursor(line: number | { line: number; ch: number }, ch = 0) {
      at = typeof line === 'number' ? { line, ch } : line;
    }
  };
}
