import { SettingStore } from '../settings';
import { ObsidianTask } from './task';
import { protectMarkdownSyntax } from '../utils/markdownSyntax';
import { hasIndicatorTag } from '../utils/regexUtils';
import { countTaskDescriptionLines, parseTaskLine, markdownColumn } from '../utils/taskLine';
import {
  formatDurationValue,
  formatInlineField,
  formatScheduleValue,
  isV2TaskId,
  mintTaskId,
  normalizeFieldKey,
  priorityNumberToWord
} from './fieldSyntax';
import {
  canonicalFieldValues, captureSourceLineState, lineStateMatches, patchTaskLine, patchTickedEmojiLine, UnsafeTaskLineEdit
} from './taskLinePatch';
import type { SourceLineState } from './taskLinePatch';
import { patchDescription, trimBlankEnd } from './descriptionPatch';

/**
 * Writes the TaskCard v2 on-disk format (docs/format-spec.md):
 *
 *   - [ ] content #labels #TaskCard [priority:: high] [due:: 2026-07-10] ... ^tc-xxxxxx
 *       description lines, 4-space indented
 *
 * Nothing hidden is ever written; machine bookkeeping (sync mappings,
 * display state) lives in the plugin data store keyed by the block id.
 */
export class TaskFormatter {
  indicatorTag: string;
  writeCompletionDate: boolean;
  /**
   * How the parser reads a single task line (set by the plugin). When set,
   * every line patched in place is re-parsed and must show exactly the
   * intended task, or taskToLine throws UnsafeTaskLineEdit.
   */
  lineStateOf: ((line: string) => SourceLineState | undefined) | null = null;

  constructor(settingsStore: typeof SettingStore) {
    // Subscribe to the settings store
    settingsStore.subscribe((settings) => {
      this.indicatorTag = settings.parsingSettings.indicatorTag;
      this.writeCompletionDate =
        settings.parsingSettings.writeCompletionDate !== false;
    });
  }

  /**
   * Give the task a durable v2 identity if it doesn't have one yet.
   * Mutates the task so callers persist the same id that lands on disk.
   */
  ensureTaskId(task: ObsidianTask): string {
    // Native block IDs supplied by another workflow are already durable.
    // Only parser-confirmed source IDs bypass minting; new tasks and legacy
    // hidden-span UUIDs still receive a tc- ID on their first write.
    if (!isV2TaskId(task.id) && task.metadata?.sourceBlockId !== task.id) {
      task.id = mintTaskId();
    }
    return task.id;
  }

  /**
   * The single task line (no description block).
   *
   * Pass `{ mintId: false }` to serialize a preview line without minting a
   * durable v2 id (used by the quick-add modal's live preview): an already-
   * valid v2 id is still shown, but a fresh one is never handed out until
   * the caller actually intends to write the task.
   */
  taskToLine(task: ObsidianTask, options: { mintId?: boolean } = {}): string {
    const line = this.formatLine(task, options);
    // Notes are split on LF, so every line of a CRLF note still ends in CR.
    const sourceLine = task.metadata?.sourceMarkdown?.split('\n', 1)[0];
    return sourceLine?.endsWith('\r') && !line.endsWith('\r') ? `${line}\r` : line;
  }

  private readLineState(line: string): SourceLineState | undefined {
    try {
      return this.lineStateOf(line);
    } catch {
      return undefined;
    }
  }

  private formatLine(task: ObsidianTask, options: { mintId?: boolean }): string {
    const mintId = options.mintId !== false;
    if (mintId) {
      this.ensureTaskId(task);
    }

    const source = parseTaskLine(task.metadata?.sourceTaskPrefix ?? '');
    const status = source && task.completed === task.metadata?.sourceTaskCompleted
      ? source.status : task.completed ? 'x' : ' ';
    const taskPrefix = source
      ? source.prefix.slice(0, source.statusOffset) + status + source.prefix.slice(source.statusOffset + 1)
      : `- [${status}] `;
    const labelMarkdown = task.labels.join(' ');
    const indicatorMarkdown = task.labels.some((label) => hasIndicatorTag(label, this.indicatorTag))
      ? '' : ` #${this.indicatorTag}`;
    const canonicalText = (): string => {
      const text = `${task.content} ${labelMarkdown}${indicatorMarkdown}`;
      const protectedContent = protectMarkdownSyntax(text);
      return protectedContent.restore(protectedContent.text.replace(/\s+/g, ' ').trimEnd());
    };
    const idSuffix = isV2TaskId(task.id) || task.metadata?.sourceBlockId === task.id
      ? ` ^${task.id}` : '';

    // An existing field-style line is patched in place so nothing TaskCard
    // cannot represent is lost, and so is an emoji line that was only ticked;
    // other lines fall through to the canonical writer.
    const sourceLineState = task.metadata?.sourceLineState;
    const sourceMarkdown = task.metadata?.sourceMarkdown;
    if (sourceLineState?.emoji && typeof sourceMarkdown === 'string') {
      const ticked = patchTickedEmojiLine(sourceMarkdown.split('\n', 1)[0], task, sourceLineState, {
        writeCompletionDate: this.writeCompletionDate, idSuffix, status
      });
      const ignored = this.writeCompletionDate ? [] : ['completion' as const];
      if (ticked && (!this.lineStateOf || lineStateMatches(this.readLineState(ticked.line), ticked.intended, ignored))) {
        return ticked.line;
      }
    }
    if (sourceLineState && sourceLineState.emoji !== 'values' && typeof sourceMarkdown === 'string') {
      const sourceLine = sourceMarkdown.split('\n', 1)[0];
      const patched = patchTaskLine(sourceLine, task, sourceLineState, {
        writeCompletionDate: this.writeCompletionDate,
        idSuffix,
        status,
        canonicalText
      });
      if (patched !== null) {
        if (this.lineStateOf) {
          const intended = captureSourceLineState(task);
          // A field the edit did not change keeps its text (for example
          // `[due:: tomorrow]`), so it must read as the source line reads it
          // now, which can differ from when the card was opened.
          const sourceNow = this.readLineState(sourceLine);
          if (sourceNow) {
            for (const key of Object.keys(intended.fields) as Array<keyof typeof intended.fields>) {
              if (intended.fields[key] === sourceLineState.fields[key]) intended.fields[key] = sourceNow.fields[key];
            }
          }
          // With completion dates off, the completion field is left exactly
          // as written, so its parsed value follows the checkbox, not the edit.
          const ignored = this.writeCompletionDate ? [] : ['completion' as const];
          if (!lineStateMatches(this.readLineState(patched), intended, ignored)) throw new UnsafeTaskLineEdit(patched);
        }
        return patched;
      }
    }

    let line = canonicalText();

    const fields: string[] = [];

    const priorityWord = priorityNumberToWord(task.priority ?? 4);
    if (priorityWord) fields.push(formatInlineField('priority', priorityWord));

    if (task.hasDue()) {
      fields.push(formatInlineField('due', formatScheduleValue(task.due)));
    }
    if (task.hasSchedule()) {
      fields.push(
        formatInlineField('scheduled', formatScheduleValue(task.schedule))
      );
    }
    if (task.hasDuration()) {
      const durationValue = formatDurationValue(task.duration);
      if (durationValue) fields.push(formatInlineField('duration', durationValue));
    }
    if (task.hasRecurrence()) {
      // a rule the edit did not change keeps its wording ("every day when done")
      const source = task.metadata?.sourceRecurrence;
      fields.push(formatInlineField('repeat',
        source?.rule === task.recurrence ? source.text : task.recurrence.trim()));
    }
    if (task.hasProject()) {
      fields.push(formatInlineField('project', task.project.name));
    }
    // The setting stops new dates; one the note already had stays, also on an
    // open task (unchecking a task in a card clears the date itself).
    const keepsDate = this.writeCompletionDate || task.metadata?.sourceTaskCompleted || !task.completed;
    if (keepsDate && task.completionDate) {
      fields.push(formatInlineField('completion', task.completionDate));
    }

    // a foreign field that is really a known key is replaced, not duplicated,
    // when the canonical writer writes a value for that key
    const written = canonicalFieldValues(task);
    if (!keepsDate) written.completion = null;
    for (const foreignField of task.metadata?.foreignFields ?? []) {
      const key = foreignField.match(/^[[(]([A-Za-z][A-Za-z0-9_-]*)::/)?.[1];
      const known = key ? normalizeFieldKey(key) : null;
      if (known && written[known] !== null) continue;
      fields.push(foreignField);
    }

    if (fields.length > 0) {
      line += ' ' + fields.join(' ');
    }

    return `${taskPrefix}${line.trimStart()}${idSuffix}`;
  }

  taskToMarkdown(task: ObsidianTask): string {
    let taskMarkdown = this.taskToLine(task);

    // Add description
    const description = trimBlankEnd(task.description);
    if (description.length > 0) {
      if (task.description === task.metadata?.sourceDescription && typeof task.metadata?.sourceDescriptionMarkdown === 'string') {
        taskMarkdown += '\n' + task.metadata.sourceDescriptionMarkdown;
      } else {
        const sourcePrefix = task.metadata?.sourceTaskPrefix ?? '';
        const container = sourcePrefix.match(/^[ \t]*(?:>[ \t]*)*/)?.[0] ?? '';
        const listPrefix = sourcePrefix.slice(container.length).match(/^(?:[-*+]|\d+[.)])[ \t]+/)?.[0] ?? '- ';
        const containerColumn = markdownColumn(container);
        const continuation = container + ' '.repeat(Math.max(4, markdownColumn(listPrefix, containerColumn) - containerColumn));
        let patched = patchDescription(
          task.metadata?.sourceDescription, task.metadata?.sourceDescriptionMarkdown, description, continuation
        );
        // After a blank line, deeply indented text is a code block of its own
        // and no longer part of the task: fall back to the plain indentation.
        const lines = [taskMarkdown, ...patched.split('\n')];
        if (countTaskDescriptionLines(lines) !== lines.length - 1) {
          patched = patchDescription(undefined, undefined, description, continuation);
        }
        const eol = /\r(?:\n|$)/.test(task.metadata?.sourceMarkdown ?? '') ? '\r\n' : '\n';
        taskMarkdown = `${taskMarkdown.replace(/\r$/, '')}${eol}${patched.replace(/\n/g, eol)}`;
      }
    }

    // The last line of a file has no line ending: never leave a lone CR there,
    // and never drop the one a following line needs.
    const source = task.metadata?.sourceMarkdown;
    return source?.includes('\r')
      ? taskMarkdown.replace(/\r$/, '') + (source.endsWith('\r') ? '\r' : '') : taskMarkdown;
  }
}
