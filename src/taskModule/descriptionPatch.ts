/**
 * Writing a description edited in a card back into the note.
 *
 * The card shows the description without its quote markers and indentation,
 * with tabs as spaces. Re-indenting all of it on save would rewrite lines the
 * user never touched (tab-indented subtasks, tabs inside a code block), so
 * every line that still reads the same is written back byte for byte and a
 * changed or new line borrows the indentation of its neighbours.
 */

const MAX_ALIGNMENT_CELLS = 250_000;

/** For each new line, the index of the old line it is, or -1. */
function alignLines(before: string[], after: string[]): number[] {
  const match = new Array<number>(after.length).fill(-1);
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) {
    match[head] = head;
    head++;
  }
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head &&
      before[before.length - 1 - tail] === after[after.length - 1 - tail]) {
    tail++;
    match[after.length - tail] = before.length - tail;
  }
  const rows = before.length - head - tail;
  const columns = after.length - head - tail;
  if (rows === 0 || columns === 0 || rows * columns > MAX_ALIGNMENT_CELLS) return match;

  // longest common subsequence of the part that differs
  const width = columns + 1;
  const length = new Uint32Array((rows + 1) * width);
  for (let r = rows - 1; r >= 0; r--) {
    for (let c = columns - 1; c >= 0; c--) {
      length[r * width + c] = before[head + r] === after[head + c]
        ? length[(r + 1) * width + c + 1] + 1
        : Math.max(length[(r + 1) * width + c], length[r * width + c + 1]);
    }
  }
  for (let r = 0, c = 0; r < rows && c < columns;) {
    if (before[head + r] === after[head + c]) match[head + c++] = head + r++;
    else if (length[(r + 1) * width + c] >= length[r * width + c + 1]) r++;
    else c++;
  }
  return match;
}

const isBlank = (line: string) => line.trim() === '';
const indentOf = (line: string) => /^[ \t]*/.exec(line)[0];
/** Leading tabs as the four spaces the card shows them as. */
const expandIndent = (line: string) => indentOf(line).replace(/\t/g, '    ') + line.slice(indentOf(line).length);

/** A description without the blank lines at its end, which no task owns. */
export function trimBlankEnd(description: string): string {
  return isBlank(description) ? '' : description.replace(/(?:\n[ \t]*)+$/, '');
}

/**
 * @param before description as the card showed it
 * @param source the same lines as they stand in the note (one for one)
 * @param after the description to write
 * @param continuation prefix for a description with no usable source lines
 */
export function patchDescription(
  before: string | undefined, source: string | undefined, after: string, continuation: string
): string {
  const next = after.split('\n').map(expandIndent);
  const shown = before?.split('\n').map(expandIndent) ?? [];
  const raw = source?.split('\n').map(line => line.replace(/\r$/, '')) ?? [];
  const quote = /^[ \t]*(?:>[ \t]*)*/.exec(continuation)[0].trimEnd();
  if (shown.length !== raw.length || shown.every(isBlank)) {
    return next.map(line => isBlank(line) ? quote : continuation + line).join('\n');
  }

  // what the note writes in front of a line the card shows with N spaces
  const prefixes = new Map<number, string>();
  shown.forEach((line, index) => {
    const spaces = indentOf(line).length;
    if (isBlank(line) || prefixes.has(spaces)) return;
    prefixes.set(spaces, raw[index].slice(0, raw[index].length - line.trimStart().length));
  });
  const prefixFor = (spaces: number): string => {
    const nearest = [...prefixes.keys()].filter(key => key <= spaces).sort((a, b) => b - a)[0];
    if (nearest === undefined) return continuation + ' '.repeat(spaces);
    const base = prefixes.get(nearest);
    const extra = spaces - nearest;
    return base + (base.includes('\t')
      ? '\t'.repeat(Math.floor(extra / 4)) + ' '.repeat(extra % 4) : ' '.repeat(extra));
  };
  return alignLines(shown, next).map((index, line) => {
    if (index >= 0) return raw[index];
    const text = next[line];
    return isBlank(text) ? quote : prefixFor(indentOf(text).length) + text.trimStart();
  }).join('\n');
}
