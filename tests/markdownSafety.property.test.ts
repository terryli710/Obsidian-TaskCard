/**
 * @jest-environment jsdom
 *
 * Property tests for the one promise TaskCard may never break: a card edit
 * changes what the user edited and nothing else in the note. Documents and
 * edits are generated; fast-check shrinks any failure to a minimal note.
 * A longer hunt: TASKCARD_PROPERTY_RUNS=20000 npx jest markdownSafety
 */
import fc from 'fast-check';
import { countTaskDescriptionLines } from '../src/utils/taskLine';
import { markdownSourceContext } from '../src/utils/markdownSourceContext';
import { logger } from '../src/utils/log';
import { makeNoteHarness } from './__helpers__/noteHarness';

const RUNS = Number(process.env.TASKCARD_PROPERTY_RUNS ?? 300);
const { parser, validator, openCard } = makeNoteHarness();

/* ------------------------------------------------------------- generators */

const word = fc.constantFrom(
  'Call', 'Mei', 'draft', 'v2.1', '(soon)', 'a_b', '50%', 'C#', 'émile', '飞行棋', '—', '3pm', '"quoted"', "it's",
  '&', '1.', '*bold*', '**strong**', '~~old~~', '_it_', '\\[x\\]', '[^1]', '$x$', '==mark==', '🙂'
);
const literal = fc.constantFrom(
  '`code`', '`[due:: x]`', '[[Note|alias]]', '[[Note#^tc-abcdef]]', '[link](https://a.b/c?d=e#f)',
  'https://example.com/#frag', '%%hidden%%', '<!-- c -->', '`#TaskCard`', '![[image.png]]', '[ref][1]'
);
const tag = fc.constantFrom('#work', '#project/jiashu', '#中文', '#a-b_c', '#2026-plan');
const field = fc.constantFrom(
  '[due:: 2026-12-20]', '[due:: 26.12.20]', '[due:: tomorrow]', '[due::]', '[scheduled:: 2026-12-18]',
  '[scheduled:: 2026-12-18T09:30]', '[priority:: high]', '[priority:: urgent]', '[priority:: low]',
  '[duration:: 90m]', '[duration:: 1h]', '[project:: Side projects]', '(project:: R[1])',
  '[repeat:: every week]', '[repeat:: every day when done]', '[noted:: 2026-12-02]', '[lane:: deep]',
  '[id:: fu-sps001]', '(check:: 2026-12-19)', '[waiting:: Olivier]', '[completion:: 2026-12-01]'
);
const emoji = fc.constantFrom(
  '📅 2026-12-20', '⏳ 2026-12-18', '🛫 2026-12-01', '➕ 2026-11-30', '✅ 2026-12-02', '🔺', '⏫', '🔼', '🔽', '⏬',
  '🔁 every week', '🔁 every day when done', '🆔 abc123', '⛔ def456', '🏁 delete'
);
const blockId = fc.constantFrom('', '', ' ^tc-abc123', ' ^fu-tah001');

const linePart = (dialect: 'fields' | 'emoji') => fc.oneof(
  { weight: 6, arbitrary: word }, { weight: 2, arbitrary: literal }, { weight: 2, arbitrary: tag },
  { weight: 4, arbitrary: dialect === 'fields' ? field : emoji }
);
const taskBody = (dialect: 'fields' | 'emoji') => fc.tuple(
  word, fc.array(linePart(dialect), { maxLength: 7 }), fc.array(linePart(dialect), { maxLength: 4 }), blockId
).map(([first, before, after, id]) => [first, ...before, '#TaskCard', ...after].join(' ') + id);

const status = fc.constantFrom(' ', ' ', ' ', 'x', '/', '-', '!');
const marker = fc.constantFrom('-', '-', '-', '*', '+', '1.', '12)');

interface Note { lines: string[]; taskLine: number; eol: string }

const descriptionLine = fc.oneof(
  fc.tuple(status, word, word).map(([s, a, b]) => `- [${s}] ${a} ${b}`),
  fc.tuple(word, word).map(([a, b]) => `- ${a} ${b}`),
  fc.tuple(word, word).map(([a, b]) => `${a} ${b}`),
  fc.tuple(word, field).map(([a, f]) => `- [ ] ${a} #TaskCard ${f}`)
);
const outsideBlock = fc.constantFrom<string[]>(
  ['Plain paragraph'], ['# Heading'], [''], ['', ''], ['- plain item', '\t- nested'], ['- [ ] other task'],
  ['- [x] done #TaskCard [due:: 2026-01-01]', '    - kept'], ['```js', '- [ ] code #TaskCard', '```'],
  ['| a | b |', '| - | - |', '| 1 | 2 |'], ['> quote', '> more'], ['trailing spaces  '], ['%%', 'comment', '%%'], ['***']
);

const note = (dialect: 'fields' | 'emoji'): fc.Arbitrary<Note> => fc.record({
  before: fc.array(outsideBlock, { maxLength: 3 }),
  after: fc.array(outsideBlock, { maxLength: 3 }),
  indent: fc.constantFrom('', '', '', '> ', '> > '),
  marker, status, body: taskBody(dialect),
  unit: fc.constantFrom('\t', '    ', '      '),
  description: fc.array(fc.tuple(fc.integer({ min: 0, max: 2 }), descriptionLine), { maxLength: 4 }),
  eol: fc.constantFrom('\n', '\n', '\n', '\r\n')
}).map(({ before, after, indent, marker: m, status: s, body, unit, description, eol }) => {
  const head = before.flat();
  if (head.length > 0) head.push('');
  let depth = 0;
  const nested = description.map(([d, text]) => {
    depth = Math.min(d, depth + 1);
    return indent + unit + '\t'.repeat(unit === '\t' ? depth : 0) + '    '.repeat(unit === '\t' ? 0 : depth) + text;
  });
  return {
    lines: [...head, `${indent}${m} [${s}] ${body}`, ...nested, ...(after.length ? ['', ...after.flat()] : [])],
    taskLine: head.length,
    eol
  };
});

type Edit = { key: string; value: unknown };
const date = (value: string) => ({ isRecurring: false, date: value, string: value });
const attributeEdit: fc.Arbitrary<Edit> = fc.oneof(
  fc.constantFrom(1, 2, 3, 4).map(value => ({ key: 'priority', value })),
  fc.constantFrom(null, date('2027-01-02')).map(value => ({ key: 'due', value })),
  fc.constantFrom(null, date('2027-01-03')).map(value => ({ key: 'schedule', value })),
  fc.constantFrom(null, { hours: 0, minutes: 45 }).map(value => ({ key: 'duration', value })),
  fc.constantFrom(null, { id: 'p', name: 'New project' }).map(value => ({ key: 'project', value })),
  fc.constantFrom(null, 'every month').map(value => ({ key: 'recurrence', value })),
  fc.constantFrom(true, false).map(value => ({ key: 'completed', value }))
);

/* ---------------------------------------------------------------- harness */

const open = (source: Note) => openCard(source.lines.join(source.eol), source.taskLine);

const isCard = (source: Note) =>
  markdownSourceContext(source.lines.join(source.eol).split('\n')).taskLines.has(source.taskLine) &&
  validator.isTaskCardTaskMarkdown(source.lines[source.taskLine]);

/** Whitespace-separated pieces of a task line, without the fields `key` owns. */
const FIELD_OF: Record<string, RegExp> = {
  priority: /[[(]priority::[^\])]*[\])]|[🔺⏫🔼🔽⏬]/gu, due: /[[(]due::[^\])]*[\])]|📅 \S+/gu,
  schedule: /[[(]scheduled::[^\])]*[\])]|⏳ \S+/gu, duration: /[[(]duration::[^\])]*[\])]/g,
  project: /\[project::[^\]]*\]|\(project::[^)]*\)/g, recurrence: /[[(]repeat::[^\])]*[\])]|🔁 every (?:week|day)(?: when done)?/gu,
  completed: /[[(](?:completion|repeat)::[^\])]*[\])]|✅ \S+|🔁 every (?:week|day)(?: when done)?/gu
};
const SIGNIFIERS = /[📅⏳🛫➕✅🔺⏫🔼🔁]/gu;
/** Low priorities have no default value to hide behind: they are written as words. */
const lowAsWords = (line: string) => line.replace(/🔽/gu, ' low ').replace(/⏬/gu, ' lowest ');
const pieces = (line: string, editedKey?: string) => {
  let text = line.replace(/^[\s>]*(?:[-*+]|\d+[.)])\s+\[.\]\s+/, '').replace(/\s\^[\w-]+\s*$/, '');
  const ignored = editedKey && FIELD_OF[editedKey];
  if (ignored) text = text.replace(ignored, ' ');
  return lowAsWords(text).replace(SIGNIFIERS, ' ').split(/\s+/).filter(Boolean);
};
const missing = (wanted: string[], line: string) => {
  let rest = lowAsWords(line);
  return wanted.sort((a, b) => b.length - a.length).filter(piece => {
    const at = rest.indexOf(piece);
    if (at < 0) return true;
    rest = rest.slice(0, at) + ' ' + rest.slice(at + piece.length);
    return false;
  });
};

let spies: jest.SpyInstance[];
beforeAll(() => {
  jest.useFakeTimers({ doNotFake: ['setTimeout', 'setImmediate', 'queueMicrotask', 'nextTick'] })
    .setSystemTime(new Date('2026-12-15T10:00:00'));
});
afterAll(() => jest.useRealTimers());
beforeEach(() => {
  spies = (['info', 'warn', 'error', 'debug'] as const).map(level =>
    jest.spyOn(logger, level).mockImplementation(() => logger));
});
afterEach(() => spies.forEach(spy => spy.mockRestore()));

/* ------------------------------------------------------------- properties */

describe.each(['fields', 'emoji'] as const)('card edits never damage a note (%s lines)', (dialect) => {
  it('an attribute edit changes only the task line, and loses nothing on it', async () => {
    await fc.assert(fc.asyncProperty(note(dialect), attributeEdit, async (source, edit) => {
      fc.pre(isCard(source));
      const { rawLines, start, task, manager, read } = open(source);
      fc.pre(!(edit.key === 'completed' && edit.value === true && task.hasRecurrence()));
      const before = rawLines[start];
      await manager.updateObsidianTaskAttribute(edit.key, edit.value);
      const after = read().split('\n');
      expect(after.slice(0, start)).toEqual(rawLines.slice(0, start));
      expect(after.slice(start + 1)).toEqual(rawLines.slice(start + 1));
      expect(after[start].endsWith('\r')).toBe(before.endsWith('\r'));
      expect(missing(pieces(before, edit.key), after[start])).toEqual([]);
    }), { numRuns: RUNS });
  });

  it('completing a recurring task keeps the original block and adds one after it', async () => {
    await fc.assert(fc.asyncProperty(note(dialect), async (source) => {
      fc.pre(isCard(source));
      const { rawLines, start, end, task, manager, read } = open(source);
      fc.pre(task.hasRecurrence() && !task.completed);
      await manager.updateObsidianTaskAttribute('completed', true);
      const after = read().split('\n');
      const size = end - start;
      if (after.length === rawLines.length) { expect(read()).toBe(rawLines.join('\n')); return; }
      expect(after.length).toBe(rawLines.length + size);
      expect(after.slice(0, start)).toEqual(rawLines.slice(0, start));
      expect(after.slice(start + 1, end)).toEqual(rawLines.slice(start + 1, end));
      expect(after.slice(end + size)).toEqual(rawLines.slice(end));
      expect(missing(pieces(rawLines[start], 'completed'), after[start])).toEqual([]);
    }), { numRuns: RUNS });
  });
});

describe('editing a description in a card', () => {
  it('changes only the edited line: every other line keeps its bytes', async () => {
    await fc.assert(fc.asyncProperty(note('fields'), fc.nat(), fc.constantFrom('edit', 'tick', 'append', 'remove'),
      async (source, pick, action) => {
        fc.pre(isCard(source));
        const { rawLines, start, end, task, manager, read } = open(source);
        fc.pre(end - start > 1);
        const lines = task.description.split('\n');
        const at = pick % lines.length;
        const next = [...lines];
        if (action === 'edit') next[at] = lines[at].replace(/\r?$/, ' more$&');
        if (action === 'tick') next[at] = lines[at].replace(/\[.\]/, '[x]');
        if (action === 'append') next.push('- [ ] added');
        if (action === 'remove') next.splice(at, 1);
        fc.pre(next.join('\n') !== lines.join('\n'));
        await manager.updateObsidianTaskAttribute('description', next.join('\n'));
        const after = read().split('\n');
        // the last line of a file gains or loses its CR with the line below it
        const atEnd = end === rawLines.length;
        const bytes = (list: string[]) => atEnd ? list.map(line => line.replace(/\r$/, '')) : list;
        const raw = bytes(rawLines.slice(start + 1, end));
        const written = bytes(after.slice(start + 1, start + 1 + next.length));
        expect(after.slice(0, start)).toEqual(rawLines.slice(0, start));
        expect(after.slice(start + 1 + next.length)).toEqual(rawLines.slice(end));
        if (action === 'append') expect(written.slice(0, -1)).toEqual(raw);
        else if (action === 'remove') expect(written).toEqual(raw.filter((_, i) => i !== at));
        else expect(written.filter((_, i) => i !== at)).toEqual(raw.filter((_, i) => i !== at));
      }), { numRuns: RUNS });
  });

  it('reads back what was typed', async () => {
    const typed = fc.array(fc.oneof(descriptionLine, fc.constant(''), descriptionLine.map(l => '    ' + l),
      fc.constantFrom('```', '\tcode', '> quote', '# heading', '---')), { minLength: 1, maxLength: 6 }).map(l => l.join('\n'));
    await fc.assert(fc.asyncProperty(note('fields'), typed, async (source, text) => {
      fc.pre(isCard(source) && source.eol === '\n' && text.trim() !== '' && !/^\s/.test(text));
      const { rawLines, start, end, task, manager, read } = open(source);
      fc.pre(text !== task.description);
      await manager.updateObsidianTaskAttribute('description', text);
      const after = read().split('\n');
      const size = 1 + countTaskDescriptionLines(after, start);
      const back = parser.parseAnyTaskFromFileLines(after.slice(start)).description;
      // indented text after a blank line is a code block of its own, not part of
      // the task: the card lets go of it, the note keeps it
      const unfenced = text.replace(/^```[\s\S]*?(?:^```$|$(?![\s\S]))/gm, '```');
      if (/\n[ \t]*\n(?:\t| {4})/.test(unfenced)) {
        const solid = (lines: string[]) => lines.map(line => line.replace(/^[\s>]+/, '').trimEnd()).filter(Boolean);
        expect(solid(after)).toEqual(solid([...rawLines.slice(0, start), after[start], ...text.split('\n'), ...rawLines.slice(end)]));
        return;
      }
      const normal = (value: string) => value.split('\n').map(l => l.replace(/\t/g, '    ').trimEnd()).join('\n').trimEnd();
      expect(normal(back)).toBe(normal(text));
      expect(after.slice(start + size).join('\n').trimStart()).toBe(rawLines.slice(end).join('\n').trimStart());
    }), { numRuns: RUNS });
  });
});

describe('text and label edits', () => {
  it('a new title keeps every field, tag and the block id', async () => {
    await fc.assert(fc.asyncProperty(note('fields'), fc.array(fc.oneof(word, literal), { minLength: 1, maxLength: 4 }),
      async (source, words) => {
        fc.pre(isCard(source));
        const { rawLines, start, task, manager, read } = open(source);
        const title = words.join(' ');
        fc.pre(title !== task.content);
        await manager.updateObsidianTaskAttribute('content', title);
        const after = read().split('\n');
        if (after[start] === rawLines[start]) return; // refused, nothing written
        expect(after.filter((_, i) => i !== start)).toEqual(rawLines.filter((_, i) => i !== start));
        const back = parser.parseAnyTaskMarkdown(after[start]);
        expect(back.content.replace(/\s+/g, ' ')).toBe(title);
        expect([...back.labels].sort()).toEqual([...task.labels].sort());
        const fields = rawLines[start].match(/[[(][a-z]+::[^\])]*(?:\[1\])?[\])]/g) ?? [];
        const literalFree = fields.filter(f => !rawLines[start].includes('`' + f));
        expect(missing(literalFree, after[start])).toEqual([]);
      }), { numRuns: RUNS });
  });
});
