import { Prec, RangeSetBuilder, type Text } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view';
import { setIcon } from 'obsidian';
import { moment } from '../utils/obsidianMoment';
import { get } from 'svelte/store';
import { SettingStore } from '../settings';
import {
  findBlockIdSpan,
  findIndicatorTagSpan,
  findInlineFieldSpans,
  priorityWordToNumber,
  type KnownFieldKey
} from '../taskModule/fieldSyntax';
import { isTaskCardTaskLine } from '../taskModule/taskValidator';
import { markdownSourceContext } from '../utils/markdownSourceContext';

const FIELD_ICONS: Partial<Record<KnownFieldKey, string>> = {
  due: 'calendar-x',
  scheduled: 'calendar-clock',
  repeat: 'repeat',
  duration: 'hourglass',
  project: 'folder',
  completion: 'calendar-check'
};

const CONCEALED_FIELD_KEYS = new Set<KnownFieldKey>([
  'due',
  'scheduled',
  'repeat',
  'duration',
  'project',
  'priority',
  'completion'
]);

type PriorityClass = 'taskcard-lp-priority-1' | 'taskcard-lp-priority-2' | 'taskcard-lp-priority-3';

interface FieldRenderSpec {
  from: number;
  to: number;
  key: KnownFieldKey;
  displayText: string;
  icon: string | null;
  tone: 'accent' | 'muted';
}

interface TaskCardConcealPlan {
  fields: FieldRenderSpec[];
  hiddenFields: Array<{ from: number; to: number }>;
  indicatorTag: { from: number; to: number } | null;
  blockId: { from: number; to: number } | null;
  priorityClass: PriorityClass | null;
}

function isLivePreview(view: EditorView): boolean {
  return !!view.dom.closest('.markdown-source-view.is-live-preview');
}

function formatFieldDisplayValue(key: KnownFieldKey, value: string): string {
  if (key !== 'due' && key !== 'scheduled' && key !== 'completion') return value;
  const trimmed = value.trim();
  const parsed = moment(trimmed, ['YYYY-MM-DD', 'YYYY-MM-DD HH:mm', 'YYYY-MM-DDTHH:mm'], true);
  if (!parsed.isValid()) return trimmed;
  return parsed.format(parsed.hour() === 0 && parsed.minute() === 0 && !/[T ]\d{2}:\d{2}$/.test(trimmed) ? 'MMM D' : 'MMM D, H:mm');
}

export function getTaskCardConcealPlan(
  lineText: string,
  indicatorTag: string
): TaskCardConcealPlan | null {
  if (!isTaskCardTaskLine(lineText, indicatorTag)) return null;

  const candidateFields = findInlineFieldSpans(lineText).filter(
    (field) => field.canonicalKey && CONCEALED_FIELD_KEYS.has(field.canonicalKey)
  );
  const fields: FieldRenderSpec[] = candidateFields
    .filter((field) => field.canonicalKey !== 'priority')
    .map((field) => ({
      from: field.from,
      to: field.to,
      key: field.canonicalKey,
      displayText: formatFieldDisplayValue(
        field.canonicalKey,
        field.value
      ),
      icon: FIELD_ICONS[field.canonicalKey] ?? null,
      tone:
        field.canonicalKey === 'due' || field.canonicalKey === 'scheduled'
          ? 'accent'
          : 'muted'
    }));

  const priorityField = candidateFields.find(
    (field) => field.canonicalKey === 'priority'
  );
  const priorityValue = priorityField
    ? priorityWordToNumber(priorityField.value)
    : null;
  // Matches the Reading-mode checkbox tint in src/ui/TaskCard.svelte exactly
  // (priority 1/2/3 tinted, 4 unstyled) so a task's color never changes
  // between Live Preview and Reading mode.
  let priorityClass: PriorityClass | null = null;
  if (priorityValue === 1) {
    priorityClass = 'taskcard-lp-priority-1';
  } else if (priorityValue === 2) {
    priorityClass = 'taskcard-lp-priority-2';
  } else if (priorityValue === 3) {
    priorityClass = 'taskcard-lp-priority-3';
  }

  return {
    fields,
    hiddenFields: priorityField
      ? [{ from: priorityField.from, to: priorityField.to }]
      : [],
    indicatorTag: findIndicatorTagSpan(lineText, indicatorTag),
    blockId: findBlockIdSpan(lineText),
    priorityClass
  };
}

function rangeTouchesSelection(
  from: number,
  to: number,
  updateRanges: readonly { from: number; to: number }[]
): boolean {
  return updateRanges.some((range) => {
    if (range.from === range.to) {
      return range.from >= from && range.from <= to;
    }
    return range.from < to && range.to > from;
  });
}

class HiddenWidget extends WidgetType {
  toDOM(): HTMLElement {
    const span = createSpan();
    span.className = 'taskcard-lp-hidden';
    span.setAttribute('aria-hidden', 'true');
    return span;
  }

  eq(): boolean {
    return true;
  }

  ignoreEvent(event: Event): boolean {
    return event instanceof MouseEvent;
  }
}

class FieldWidget extends WidgetType {
  constructor(
    private readonly icon: string | null,
    private readonly displayText: string,
    private readonly tone: 'accent' | 'muted'
  ) {
    super();
  }

  eq(other: FieldWidget): boolean {
    return (
      this.icon === other.icon &&
      this.displayText === other.displayText &&
      this.tone === other.tone
    );
  }

  toDOM(): HTMLElement {
    const span = createSpan();
    span.className = `taskcard-lp-field taskcard-lp-field-${this.tone}`;
    span.setAttribute('aria-hidden', 'true');

    if (this.icon) {
      const iconEl = createSpan();
      iconEl.className = 'taskcard-lp-field-icon';
      setIcon(iconEl, this.icon);
      span.appendChild(iconEl);
    }

    const textEl = createSpan();
    textEl.className = 'taskcard-lp-field-text';
    textEl.textContent = this.displayText;
    span.appendChild(textEl);
    return span;
  }

  ignoreEvent(event: Event): boolean {
    return event instanceof MouseEvent;
  }
}

const COMPLETED_LINE = /^[\s>]*(?:[-*+]|\d+[.)])\s+\[[xX]\]\s+/;
const LABEL = /\s#[^\s#]+/g;

/**
 * The pieces of a completed task line that each get their own strike: the
 * title, every label, and any inline field this plugin does not render.
 * Obsidian strikes the whole editor line, but that line skips the metadata
 * widgets and leaves a dash in every space between them. Whitespace around a
 * piece, concealed text and known fields (their widgets strike themselves)
 * are therefore left out. Null when the task is not completed.
 */
export function getCompletedStrikeSpans(
  lineText: string,
  plan: TaskCardConcealPlan
): Array<{ from: number; to: number }> | null {
  const start = COMPLETED_LINE.exec(lineText)?.[0].length;
  if (start === undefined) return null;

  const skipped = [...plan.fields, ...plan.hiddenFields, plan.indicatorTag, plan.blockId].filter((span) => !!span);
  const isSkipped = (from: number) => skipped.some((span) => from >= span.from && from < span.to);
  const ownPiece = [
    ...findInlineFieldSpans(lineText),
    ...[...lineText.matchAll(LABEL)].map((match) => ({ from: match.index + 1, to: match.index + match[0].length }))
  ].filter((span) => span.from >= start && !isSkipped(span.from));

  const pieces: Array<{ from: number; to: number }> = [];
  const add = (from: number, to: number) => {
    const text = lineText.slice(from, to);
    if (!text.trim()) return;
    pieces.push({ from: from + text.length - text.trimStart().length, to: from + text.trimEnd().length });
  };
  let at = start;
  for (const span of [...skipped, ...ownPiece].sort((a, b) => a.from - b.from)) {
    if (span.from < at) continue;
    add(at, span.from);
    if (!isSkipped(span.from)) add(span.from, span.to);
    at = span.to;
  }
  add(at, lineText.length);
  return pieces;
}

interface DecorationSpan {
  from: number;
  to: number;
  decoration: Decoration;
}

/**
 * Pure per-line span computation: given one line's text, its offset into the
 * document, the indicator tag, and the current selection, returns every
 * decoration span the line contributes — unsorted, in plan order. Kept
 * side-effect free (no EditorView) so it can be exercised directly in tests.
 */
function collectLineDecorationSpans(
  lineText: string,
  lineFrom: number,
  indicatorTag: string,
  selectionRanges: readonly { from: number; to: number }[]
): DecorationSpan[] {
  const plan = getTaskCardConcealPlan(lineText, indicatorTag);
  if (!plan) return [];

  const spans: DecorationSpan[] = [];

  const strikes = getCompletedStrikeSpans(lineText, plan);
  const lineClass = [plan.priorityClass, strikes && 'taskcard-lp-done'].filter(Boolean).join(' ');
  if (lineClass) {
    spans.push({
      from: lineFrom,
      to: lineFrom,
      decoration: Decoration.line({ attributes: { class: lineClass } })
    });
  }
  for (const strike of strikes ?? []) {
    spans.push({
      from: lineFrom + strike.from,
      to: lineFrom + strike.to,
      decoration: Decoration.mark({ class: 'taskcard-lp-strike' })
    });
  }

  for (const field of plan.fields) {
    const from = lineFrom + field.from;
    const to = lineFrom + field.to;
    if (rangeTouchesSelection(from, to, selectionRanges)) continue;
    spans.push({
      from,
      to,
      decoration: Decoration.replace({
        widget: new FieldWidget(field.icon, field.displayText, field.tone)
      })
    });
  }

  for (const span of [...plan.hiddenFields, plan.indicatorTag, plan.blockId]) {
    if (!span) continue;
    const from = lineFrom + span.from;
    const to = lineFrom + span.to;
    if (rangeTouchesSelection(from, to, selectionRanges)) continue;
    spans.push({ from, to, decoration: Decoration.replace({ widget: new HiddenWidget() }) });
  }

  return spans;
}

/**
 * Builds the full decoration set for a list of lines. Spans are collected
 * per line and then sorted by `from` (stable) before being handed to
 * RangeSetBuilder — CM6 requires strictly ascending `from`/`startSide`
 * ordering across the *whole* set, and within a single line the indicator
 * tag / priority field spans can sit earlier than fields already collected,
 * so per-loop insertion order is not safe to add directly.
 *
 * Exported as a pure function (no EditorView) so it can be exercised in
 * tests via the real RangeSetBuilder without constructing a full editor.
 */
export function buildDecorationsForLines(
  lines: readonly { text: string; from: number }[],
  indicatorTag: string,
  selectionRanges: readonly { from: number; to: number }[] = [],
  sourceLines: readonly { text: string; from: number }[] = lines,
  context: SourceContext = markdownSourceContext(sourceLines.map(line => line.text))
): DecorationSet {
  const spans: DecorationSpan[] = [];
  const eligible = new Map(sourceLines.map((line, index) => [line.from, index]));
  for (const line of lines) {
    const index = eligible.get(line.from);
    if (index === undefined || !context.taskLines.has(index)) continue;
    spans.push(...collectLineDecorationSpans(context.maskedLines[index], line.from, indicatorTag, selectionRanges));
  }
  spans.sort((a, b) => a.from - b.from);

  const builder = new RangeSetBuilder<Decoration>();
  for (const span of spans) {
    builder.add(span.from, span.to, span.decoration);
  }
  return builder.finish();
}

type SourceContext = ReturnType<typeof markdownSourceContext>;

/** Whole-document block context for one immutable CM6 document. Cursor
 * moves, selections and scrolling keep the same `Text`, so they reuse it
 * instead of re-parsing the note on every update. */
export interface DocumentContextCache {
  doc: Text;
  sourceLines: { text: string; from: number }[];
  context: SourceContext;
}

export function documentContext(doc: Text, cache: DocumentContextCache | null): DocumentContextCache {
  if (cache?.doc === doc) return cache;
  // Visible ranges can begin inside a fence/comment. Always derive block
  // context from the complete document before decorating the viewport.
  const sourceLines: { text: string; from: number }[] = [];
  for (let number = 1; number <= doc.lines; number++) {
    const line = doc.line(number);
    sourceLines.push({ text: line.text, from: line.from });
  }
  return { doc, sourceLines, context: markdownSourceContext(sourceLines.map(line => line.text)) };
}

function buildDecorations(view: EditorView, cache: { current: DocumentContextCache | null }): DecorationSet {
  const settings = get(SettingStore);
  if (!settings.displaySettings.styleMetadataInLivePreview) {
    return Decoration.none;
  }
  if (!isLivePreview(view)) {
    return Decoration.none;
  }

  const indicatorTag = settings.parsingSettings.indicatorTag;
  const seenLines = new Set<number>();
  const selectionRanges = view.state.selection.ranges.map((range) => ({
    from: range.from,
    to: range.to
  }));

  const lines: { text: string; from: number }[] = [];
  for (const visible of view.visibleRanges) {
    let line = view.state.doc.lineAt(visible.from);
    while (line.from <= visible.to) {
      if (!seenLines.has(line.number)) {
        seenLines.add(line.number);
        lines.push({ text: line.text, from: line.from });
      }

      if (line.to >= visible.to) break;
      line = view.state.doc.line(line.number + 1);
    }
  }

  const current = cache.current = documentContext(view.state.doc, cache.current);
  return buildDecorationsForLines(lines, indicatorTag, selectionRanges, current.sourceLines, current.context);
}

/**
 * Wrapped in Prec.high: Dataview (>=0.5.68) also replace-decorates
 * `[key:: value]` spans in Live Preview, and CM6 resolves overlapping replace
 * decorations by extension precedence, falling back to registration order.
 * Registration order inverts whenever this plugin is reloaded after Dataview
 * (hot-reload does this on every rebuild), which handed the fields to
 * Dataview's boxed pills instead of the conceal chips. Explicit precedence
 * makes the conceal win regardless of load order.
 */
export function createTaskCardLivePreviewConcealExtension() {
  return Prec.high(ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      private readonly cache: { current: DocumentContextCache | null } = { current: null };

      constructor(view: EditorView) {
        this.decorations = buildDecorations(view, this.cache);
      }

      update(update: ViewUpdate): void {
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.selectionSet
        ) {
          this.decorations = buildDecorations(update.view, this.cache);
        }
      }
    },
    {
      decorations: (value) => value.decorations
    }
  ));
}
