import { hasTaskIdentity } from './fieldSyntax';
import { countTaskDescriptionLines, parseTaskLine, pickDuplicateIdentityMatch } from '../utils/taskLine';
import { markdownSourceContext } from '../utils/markdownSourceContext';

export interface TaskLineLocator {
  /** Line the query row was rendered from. */
  cachedLine: number;
  /** Exact source block (task line plus description) seen at render time. */
  sourceMarkdown: string | undefined;
  /** Durable id: a parser-confirmed block id, else the task id. */
  id: string;
}

/**
 * Locate a rendered task in the current file lines. Saved IDs must remain
 * unique; an unregistered (id-less) row requires its exact source block - the
 * task line and its whole description - at the cached position instead of a
 * task-looking replacement row.
 */
export function resolveTaskLineInLines(
  fileLines: string[], locator: TaskLineLocator
): number | null {
  const { cachedLine, sourceMarkdown, id } = locator;
  const context = markdownSourceContext(fileLines);
  const blockAt = (index: number) =>
    fileLines.slice(index, index + 1 + countTaskDescriptionLines(fileLines, index)).join('\n');
  const safeTask = (index: number) => context.taskLines.has(index) &&
    !Array.from({ length: 1 + countTaskDescriptionLines(fileLines, index) }, (_, offset) => index + offset)
      .some(line => context.unsafeRewriteLines.has(line));
  const sourceLine = sourceMarkdown?.split('\n')[0];
  const hasIdentity = (line: string) => hasTaskIdentity(line, id);
  if (sourceLine !== undefined && !hasIdentity(sourceLine)) {
    return safeTask(cachedLine) && parseTaskLine(sourceLine) && blockAt(cachedLine) === sourceMarkdown
      ? cachedLine : null;
  }
  if (!id) return null;
  const matches: number[] = [];
  fileLines.forEach((line, index) => {
    if (context.taskLines.has(index) && hasIdentity(line)) matches.push(index);
  });
  const start = pickDuplicateIdentityMatch(matches, cachedLine, sourceMarkdown, blockAt);
  if (start === null || !safeTask(start)) return null;
  return sourceLine === undefined || fileLines[start] === sourceLine ? start : null;
}
