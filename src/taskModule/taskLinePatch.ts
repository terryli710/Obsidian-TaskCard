import { ObsidianTask } from './task';
import {
  KNOWN_FIELD_KEYS,
  KnownFieldKey,
  InlineFieldSpan,
  extractBlockId,
  findInlineFieldSpans,
  formatDurationValue,
  formatInlineField,
  formatScheduleValue,
  priorityNumberToWord,
  TASKS_EMOJI_SIGNIFIER
} from './fieldSyntax';
import { parseTaskLine } from '../utils/taskLine';
import { protectMarkdownSyntax } from '../utils/markdownSyntax';
import { trimBlankEnd } from './descriptionPatch';

/**
 * Patch-based line writing (docs/format-spec.md, "Ordering when TaskCard
 * writes a line"): an existing field-style task line is edited in place so
 * anything TaskCard cannot represent (unknown fields, unparseable values,
 * tags, text, field order) survives a round trip untouched.
 */

export type FieldValues = Record<KnownFieldKey, string | null>;

/** The value string TaskCard would write per known key; null = omitted. */
export function canonicalFieldValues(task: ObsidianTask): FieldValues {
  const values = {} as FieldValues;
  for (const key of KNOWN_FIELD_KEYS) values[key] = null;

  values.priority = priorityNumberToWord(task.priority ?? 4);
  if (task.hasDue()) values.due = formatScheduleValue(task.due);
  if (task.hasSchedule()) values.scheduled = formatScheduleValue(task.schedule);
  if (task.hasDuration()) values.duration = formatDurationValue(task.duration);
  if (task.hasRecurrence()) values.repeat = task.recurrence.trim();
  if (task.hasProject()) values.project = task.project.name;
  values.completion =
    task.completed && task.completionDate ? task.completionDate : null;
  return values;
}

/** What the parser understood from a line, to detect later edits. */
export interface SourceLineState {
  fields: FieldValues;
  content: string;
  labels: string[];
  /**
   * The line uses the Tasks emoji format, so a tick keeps it. 'values': the
   * emoji hold values TaskCard reads, and any other edit writes fields.
   * 'text': only a 🆔, ⛔ or 🏁, which TaskCard keeps as text.
   */
  emoji?: 'values' | 'text';
}

export function captureSourceLineState(task: ObsidianTask): SourceLineState {
  return {
    fields: canonicalFieldValues(task),
    content: task.content,
    labels: [...(task.labels ?? [])]
  };
}

/**
 * Thrown when a line patched in place does not re-parse to the intended task
 * (fields nested in other fields' values can defeat the span edits). The
 * write is refused instead of saving a line that lost or changed something.
 */
export class UnsafeTaskLineEdit extends Error {
  constructor(readonly line: string) {
    super('TaskCard could not update this task line safely; nothing was written.');
    this.name = 'UnsafeTaskLineEdit';
  }
}

const normalizeText = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Minutes in a written duration such as `90m`, `1h30m` or `2h`; null if not one. */
function durationMinutes(value: string | null): number | null {
  const match = value?.trim().match(/^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?$/i);
  if (!match || (match[1] === undefined && match[2] === undefined)) return null;
  return Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0);
}

function sameFieldValue(key: KnownFieldKey, a: string | null, b: string | null): boolean {
  if (a === b) return true;
  if (key !== 'duration') return false;
  const minutes = durationMinutes(a);
  return minutes !== null && minutes === durationMinutes(b);
}

/** Whether a re-parsed line shows exactly the intended fields, text and labels. */
export function lineStateMatches(
  actual: SourceLineState | undefined,
  intended: SourceLineState,
  ignoredFields: readonly KnownFieldKey[] = []
): boolean {
  if (!actual) return false;
  for (const key of KNOWN_FIELD_KEYS) {
    if (ignoredFields.includes(key)) continue;
    if (!sameFieldValue(key, actual.fields[key], intended.fields[key])) return false;
  }
  if (normalizeText(actual.content) !== normalizeText(intended.content)) return false;
  const sorted = (labels: string[]) => [...labels].sort().join('\n');
  return sorted(actual.labels) === sorted(intended.labels);
}

export interface PatchOptions {
  writeCompletionDate: boolean;
  /** '' or ' ^id', as computed by the canonical writer */
  idSuffix: string;
  /** checkbox character the canonical writer decided on */
  status: string;
  /** content + labels + indicator, exactly as the canonical writer builds it */
  canonicalText: () => string;
}

function replaceSpan(span: InlineFieldSpan, value: string): string {
  return formatInlineField(span.key, value);
}

/**
 * The span the parser read for `key`: extractInlineFields consumes every
 * `[key:: value]` before any `(key:: value)`, and the first one wins.
 */
export function activeSpan(spans: InlineFieldSpan[], key: KnownFieldKey): InlineFieldSpan | undefined {
  const matching = spans.filter((candidate) => candidate.canonicalKey === key);
  return matching.find((candidate) => candidate.raw.startsWith('[')) ?? matching[0];
}

/**
 * Patch `sourceLine` to reflect `task`. Returns null when the source is not a
 * task line (the caller then writes the canonical line instead).
 */
export function patchTaskLine(
  sourceLine: string,
  task: ObsidianTask,
  state: SourceLineState,
  opts: PatchOptions
): string | null {
  const prefix = parseTaskLine(sourceLine);
  if (!prefix) return null;

  const { id: sourceId, rest: body } = extractBlockId(prefix.body);
  const spans = findInlineFieldSpans(body);
  // A field can sit inside another field's value, e.g. `(due:: [due:: x])`.
  // Editing the outer span as a whole would overlap edits to its inner spans
  // (stale offsets cut into the text) or drop unrelated nested fields, so a
  // span that contains others is never edited itself: its inner fields are
  // edited in place and the outer text is kept around them.
  const inside = (outer: InlineFieldSpan, inner: InlineFieldSpan) =>
    outer !== inner && outer.from <= inner.from && inner.to <= outer.to;
  const compound = new Set(spans.filter((span) => spans.some((other) => inside(span, other))));
  const editable = spans.filter((span) => !compound.has(span));
  const topLevel = spans.filter((span) => !spans.some((other) => inside(other, span)));

  const desired = canonicalFieldValues(task);
  if (!opts.writeCompletionDate) desired.completion = state.fields.completion;

  const replacements = new Map<InlineFieldSpan, string>();
  const removals = new Set<InlineFieldSpan>();
  const additions: string[] = [];
  for (const key of KNOWN_FIELD_KEYS) {
    const value = desired[key];
    if (value === state.fields[key]) continue;
    const span = activeSpan(editable, key);
    if (span) {
      if (value === null) {
        // clear every spelling and duplicate so a reparse cannot expose another value
        for (const other of editable) if (other.canonicalKey === key) removals.add(other);
      } else {
        replacements.set(span, replaceSpan(span, value));
      }
    } else if (value !== null) {
      additions.push(formatInlineField(key, value));
    }
  }

  const labels = task.labels ?? [];
  const textChanged =
    task.content !== state.content ||
    labels.length !== state.labels.length ||
    labels.some((label, index) => label !== state.labels[index]);

  const statusChanged = opts.status !== prefix.status;
  const sourceSuffix = sourceId ? ` ^${sourceId}` : '';
  const finalSuffix = opts.idSuffix || sourceSuffix;
  const idChanged = finalSuffix !== sourceSuffix;
  const fieldsChanged =
    replacements.size > 0 || removals.size > 0 || additions.length > 0;

  if (!fieldsChanged && !textChanged && !statusChanged && !idChanged) {
    return sourceLine;
  }

  // A span's text with its own edit, or with its inner fields' edits applied.
  const rendered = (span: InlineFieldSpan): string => {
    const replacement = replacements.get(span);
    if (replacement !== undefined) return replacement;
    let text = body.slice(span.from, span.to);
    if (!compound.has(span)) return text;
    const children = spans.filter((child) => inside(span, child) &&
      !spans.some((middle) => inside(span, middle) && inside(middle, child)));
    for (const child of children.sort((a, b) => b.from - a.from)) {
      text = text.slice(0, child.from - span.from) +
        (removals.has(child) ? '' : rendered(child)) + text.slice(child.to - span.from);
    }
    return text;
  };

  let newBody: string;
  if (!textChanged) {
    let edited = body;
    for (const span of [...topLevel].reverse()) {
      if (replacements.has(span) || compound.has(span)) {
        edited =
          edited.slice(0, span.from) + rendered(span) + edited.slice(span.to);
      } else if (removals.has(span)) {
        let from = span.from;
        let to = span.to;
        if (from > 0 && /\s/.test(edited[from - 1])) {
          while (from > 0 && /\s/.test(edited[from - 1])) from--;
        } else {
          while (to < edited.length && /\s/.test(edited[to])) to++;
        }
        // the parser replaces a field with a space, so never fuse its neighbors
        const fuse = from > 0 && to < edited.length && !/\s/.test(edited[from - 1]) && !/\s/.test(edited[to]);
        edited = edited.slice(0, from) + (fuse ? ' ' : '') + edited.slice(to);
      }
    }
    newBody = [edited.trimEnd(), ...additions].filter((part) => part !== '').join(' ');
  } else {
    const kept = topLevel
      .filter((span) => !removals.has(span))
      .map(rendered);
    newBody = [opts.canonicalText().trim(), ...kept, ...additions]
      .filter((part) => part !== '')
      .join(' ');
  }

  const head =
    prefix.prefix.slice(0, prefix.statusOffset) +
    opts.status +
    prefix.prefix.slice(prefix.statusOffset + 1);
  return `${head}${newBody}${finalSuffix}`;
}

/** A trailing 🆔, ⛔ or 🏁 as Tasks writes them; elsewhere they are just emoji. */
const TASKS_TEXT_SIGN = /(?:🆔\uFE0F?\s*[\w-]+|⛔\uFE0F?\s*[\w-]+(?:\s*,\s*[\w-]+)*|🏁\uFE0F?\s*(?:keep|delete))(?:\s+#[^\s#]+)*$/iu;

/** Whether a line without readable emoji values still ends the way Tasks writes it. */
export function endsInTasksText(line: string): boolean {
  const { rest } = extractBlockId(line.trimEnd());
  const match = TASKS_TEXT_SIGN.exec(rest);
  return !!match && !protectMarkdownSyntax(rest).contains(match.index) &&
    !findInlineFieldSpans(rest).some((span) => span.from <= match.index && match.index < span.to);
}

/** Fields the Tasks plugin reads in its Dataview format. */
const TASKS_FIELD = /^(?:priority|start|created|scheduled|due|completion|cancelled|repeat|onCompletion|id|dependsOn)$/i;

const EMOJI_DATES = {
  due: { signs: '📅📆🗓', written: '📅' },
  scheduled: { signs: '⏳⌛', written: '⏳' },
  completion: { signs: '✅', written: '✅' }
} as const;

/** A description with every checkbox open, to tell a ticked subtask from an edit. */
const withOpenBoxes = (description: string | undefined) => trimBlankEnd(description ?? '')
  .replace(/^((?:[ \t]*>)*[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[).(?=\])/gm, '$1 ');

/**
 * A tick on a line in the Tasks emoji format. The Tasks plugin reads one
 * format per vault, and nothing in front of text it does not know, so a line
 * turned into fields by a mere tick loses its dates, priority and repeat rule
 * there. Only the checkbox, the completion date and a missing block id change;
 * the next instance of a repeating task also gets its new dates. Null: the
 * edit changes something else, and the canonical writer writes the line.
 */
export function patchTickedEmojiLine(
  sourceLine: string,
  task: ObsidianTask,
  state: SourceLineState,
  opts: Omit<PatchOptions, 'canonicalText'>
): { line: string; intended: SourceLineState } | null {
  const prefix = parseTaskLine(sourceLine);
  if (!prefix) return null;
  const nextInstance = task.metadata?.isNextInstance === true;
  const statusChanged = opts.status !== prefix.status;
  const intended = captureSourceLineState(task);
  const subtaskTicked = trimBlankEnd(task.description ?? '') !== trimBlankEnd(task.metadata?.sourceDescription ?? '');
  if (!statusChanged && !nextInstance && !subtaskTicked) return null;
  if (intended.content !== state.content || intended.labels.join('\n') !== state.labels.join('\n') ||
    withOpenBoxes(task.description) !== withOpenBoxes(task.metadata?.sourceDescription)) return null;
  // the completed copy keeps its rule, as Tasks writes it itself
  if (statusChanged && intended.fields.repeat === null) intended.fields.repeat = state.fields.repeat;
  for (const key of KNOWN_FIELD_KEYS) {
    if (key === 'completion' || (nextInstance && (key === 'due' || key === 'scheduled'))) continue;
    if (intended.fields[key] !== state.fields[key]) return null;
  }

  const { id: sourceId, rest } = extractBlockId(prefix.body);
  const body = rest.trimEnd();
  const spans = findInlineFieldSpans(body);
  const protectedBody = protectMarkdownSyntax(body);
  const isSign = (offset: number) => !protectedBody.contains(offset) &&
    !spans.some((span) => span.from <= offset && offset < span.to);
  const lastSign = Math.max(-1, ...[...body.matchAll(new RegExp(TASKS_EMOJI_SIGNIFIER.source, 'gu'))]
    .map((match) => match.index).filter(isSign));
  const lastField = Math.max(-1, ...spans.filter((span) => TASKS_FIELD.test(span.key)).map((span) => span.from));

  const edits: Array<{ from: number; to: number; text: string }> = [];
  const additions: string[] = [];
  const setDate = (key: keyof typeof EMOJI_DATES, value: string | null) => {
    const { signs, written } = EMOJI_DATES[key];
    const field = activeSpan(spans, key);
    const sign = [...body.matchAll(new RegExp(`([${signs}]\\uFE0F?\\s*)\\d{4}-\\d{2}-\\d{2}`, 'gu'))]
      .find((match) => isSign(match.index));
    if (field && (field.value.trim() || !sign)) {
      edits.push({ from: field.from, to: field.to, text: value ? formatInlineField(field.key, value) : '' });
    } else if (sign) {
      edits.push({ from: sign.index, to: sign.index + sign[0].length, text: value ? sign[1] + value : '' });
    } else if (value) {
      // Tasks reads a line from its end: continue the format found there
      additions.push(lastField > lastSign && !endsInTasksText(body) ? formatInlineField(key, value) : `${written} ${value}`);
    }
  };
  if (nextInstance) {
    if (intended.fields.due !== state.fields.due) setDate('due', intended.fields.due);
    if (intended.fields.scheduled !== state.fields.scheduled) setDate('scheduled', intended.fields.scheduled);
  }
  if (opts.writeCompletionDate && (statusChanged || nextInstance)) setDate('completion', intended.fields.completion);

  let edited = body;
  for (const edit of edits.sort((a, b) => b.from - a.from)) {
    let { from, to } = edit;
    if (!edit.text) {
      if (from > 0) while (from > 0 && /\s/.test(edited[from - 1])) from--;
      else while (to < edited.length && /\s/.test(edited[to])) to++;
    }
    const fuse = !edit.text && from > 0 && to < edited.length && !/\s/.test(edited[to]);
    edited = edited.slice(0, from) + (fuse ? ' ' : edit.text) + edited.slice(to);
  }
  const line = prefix.prefix.slice(0, prefix.statusOffset) + opts.status + prefix.prefix.slice(prefix.statusOffset + 1) +
    [edited, ...additions].filter(Boolean).join(' ') + (opts.idSuffix || (sourceId ? ` ^${sourceId}` : ''));
  return { line, intended };
}
