import { Priority, ScheduleDate, Duration } from './task';
import { exactIndicatorTagPattern, hasIndicatorTag, isTagStart } from '../utils/regexUtils';
import { protectMarkdownSyntax } from '../utils/markdownSyntax';
import { parseTaskLine } from '../utils/taskLine';

/**
 * TaskCard v2 on-disk syntax (docs/format-spec.md): visible Dataview inline
 * fields `[key:: value]` on the task line, a native block id (`^tc-xxxxxx`)
 * as the task's stable identity, and no hidden HTML. This module holds the
 * pure string-level helpers shared by the parser, formatter, monitor, and
 * identity resolution.
 */

export const TASK_ID_PREFIX = 'tc-';

/** Canonical field keys TaskCard understands (Tasks-plugin dataview-mode
 *  names wherever the concept overlaps). */
export const KNOWN_FIELD_KEYS = [
  'priority',
  'due',
  'scheduled',
  'duration',
  'repeat',
  'project',
  'completion'
] as const;
export type KnownFieldKey = (typeof KNOWN_FIELD_KEYS)[number];

/** Aliases accepted on read, normalized to a canonical key. */
const FIELD_KEY_ALIASES: Record<string, KnownFieldKey> = {
  schedule: 'scheduled', // TaskCard v1 attribute name
  recurrence: 'repeat' // TaskCard v1 attribute name
};

export function normalizeFieldKey(key: string): KnownFieldKey | null {
  const normalized = key.trim().toLowerCase();
  return (
    FIELD_KEY_ALIASES[normalized] ??
    (KNOWN_FIELD_KEYS.includes(normalized as KnownFieldKey)
      ? (normalized as KnownFieldKey)
      : null)
  );
}

export function mintTaskId(): string {
  // 6 base36 chars ≈ 2.2e9 combinations — ample for one vault
  let suffix = '';
  while (suffix.length < 6) {
    suffix += Math.random().toString(36).slice(2);
  }
  return TASK_ID_PREFIX + suffix.slice(0, 6);
}

export function isV2TaskId(id: string | null | undefined): boolean {
  return typeof id === 'string' && /^tc-[a-z0-9]{4,}$/.test(id);
}

/**
 * The literal token whose presence on a line identifies a task by id:
 * v2 ids are block ids (`^tc-xxxxxx`); legacy uuids live inside the v1
 * hidden-span JSON (`"id":"<uuid>"`).
 */
export function taskIdToken(id: string): string {
  return isV2TaskId(id) ? `^${id}` : `"id":"${id}"`;
}

const BLOCK_ID_AT_END = /\s+\^([A-Za-z0-9-]+)\s*$/;

/** Split a trailing Obsidian block id off a task line. */
export function extractBlockId(line: string): {
  id: string | null;
  rest: string;
} {
  const match = line.match(BLOCK_ID_AT_END);
  if (!match) return { id: null, rest: line };
  return { id: match[1], rest: line.slice(0, match.index).trimEnd() };
}

/** Match a persisted identity on a real task line, never a literal example. */
export function hasTaskIdentity(line: string, id: string): boolean {
  if (!id || !parseTaskLine(line)) return false;
  const block = findBlockIdSpan(line);
  if (block?.id === id && !protectMarkdownSyntax(line).contains(block.from)) return true;
  for (const span of line.matchAll(/<span\b([^>]*)>([\s\S]*?)<\/span>/gi)) {
    const style = span[1].match(/\bstyle\s*=\s*(["'])(.*?)\1/i)?.[2];
    if (!style || !/(?:^|;)\s*display\s*:\s*none\s*(?:;|$)/i.test(style)) continue;
    const offset = span.index;
    const surrounding = line.slice(0, offset) + ' '.repeat(span[0].length) + line.slice(offset + span[0].length);
    if (protectMarkdownSyntax(surrounding).contains(offset)) continue;
    try {
      const metadata = JSON.parse(span[2]) as { id?: unknown } | null;
      if (metadata && typeof metadata === 'object' && metadata.id === id) return true;
    } catch { /* Malformed legacy data cannot establish identity. */ }
  }
  return false;
}

export function appendBlockId(line: string, id: string): string {
  return `${line.trimEnd()} ^${id}`;
}

export interface ExtractedFields {
  /** canonical key → raw value, for keys TaskCard understands */
  known: Partial<Record<KnownFieldKey, string>>;
  /** raw `[key:: value]` strings preserved verbatim across rewrites */
  foreign: string[];
  /** the line with all fields removed */
  rest: string;
}

const BRACKET_FIELD = /\[([A-Za-z][A-Za-z0-9_-]*)::\s*([^\]]*)\]/g;
const PAREN_FIELD = /\(([A-Za-z][A-Za-z0-9_-]*)::\s*([^)]*)\)/g;

export interface InlineFieldSpan {
  raw: string;
  key: string;
  canonicalKey: KnownFieldKey | null;
  value: string;
  from: number;
  to: number;
}

/**
 * Pull all Dataview inline fields (`[key:: value]` and `(key:: value)`) out
 * of a task line. Unknown keys (Tasks' `start::`, `created::`, `id::`,
 * user-custom fields, …) are kept verbatim so a rewrite never drops them.
 */
export function extractInlineFields(text: string): ExtractedFields {
  const protectedSource = protectMarkdownSyntax(text);
  const known: Partial<Record<KnownFieldKey, string>> = {};
  const foreign: string[] = [];

  const consume = (source: string, pattern: RegExp): string =>
    source.replace(pattern, (raw, key: string, value: string) => {
      value = protectedSource.restore(value);
      raw = protectedSource.restore(raw);
      const canonical = normalizeFieldKey(key);
      if (canonical) {
        if (known[canonical] === undefined) known[canonical] = value.trim();
      } else {
        foreign.push(raw);
      }
      return ' ';
    });

  let rest = consume(protectedSource.text, BRACKET_FIELD);
  rest = consume(rest, PAREN_FIELD);
  return { known, foreign, rest: protectedSource.restore(rest.replace(/\s{2,}/g, ' ').trimEnd()) };
}

/**
 * The inline fields extractInlineFields consumes, with source offsets: bracket
 * fields first, then parenthesized ones outside them, both matched on the
 * markdown-masked text so protected code, links and wikilinks stay opaque.
 */
export function findInlineFieldSpans(text: string): InlineFieldSpan[] {
  const protectedSource = protectMarkdownSyntax(text);
  const spans: InlineFieldSpan[] = [];
  const original = protectedSource.text;
  let masked = original;

  for (const pattern of [BRACKET_FIELD, PAREN_FIELD]) {
    pattern.lastIndex = 0;
    const consumed: Array<[number, number]> = [];
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(masked)) !== null) {
      // Both ends are mapped through the unblanked text: a bracket field
      // consumed inside this one was blanked in placeholder geometry, which
      // differs in length from the source when it holds escapes or links.
      const from = protectedSource.restore(original.slice(0, match.index)).length;
      const to = protectedSource.restore(original.slice(0, match.index + match[0].length)).length;
      spans.push({
        // raw stays as the parser sees the field: a consumed inner field is
        // blank, so writing a foreign field back never revives that field
        raw: protectedSource.restore(match[0]),
        key: match[1],
        canonicalKey: normalizeFieldKey(match[1]),
        value: protectedSource.restore(match[2]).trim(),
        from,
        to
      });
      consumed.push([match.index, match.index + match[0].length]);
    }
    for (const [start, end] of consumed) {
      masked = masked.slice(0, start) + ' '.repeat(end - start) + masked.slice(end);
    }
  }

  return spans.sort((a, b) => a.from - b.from);
}

export interface TextSpan {
  from: number;
  to: number;
}

export function findIndicatorTagSpan(
  text: string,
  indicatorTag: string
): TextSpan | null {
  const pattern = exactIndicatorTagPattern(indicatorTag);
  const protectedSource = protectMarkdownSyntax(text);
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (isTagStart(text, match.index) && !protectedSource.contains(match.index)) {
      return { from: match.index, to: match.index + match[0].length };
    }
  }
  return null;
}

export function findBlockIdSpan(
  text: string
): (TextSpan & { id: string }) | null {
  const match = BLOCK_ID_AT_END.exec(text);
  if (!match || match.index === undefined) return null;
  const caretIndex = match.index + match[0].indexOf('^');
  return {
    id: match[1],
    from: caretIndex,
    to: caretIndex + match[0].trim().length
  };
}

/**
 * Where and how to add the indicator tag to a line, or null when it is there
 * already. A block id only works at the very end of its line: a tag written
 * after it would break every link to the task.
 */
export function indicatorTagInsertion(
  line: string, indicatorTag: string
): { at: number; text: string } | null {
  if (hasIndicatorTag(line, indicatorTag)) return null;
  const blockId = findBlockIdSpan(line);
  return blockId ? { at: blockId.from, text: `#${indicatorTag} ` } : { at: line.length, text: ` #${indicatorTag}` };
}

/**
 * A source line as it should read inside a card: block id, indicator tag and
 * inline fields removed, indentation and list marker kept. Display only - the
 * line count is unchanged, so rendered rows still map 1:1 to source lines.
 */
export function stripTaskSyntaxForDisplay(
  line: string,
  indicatorTag: string
): string {
  const { rest } = extractBlockId(line);
  const indent = rest.match(/^\s*/)[0];
  const originalProtection = protectMarkdownSyntax(rest);
  const withoutIndicator = rest.replace(exactIndicatorTagPattern(indicatorTag), (tag: string, offset: number) =>
    !isTagStart(rest, offset) || originalProtection.contains(offset) ? tag : ' ');
  const protectedSource = protectMarkdownSyntax(withoutIndicator.slice(indent.length));
  const body = protectedSource.text
    .replace(BRACKET_FIELD, ' ')
    .replace(PAREN_FIELD, ' ');
  const display = body.replace(/\s{2,}/g, ' ').trimEnd();
  // a subtask that is nothing but syntax would collapse to "- [ ]", which
  // markdown renders as literal text with no checkbox; show it as written
  if (/^(?:[-*+]|\d+[.)])\s+\[.\]$/.test(display)) return line;
  return indent + protectedSource.restore(display);
}

/** Tasks-plugin emoji signifiers → canonical/foreign fields. */
const EMOJI_DATE_KEYS: Record<string, KnownFieldKey | 'start' | 'created' | 'cancelled'> = {
  '📅': 'due',
  '🗓': 'due',
  '📆': 'due',
  '⏳': 'scheduled',
  '⌛': 'scheduled',
  '✅': 'completion',
  '🛫': 'start',
  '➕': 'created',
  '❌': 'cancelled'
};

const EMOJI_PRIORITY: Record<string, Priority> = {
  '🔺': 1, // highest
  '⏫': 2, // high
  '🔼': 3, // medium
  '🔽': 4, // low
  '⏬': 4 // lowest
};

/** Matches any Tasks-format emoji signifier (used to detect foreign dialect). */
export const TASKS_EMOJI_SIGNIFIER =
  /[📅📆🗓⏳⌛✅🛫➕❌🔺⏫🔼🔽⏬🔁]/u;

const EMOJI_DATE_FIELD =
  /([📅📆🗓⏳⌛✅🛫➕❌])️?\s*(\d{4}-\d{2}-\d{2})/gu;
const EMOJI_PRIORITY_FIELD = /([🔺⏫🔼🔽⏬])️?/gu;
// recurrence text runs until the next emoji signifier, inline field, or EOL
const EMOJI_RECURRENCE_FIELD =
  /🔁️?\s*([^📅📆🗓⏳⌛✅🛫➕❌🔺⏫🔼🔽⏬🔁[(]*)/u;

export interface ExtractedEmojiFields {
  known: Partial<Record<KnownFieldKey, string>>;
  priority: Priority | null;
  /** unknown emoji concepts, already converted to `[key:: value]` strings */
  foreign: string[];
  rest: string;
}

/** The repeat rule at the start of `text`, or null. rrule reads as far as it
 * understands and ignores the rest, so `every week #home Call Mei` would take
 * the tag and the words with it: a word belongs to the rule only if leaving
 * it out changes the rule. Tasks' "when done" is kept as part of the text.
 */
function leadingRecurrence(text: string, parseRule: (rule: string) => string | null): string | null {
  const words = [...(/^[^#^\uE000]*/.exec(text)[0]).matchAll(/\S+/g)];
  const upTo = (count: number) =>
    count > 0 ? text.slice(0, words[count - 1].index + words[count - 1][0].length) : '';
  for (let count = words.length; count > 0; count--) {
    const rule = parseRule(upTo(count));
    if (rule === null || parseRule(upTo(count - 1)) === rule) continue;
    const whenDone = /^\s+when done\b/i.exec(text.slice(upTo(count).length));
    return upTo(count) + (whenDone?.[0] ?? '');
  }
  return null;
}

/**
 * Parse Tasks-emoji-format signifiers so existing Tasks users' lines render
 * as cards without migration (docs/format-spec.md § Parse matrix).
 *
 * `parseRule` guards the 🔁 signifier: only the text that is a valid rule is
 * consumed, the rest stays in the content. `taken` names the keys that explicit
 * fields give a value. An emoji that repeats a key (a second 📅, or one next
 * to `[due:: ...]`) stays in the content too: consuming it would drop its
 * value on the next write.
 */
export function extractEmojiFields(
  text: string,
  parseRule: (rule: string) => string | null = (rule) => rule,
  taken: ReadonlySet<KnownFieldKey> = new Set()
): ExtractedEmojiFields {
  const protectedSource = protectMarkdownSyntax(text);
  const known: Partial<Record<KnownFieldKey, string>> = {};
  const foreign: string[] = [];
  let priority: Priority | null = null;

  let rest = protectedSource.text.replace(EMOJI_DATE_FIELD, (raw, emoji: string, date: string) => {
    const key = EMOJI_DATE_KEYS[emoji];
    if (key === 'start' || key === 'created' || key === 'cancelled') {
      foreign.push(`[${key}:: ${date}]`);
    } else {
      if (taken.has(key) || known[key] !== undefined) return raw;
      known[key] = date;
    }
    return ' ';
  });

  rest = rest.replace(EMOJI_PRIORITY_FIELD, (raw, emoji: string) => {
    if (taken.has('priority') || priority !== null) return raw;
    priority = EMOJI_PRIORITY[emoji] ?? null;
    // 4 is the unwritten default, so "low" survives a rewrite only as a field
    if (priority === 4) foreign.push(`[priority:: ${emoji === '⏬' ? 'lowest' : 'low'}]`);
    return ' ';
  });

  const recurrenceMatch = taken.has('repeat') ? null : rest.match(EMOJI_RECURRENCE_FIELD);
  if (recurrenceMatch) {
    const rule = leadingRecurrence(recurrenceMatch[1], parseRule);
    if (rule !== null) {
      known.repeat = rule.trim();
      const from = recurrenceMatch.index + recurrenceMatch[0].length - recurrenceMatch[1].length;
      rest = rest.slice(0, recurrenceMatch.index) + ' ' + rest.slice(from + rule.length);
    }
  }

  return {
    known,
    priority,
    foreign,
    rest: protectedSource.restore(rest.replace(/\s{2,}/g, ' ').trimEnd())
  };
}

/** Tasks-plugin priority vocabulary ↔ TaskCard's 1–4 scale. */
export function priorityWordToNumber(value: string): Priority | null {
  const normalized = value.trim().toLowerCase();
  switch (normalized) {
    case 'highest':
      return 1;
    case 'high':
      return 2;
    case 'medium':
      return 3;
    case 'low':
    case 'lowest':
    case 'none':
      return 4;
  }
  if (/^[1-4]$/.test(normalized)) return Number(normalized) as Priority;
  return null;
}

/** null means "default — omit the field on disk". */
export function priorityNumberToWord(priority: Priority): string | null {
  switch (priority) {
    case 1:
      return 'highest';
    case 2:
      return 'high';
    case 3:
      return 'medium';
    default:
      return null;
  }
}

const ISO_DATE_TIME = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?$/;

// Short dotted form used in real notes: `26.08.10` is 2026-08-10.
const SHORT_DOTTED_DATE_TIME = /^(?<year>\d{2})\.(?<month>\d{2})\.(?<day>\d{2})(?:[T ](?<hour>\d{2}):(?<minute>\d{2}))?$/;

// Countries that write dates with dots put the day first: `1.2.2027` is
// 1 February. The natural-language parser would read it as 2 January.
const DAY_FIRST_DATE_TIME = /^(?<day>\d{1,2})\.(?<month>\d{1,2})\.(?<year>\d{4})(?:(?:T|,? +)(?<hour>\d{1,2}):(?<minute>\d{2}))?$/;

function parseDottedScheduleValue(value: string): ScheduleDate | null {
  const parts = (SHORT_DOTTED_DATE_TIME.exec(value) ?? DAY_FIRST_DATE_TIME.exec(value))?.groups;
  if (!parts) return null;
  const year = Number(parts.year) + (parts.year.length === 2 ? 2000 : 0);
  const month = Number(parts.month);
  const day = Number(parts.day);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  if (parts.hour !== undefined && (Number(parts.hour) > 23 || Number(parts.minute) > 59)) return null;
  const pad = (part: string) => part.padStart(2, '0');
  const schedule: ScheduleDate = {
    isRecurring: false,
    date: `${year}-${pad(parts.month)}-${pad(parts.day)}`,
    ...(parts.hour !== undefined ? { time: `${pad(parts.hour)}:${parts.minute}` } : {}),
    string: ''
  };
  schedule.string = formatScheduleValue(schedule);
  return schedule;
}

/**
 * Fast-path parse of the canonical date grammar (`YYYY-MM-DD[THH:mm]`) plus
 * the dotted forms `YY.MM.DD[ HH:mm]` and `D.M.YYYY[ HH:mm]`, which are
 * canonicalized to ISO.
 */
export function parseIsoScheduleValue(value: string): ScheduleDate | null {
  const trimmed = value.trim();
  const match = trimmed.match(ISO_DATE_TIME);
  if (!match) return parseDottedScheduleValue(trimmed);
  return {
    isRecurring: false,
    date: match[1],
    ...(match[2] ? { time: match[2] } : {}),
    string: trimmed
  };
}

export function formatScheduleValue(sd: ScheduleDate): string {
  return sd.time ? `${sd.date}T${sd.time}` : sd.date;
}

export function formatDurationValue(duration: Duration): string | null {
  const hours = duration.hours || 0;
  const minutes = duration.minutes || 0;
  if (hours === 0 && minutes === 0) return null;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h${minutes}m`;
}

export function formatInlineField(key: string, value: string): string {
  // Brackets, unless the value breaks them (a project named `R[x]` ends the
  // field early); then parentheses if those read back exactly. Brackets and
  // parentheses inside a value can pair up as Markdown links, so check by
  // parsing rather than by looking for delimiter characters.
  const bracket = `[${key}:: ${value}]`;
  if (!/[[\]()]/.test(value)) return bracket;
  for (const candidate of [bracket, `(${key}:: ${value})`]) {
    const read = extractInlineFields(candidate);
    const canonical = normalizeFieldKey(key);
    const exact = read.rest.trim() === '' && (canonical
      ? read.foreign.length === 0 && read.known[canonical] === value.trim()
      : read.foreign.length === 1 && read.foreign[0] === candidate);
    if (exact) return candidate;
  }
  return bracket;
}
