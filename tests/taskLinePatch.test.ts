import { writable } from 'svelte/store';
import { App } from 'obsidian';
import { ObsidianTask } from '../src/taskModule/task';
import { TaskParser } from '../src/taskModule/taskParser';
import { TaskFormatter } from '../src/taskModule/taskFormatter';
import { TaskMonitor } from '../src/taskModule/taskMonitor';
import { TaskValidator } from '../src/taskModule/taskValidator';
import { ProjectModule } from '../src/taskModule/project';
import { FileOperator } from '../src/renderer/fileOperator';
import { completeRecurringTaskInFile } from '../src/taskModule/recurrence';
import { findInlineFieldSpans } from '../src/taskModule/fieldSyntax';
import { canonicalFieldValues, UnsafeTaskLineEdit } from '../src/taskModule/taskLinePatch';
import { logger } from '../src/utils/log';

const FIXTURES = [
  '- [ ] Test the liuyao AI model and optimize the prompt #TaskCard [project:: Liuyao] [scheduled:: 2026-11-17] [noted:: 2026-08-20] [lane:: batch] [id:: fu-ly006] [check:: 2026-11-16]',
  '- [x] Publish Jiashu #TaskCard [project:: Jiashu] [noted:: 2026-11-06] [lane:: quick] [id:: fu-jia002] #project/jiashu [done:: 2026-11-10]',
  '- [ ] Book the Tahoe stage 1 slot and answer Tom - read [[26.08.12 ML Engineer @ Tahoe Therapeutics (via Tom Sneyd)]] #TaskCard [project:: Career] ^fu-tah001',
  '- [ ] Thing #TaskCard [scheduled:: 26.08.10] [project:: X]',
  '- [ ] Thing #TaskCard [scheduled::] [project:: X]',
  '- [ ] Thing #TaskCard [priority:: urgent] [duration:: abc] (lane:: x)'
];

const settings = (writeCompletionDate = true) =>
  writable({
    parsingSettings: {
      indicatorTag: 'TaskCard',
      markdownStartingNotation: '%%*',
      markdownEndingNotation: '*%%',
      markdownSuffix: ' .',
      writeCompletionDate
    },
    displaySettings: {
      defaultMode: 'single-line',
      upcomingMinutes: 15,
      queryDisplayMode: 'line',
      styleMetadataInLivePreview: true
    },
    userMetadata: { defaultProject: { id: 'proj-default', name: 'Default Project' } }
  });

/** Small deterministic PRNG (mulberry32). */
function prng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('taskLinePatch', () => {
  let spies: jest.SpyInstance[];
  let parser: TaskParser;
  let formatter: TaskFormatter;

  const build = (writeCompletionDate = true) => {
    parser = new TaskParser(settings(writeCompletionDate) as any, new ProjectModule());
    formatter = new TaskFormatter(settings(writeCompletionDate) as any);
    // as wired in the plugin: every in-place patch must re-parse as intended
    formatter.lineStateOf = (line) => parser.parseAnyTaskMarkdown(line)?.metadata?.sourceLineState;
  };
  const parse = (line: string) => parser.parseAnyTaskMarkdown(line);
  const write = (task: ObsidianTask) => formatter.taskToMarkdown(task);
  const rawFields = (line: string) => findInlineFieldSpans(line).map((s) => s.raw);

  beforeAll(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-17T10:00:00'));
  });
  afterAll(() => {
    jest.useRealTimers();
  });
  beforeEach(() => {
    spies = (['info', 'warn', 'error', 'debug'] as const).map((level) =>
      jest.spyOn(logger, level).mockImplementation(() => logger)
    );
    build();
  });
  afterEach(() => spies.forEach((spy) => spy.mockRestore()));

  describe('round trip of real lines', () => {
    it.each(FIXTURES)('returns %s byte-identical', (line) => {
      expect(formatter.taskToLine(parse(line), { mintId: false })).toBe(line);
    });

    it.each(FIXTURES.filter((line) => !/\^[\w-]+$/.test(line)))(
      'only appends a minted id to %s', (line) => {
        const out = formatter.taskToLine(parse(line));
        expect(out).toMatch(/^.* \^tc-[a-z0-9]{6}$/);
        expect(out.replace(/ \^tc-[a-z0-9]{6}$/, '')).toBe(line);
      }
    );

    it('keeps trailing whitespace and the source byte-identical when nothing changed', () => {
      const line = FIXTURES[0] + '  ';
      expect(formatter.taskToLine(parse(line), { mintId: false })).toBe(line);
    });

    it('returns multi-line sources unchanged', () => {
      const source = FIXTURES[0] + ' ^fu-ly006\n      [noted:: 2026-08-20] [lane:: batch]\n    more text';
      expect(formatter.taskToMarkdown(parse(source))).toBe(source);
    });

    it('does not raise errors for empty known values', () => {
      const notices: string[] = [];
      parser.parseTaskMarkdown(FIXTURES[4], (msg) => notices.push(msg));
      expect(notices).toEqual([]);
    });
  });

  describe('edits', () => {
    const fixture = FIXTURES[0] + ' ^fu-ly006';

    const assertOnlyEdited = (before: string, after: string, edited: string[]) => {
      const kept = findInlineFieldSpans(before).filter(
        (s) => !edited.includes(s.canonicalKey ?? s.key)
      );
      const afterRaw = rawFields(after);
      let cursor = -1;
      for (const span of kept) {
        const at = afterRaw.indexOf(span.raw);
        expect(at).toBeGreaterThan(cursor);
        cursor = at;
      }
      expect(after).toContain('#TaskCard');
    };

    it('replaces a changed priority by appending only the new field', () => {
      const task = parse(fixture);
      task.priority = 1;
      const out = write(task);
      expect(out).toBe(fixture.replace(' ^fu-ly006', '') + ' [priority:: highest] ^fu-ly006');
      assertOnlyEdited(fixture, out, ['priority']);
    });

    it('replaces a changed due in place', () => {
      const task = parse(fixture);
      task.due = { isRecurring: false, date: '2026-12-01', string: '2026-12-01' };
      const out = write(task);
      expect(out).toBe(fixture.replace(' ^fu-ly006', '') + ' [due:: 2026-12-01] ^fu-ly006');
      assertOnlyEdited(fixture, out, ['due']);
    });

    it('replaces the scheduled span in place and keeps order', () => {
      const task = parse(fixture);
      task.schedule = { isRecurring: false, date: '2026-12-01', string: '2026-12-01' };
      expect(write(task)).toBe(fixture.replace('[scheduled:: 2026-11-17]', '[scheduled:: 2026-12-01]'));
    });

    it('changes the project in place', () => {
      const task = parse(fixture);
      task.project = { id: '', name: 'Other', color: '#fff' };
      expect(write(task)).toBe(fixture.replace('[project:: Liuyao]', '[project:: Other]'));
    });

    it('clears a field by removing only its span', () => {
      const task = parse(fixture);
      task.project = null;
      expect(write(task)).toBe(fixture.replace(' [project:: Liuyao]', ''));
      const lone = parse('- [ ] A #TaskCard [project:: P]');
      lone.project = null;
      expect(write(lone).replace(/ \^tc-\w+$/, '')).toBe('- [ ] A #TaskCard');
    });

    it('replaces the span of an unparseable known value in place', () => {
      const task = parse(FIXTURES[3]);
      task.schedule = { isRecurring: false, date: '2026-12-01', string: '2026-12-01' };
      expect(write(task).replace(/ \^tc-\w+$/, '')).toBe(
        '- [ ] Thing #TaskCard [scheduled:: 2026-12-01] [project:: X]'
      );
      const empty = parse(FIXTURES[4]);
      empty.schedule = { isRecurring: false, date: '2026-12-01', string: '2026-12-01' };
      expect(write(empty).replace(/ \^tc-\w+$/, '')).toBe(
        '- [ ] Thing #TaskCard [scheduled:: 2026-12-01] [project:: X]'
      );
    });

    it('keeps unparseable priority and duration unless the user sets them', () => {
      const task = parse(FIXTURES[5]);
      task.priority = 2;
      expect(write(task).replace(/ \^tc-\w+$/, '')).toBe(
        '- [ ] Thing #TaskCard [priority:: high] [duration:: abc] (lane:: x)'
      );
    });

    it('completing writes the completion date after the block-id-less body', () => {
      const task = parse(FIXTURES[1].replace('[x]', '[ ]'));
      task.completed = true;
      task.completionDate = '2026-11-17';
      const out = write(task).replace(/ \^tc-\w+$/, '');
      expect(out).toBe(
        FIXTURES[1].replace('[x]', '[x]') + ' [completion:: 2026-11-17]'
      );
    });

    it('never touches the completion field when writeCompletionDate is off', () => {
      build(false);
      const open = '- [ ] A #TaskCard [completion:: 2026-01-01] [lane:: q]';
      const task = parse(open);
      task.completed = true;
      task.completionDate = '2026-11-17';
      expect(write(task).replace(/ \^tc-\w+$/, '')).toBe(
        '- [x] A #TaskCard [completion:: 2026-01-01] [lane:: q]'
      );
      const done = parse('- [x] A #TaskCard [lane:: q]');
      done.completionDate = '2026-11-17';
      expect(write(done).replace(/ \^tc-\w+$/, '')).toBe('- [x] A #TaskCard [lane:: q]');
    });

    it('removes the completion field on uncheck when enabled', () => {
      const task = parse('- [x] A #TaskCard [completion:: 2026-11-10] [lane:: q]');
      task.completed = false;
      task.completionDate = null;
      expect(write(task).replace(/ \^tc-\w+$/, '')).toBe('- [ ] A #TaskCard [lane:: q]');
    });

    it('rewrites text but keeps every field verbatim after it', () => {
      const task = parse(FIXTURES[1]);
      task.content = 'Publish Jiashu v2';
      const out = write(task);
      // tags are part of the rewritten text, so they follow the content
      expect(out.startsWith('- [x] Publish Jiashu v2 #project/jiashu #TaskCard [project:: Jiashu]')).toBe(true);
      assertOnlyEdited(FIXTURES[1], out, []);
      expect(out).toContain('[done:: 2026-11-10]');
    });

    it('changes labels while keeping fields and the block id', () => {
      const task = parse(fixture);
      task.labels = ['#new'];
      const out = write(task);
      expect(out).toContain('#new');
      expect(out.endsWith(' ^fu-ly006')).toBe(true);
      assertOnlyEdited(fixture, out, []);
    });

    it('replaces a block id when the task is given a new one', () => {
      const task = parse('- [ ] A #TaskCard [lane:: q] ^tc-old111');
      task.id = 'tc-new222';
      expect(write(task)).toBe('- [ ] A #TaskCard [lane:: q] ^tc-new222');
    });

    it('edits the span the parser read when a key appears in both bracket styles', () => {
      const line = '- [ ] Pick #TaskCard (due:: 2026-01-01) [due:: 2026-02-02] ^tc-dupkey';
      const task = parse(line);
      expect(task.due?.date).toBe('2026-02-02');
      task.due = { isRecurring: false, date: '2026-03-03', string: '2026-03-03' };
      expect(formatter.taskToLine(task)).toBe(
        '- [ ] Pick #TaskCard (due:: 2026-01-01) [due:: 2026-03-03] ^tc-dupkey'
      );
    });

    it('falls back to the canonical writer for emoji lines', () => {
      const task = parse('- [ ] A #TaskCard 📅 2026-11-20 [lane:: q]');
      expect(task.metadata.sourceLineState.emoji).toBe('values');
      expect(write(task).replace(/ \^tc-\w+$/, '')).toBe(
        '- [ ] A #TaskCard [due:: 2026-11-20] [lane:: q]'
      );
    });
  });

  describe('review regressions', () => {
    const strip = (line: string) => line.replace(/ \^tc-\w+$/, '');
    const dated = (date: string) => ({ isRecurring: false, date, string: date });

    it('masks code and nested text exactly like the parser', () => {
      const task = parse('- [ ] A #work #TaskCard [note:: `a]b`] ^tc-abc123');
      task.labels = [];
      expect(write(task)).toBe('- [ ] A #TaskCard [note:: `a]b`] ^tc-abc123');
      const nested = parse('- [ ] A #TaskCard [lane:: (priority:: medium)]');
      nested.priority = 1;
      expect(strip(write(nested))).toBe('- [ ] A #TaskCard [lane:: (priority:: medium)] [priority:: highest]');
    });

    it('clears every duplicate of a key', () => {
      const task = parse('- [ ] A #TaskCard [due:: 2026-01-01] [due:: 2026-02-02] ^tc-abc123');
      task.due = null;
      expect(write(task)).toBe('- [ ] A #TaskCard ^tc-abc123');
      expect(parse(write(task)).due ?? null).toBeNull();
    });

    it('picks a delimiter the new value cannot terminate', () => {
      const task = parse('- [ ] A #TaskCard (project:: Old) ^tc-abc123');
      task.project = { id: '', name: 'Research (A)', color: '#000' };
      expect(write(task)).toBe('- [ ] A #TaskCard [project:: Research (A)] ^tc-abc123');
      const bracket = parse('- [ ] A #TaskCard [project:: Old] ^tc-abc123');
      bracket.project = { id: '', name: 'R [x]', color: '#000' };
      expect(write(bracket)).toBe('- [ ] A #TaskCard (project:: R [x]) ^tc-abc123');
    });

    it('never fuses neighbors when removing a span', () => {
      const task = parse('- [ ] before[due:: 2026-01-01]after #TaskCard ^tc-abc123');
      task.due = null;
      expect(write(task)).toBe('- [ ] before after #TaskCard ^tc-abc123');
    });

    it('keeps unusable known fields on the canonical path until they are set', () => {
      const line = '- [ ] A #TaskCard [scheduled:: someday-maybe] 📅 2026-11-20 ^tc-mixed1';
      const task = parse(line);
      task.priority = 2;
      expect(write(task)).toBe('- [ ] A #TaskCard [priority:: high] [due:: 2026-11-20] [scheduled:: someday-maybe] ^tc-mixed1');
      const set = parse(line);
      set.schedule = dated('2026-12-01');
      expect(write(set)).toBe('- [ ] A #TaskCard [due:: 2026-11-20] [scheduled:: 2026-12-01] ^tc-mixed1');
    });

    it('bases the next patch on the saved line, not the in-memory task', () => {
      build(false);
      const first = parse('- [ ] A #TaskCard ^tc-source');
      first.completed = true;
      first.completionDate = '2026-11-17';
      const saved = write(first);
      expect(saved).toBe('- [x] A #TaskCard ^tc-source');
      build(true);
      const next = parse(saved);
      next.completionDate = '2026-11-17';
      next.priority = 2;
      expect(write(next)).toBe('- [x] A #TaskCard [priority:: high] [completion:: 2026-11-17] ^tc-source');
    });

    it('gives a legacy hidden-span line no patch baseline', () => {
      const legacy = '- [x] A #TaskCard <span style="display:none">{"id":"old","recurrence":"every week"}</span>';
      expect(parser.parseAnyTaskMarkdown(legacy).metadata.sourceLineState).toBeUndefined();
    });
  });

  describe('recurrence', () => {
    it('keeps an unknown field in the completed and next instance', async () => {
      const app = new App();
      const vault: any = app.vault;
      const plugin: any = { app };
      plugin.fileOperator = new FileOperator(plugin, app);
      plugin.taskFormatter = formatter;
      plugin.taskParser = parser;
      const line =
        '- [ ] Water #TaskCard [lane:: batch] [scheduled:: 2026-11-17] [repeat:: every week] [noted:: x] ^tc-source';
      vault.__setFile('r.md', line);
      const task = parse(line);
      await expect(completeRecurringTaskInFile(plugin, task, 'r.md', 0)).resolves.toBe(true);
      const [done, next] = vault.__getContent('r.md').split('\n');
      expect(done).toBe('- [x] Water #TaskCard [lane:: batch] [scheduled:: 2026-11-17] [noted:: x] ^tc-source');
      expect(next).toMatch(
        /^- \[ \] Water #TaskCard \[lane:: batch\] \[scheduled:: 2026-11-24\] \[repeat:: every week\] \[noted:: x\] \^tc-(?!source)\w+$/
      );
    });
  });

  describe('monitor', () => {
    it('leaves every fixture line byte-identical when a note is opened (issue #57)', async () => {
      const app = new App();
      const vault: any = app.vault;
      const store = settings();
      const plugin: any = { app };
      plugin.fileOperator = new FileOperator(plugin, app);
      plugin.taskParser = new TaskParser(store as any, new ProjectModule());
      plugin.taskFormatter = new TaskFormatter(store as any);
      plugin.taskValidator = new TaskValidator(store as any);
      plugin.externalAPIManager = { createTask: jest.fn(async () => undefined), updateTask: jest.fn(), deleteTask: jest.fn() };
      plugin.storeSyncMappings = jest.fn(async () => undefined);
      const monitor = new TaskMonitor(plugin, app, store as any);
      const file = vault.__setFile('m.md', FIXTURES.join('\n'));
      await monitor.monitorFileToFormatTasks(file);
      expect(vault.__getContent('m.md')).toBe(FIXTURES.join('\n'));
      expect(plugin.externalAPIManager.createTask).not.toHaveBeenCalled();
      expect(plugin.storeSyncMappings).not.toHaveBeenCalled();
    });
  });

  // Review finding (night of 26.12.02): a field nested inside another
  // field's value gave overlapping spans, and removing both cut into prose.
  // Review round 4 (night of 26.12.02): the re-parse check must not refuse
  // ordinary edits, and values with brackets need a safe delimiter.
  describe('edits the re-parse check must accept', () => {
    it('a duration written in minutes that reads back as hours and minutes', () => {
      const task = parse('- [ ] A #TaskCard [duration:: 45m] ^tc-abc123');
      task.duration = { hours: 0, minutes: 90 };
      const out = formatter.taskToLine(task, { mintId: false });
      const back = parse(out).duration;
      expect(back.hours * 60 + back.minutes).toBe(90);
    });

    it('an unrelated edit on a line with a relative date after midnight', () => {
      jest.setSystemTime(new Date('2026-12-02T23:00:00'));
      const task = parse('- [ ] A #TaskCard [due:: tomorrow] ^tc-abc123');
      jest.setSystemTime(new Date('2026-12-03T09:00:00'));
      try {
        task.priority = 1;
        const out = formatter.taskToLine(task, { mintId: false });
        expect(out).toBe('- [ ] A #TaskCard [due:: tomorrow] [priority:: highest] ^tc-abc123');
      } finally {
        jest.setSystemTime(new Date('2026-11-17T10:00:00'));
      }
    });

    it.each([
      ['a line without a project', '- [ ] A #TaskCard ^tc-abc123'],
      ['a line with a project', '- [ ] A #TaskCard [project:: Old] ^tc-abc123']
    ])('a project name with brackets on %s', (_name, line) => {
      const task = parse(line);
      task.project = { id: '', name: 'R[x]', color: '#000' };
      const out = formatter.taskToLine(task, { mintId: false });
      expect(out).toContain('(project:: R[x])');
      const back = parse(out);
      expect(back.project?.name).toBe('R[x]');
      expect(back.content).toBe('A');
    });

    it.each(['R[[X]](x', 'R(x]', 'R[x]', 'Plain'])('a new task with project %s reads back exactly', (name) => {
      const task = new ObsidianTask({ content: 'Review', project: { id: '', name, color: '#000' } });
      const out = formatter.taskToLine(task, { mintId: false });
      const back = parse(out);
      expect(back.project?.name).toBe(name);
      expect(back.content).toBe('Review');
    });

    it('a foreign parent of a cleared field does not bring it back on an emoji line', () => {
      const task = parse('- [ ] A #TaskCard (note:: [due:: 2026-12-31]) [duration::] \u{1F53A}');
      expect(task.due?.date).toBe('2026-12-31');
      task.due = null;
      expect(parse(formatter.taskToLine(task, { mintId: false })).due).toBeFalsy();
    });

    it.each([
      '- [ ] A (project:: [project:: [[long wiki title]]]) keep this text #TaskCard',
      '- [ ] A (repeat:: [repeat:: every day \\!\\!\\!\\!\\!]) keep this text #TaskCard',
      '- [ ] A (note:: see `code` and [owner:: [[Some Page|alias]]]) keep this text #TaskCard'
    ])('field spans end at their real delimiters in %s', (line) => {
      const spans = findInlineFieldSpans(line);
      expect(spans.length).toBeGreaterThan(1);
      for (const span of spans) {
        expect(line[span.from]).toBe(span.raw[0]);
        expect(line[span.to - 1]).toBe(span.raw.startsWith('(') ? ')' : ']');
        expect(line.slice(span.to)).toContain('keep this text');
      }
    });

    it('a new task with a bracketed project name from the canonical writer', () => {
      const task = new ObsidianTask({ content: 'A', project: { id: '', name: 'R[x]', color: '#000' } });
      const out = formatter.taskToLine(task, { mintId: false });
      expect(out).toContain('(project:: R[x])');
      expect(parse(out).project?.name).toBe('R[x]');
    });
  });

  describe('fields nested in another field', () => {
    const NESTED = '- [ ] A (due:: [due:: 2026-12-31]) keep this text #TaskCard ^tc-abc123';

    it('clearing the field keeps the surrounding text and the indicator tag', () => {
      const task = parse(NESTED);
      expect(task.due?.date).toBe('2026-12-31');
      task.due = null;
      const out = formatter.taskToLine(task, { mintId: false });
      expect(out).toContain('A ');
      expect(out).toContain('keep this text #TaskCard');
      expect(out.endsWith(' ^tc-abc123')).toBe(true);
      const reparsed = parse(out);
      expect(reparsed.due).toBeFalsy();
      expect(reparsed.content).toContain('keep this text');
    });

    it('setting the field writes the new value without losing text', () => {
      const task = parse(NESTED);
      task.due = { isRecurring: false, date: '2027-01-02', string: '2027-01-02' };
      const out = formatter.taskToLine(task, { mintId: false });
      expect(out).toContain('keep this text #TaskCard');
      expect(parse(out).due?.date).toBe('2027-01-02');
    });

    it('a text edit keeps a nested field once, not duplicated', () => {
      const task = parse(NESTED);
      task.content = 'B';
      const out = formatter.taskToLine(task, { mintId: false });
      expect(out.match(/2026-12-31/g)).toHaveLength(1);
      expect(parse(out).due?.date).toBe('2026-12-31');
    });

    it('keeps an unknown field nested in a known one when that field is set', () => {
      const line = '- [ ] A (due:: [owner:: terry]) tail #TaskCard';
      const task = parse(line);
      task.due = { isRecurring: false, date: '2027-01-02', string: '2027-01-02' };
      const out = formatter.taskToLine(task, { mintId: false });
      expect(out).toContain('[owner:: terry]');
      expect(out).toContain('tail #TaskCard');
    });

    // Each of these defeated the span edits in review. The write must either
    // be exactly right or be refused; it may never save a damaged line.
    it.each([
      ['partial overlap through a wikilink', '- [ ] A (project:: [project:: [[long wiki title]]]) keep this text #TaskCard ^tc-abc123', (t: ObsidianTask) => { t.project = null; }],
      ['clearing a field that contains another field', '- [ ] A (project:: Personal [owner:: terry]) tail #TaskCard', (t: ObsidianTask) => { t.project = null; }],
      ['clearing reveals an outer value', '- [ ] A (due:: 2026-12-30 [due:: 2026-12-31]) tail #TaskCard', (t: ObsidianTask) => { t.due = null; }],
      ['a value with brackets next to a compound field', '- [ ] A (project:: Personal [owner:: terry]) tail #TaskCard', (t: ObsidianTask) => { t.project = { id: '', name: 'R [x]', color: '#000' }; }],
      ['a nested field changing delimiter', '- [ ] A (project:: Old [project:: Inner]) tail #TaskCard', (t: ObsidianTask) => { t.project = { id: '', name: 'R [x]', color: '#000' }; }],
      ['a nested removal between words', '- [ ] A (project:: before[due:: 2026-12-31]after) tail #TaskCard', (t: ObsidianTask) => { t.due = null; }],
      ['escapes inside a nested field', '- [ ] A (due:: [due:: 2026-12-31 \\!\\!\\!]) keep this text #TaskCard ^tc-abc123', (t: ObsidianTask) => { t.priority = 1; }]
    ])('%s: exact or refused', (_name, line, change) => {
      const task = parse(line);
      change(task);
      const intended = parse(line);
      change(intended);
      let out: string;
      try {
        out = formatter.taskToLine(task, { mintId: false });
      } catch (error) {
        expect(error).toBeInstanceOf(UnsafeTaskLineEdit);
        return;
      }
      const reparsed = parse(out);
      expect(reparsed.metadata.sourceLineState?.fields).toEqual(canonicalFieldValues(intended));
      expect(out).toContain('#TaskCard');
      expect(reparsed.content.replace(/\s+/g, ' ')).toBe(task.content.replace(/\s+/g, ' '));
    });

    it('never saves a damaged line across seeded nested-field edits', () => {
      const rand = prng(1202);
      const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)];
      const inner = () => pick(['[due:: 2026-12-31]', '[scheduled:: 2026-12-01]', '[priority:: high]', '[owner:: terry]', '(due:: 2026-11-30)', '[[wiki page]]']);
      let refused = 0;
      let written = 0;
      for (let i = 0; i < 400; i++) {
        const outerOpen = pick(['(', '[']);
        const nested = `${outerOpen}${pick(['due', 'scheduled', 'priority', 'project', 'note'])}:: ${pick(['', 'x ', '2026-12-30 '])}${inner()}${outerOpen === '(' ? ')' : ']'}`;
        const parts = ['alpha', nested, 'beta', rand() < 0.5 ? inner() : 'gamma', '#TaskCard', 'delta'];
        const line = `- [ ] ${parts.join(' ')}${rand() < 0.5 ? ' ^tc-abc123' : ''}`;
        const task = parse(line);
        const edit = pick(['clear-due', 'set-due', 'clear-priority', 'set-priority', 'content', 'clear-scheduled', 'clear-project']);
        if (edit === 'clear-due') task.due = null;
        if (edit === 'set-due') task.due = { isRecurring: false, date: '2027-01-02', string: '2027-01-02' };
        if (edit === 'clear-priority') task.priority = 4;
        if (edit === 'set-priority') task.priority = 1;
        if (edit === 'clear-scheduled') task.schedule = null;
        if (edit === 'clear-project') task.project = null;
        if (edit === 'content') task.content = `${task.content} edited`;
        let out: string;
        try {
          out = formatter.taskToLine(task, { mintId: false });
        } catch (error) {
          expect(error).toBeInstanceOf(UnsafeTaskLineEdit);
          refused++;
          continue;
        }
        written++;
        for (const word of ['beta', 'delta', '#TaskCard']) {
          expect({ line, edit, out, word, kept: out.includes(word) }).toEqual({ line, edit, out, word, kept: true });
        }
      }
      // most nested edits still go through; the rest are refused, never damaged
      expect(written).toBeGreaterThan(refused);
    });
  });

  describe('fuzz', () => {
    const WORDS = ['alpha', 'beta', 'gamma', 'write', 'report', 'call', 'buy'];
    const TAGS = ['#home', '#work/deep', '#project/x', '#project/jiashu'];
    const KNOWN = [
      ['priority', ['high', 'urgent', '', 'medium', '2']],
      ['due', ['2026-11-20', 'tomorrow', '26.08.10', '', 'garbage']],
      ['scheduled', ['2026-11-18T09:30', '26.08.10', '', 'next friday', 'nope']],
      ['schedule', ['2026-12-01', '']],
      ['duration', ['1h', '30m', 'abc', '']],
      ['repeat', ['every week', 'bogus', '']],
      ['recurrence', ['every day']],
      ['project', ['Liuyao', 'X', '']],
      ['completion', ['2026-11-10', '']]
    ] as const;
    const UNKNOWN = ['lane', 'noted', 'check', 'id', 'done', 'x-y'];

    const generate = (rand: () => number): string => {
      const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)];
      const parts: string[] = [];
      const usedKnown = new Set<string>();
      const count = 2 + Math.floor(rand() * 7);
      for (let i = 0; i < count; i++) {
        const kind = rand();
        if (kind < 0.25) parts.push(pick(WORDS));
        else if (kind < 0.33) parts.push(`[[${pick(WORDS)} ${pick(WORDS)}]]`);
        else if (kind < 0.45) parts.push(pick(TAGS));
        else if (kind < 0.75) {
          const [key, values] = pick(KNOWN);
          if (usedKnown.has(key)) continue;
          usedKnown.add(key);
          const value = pick(values as readonly string[]);
          parts.push(rand() < 0.2 ? `(${key}:: ${value})` : `[${key}:: ${value}]`);
        } else {
          const value = pick(['a', '2026-08-20', 'b c', '']);
          parts.push(rand() < 0.2 ? `(${pick(UNKNOWN)}:: ${value})` : `[${pick(UNKNOWN)}:: ${value}]`);
        }
      }
      // keep at least one leading word so the content is never empty
      parts.unshift(pick(WORDS));
      parts.splice(1 + Math.floor(rand() * parts.length), 0, '#TaskCard');
      const id = rand() < 0.4 ? ` ^${pick(['fu-a1', 'tc-abc123', 'n9'])}` : '';
      return `- [${rand() < 0.3 ? 'x' : ' '}] ${parts.join(' ')}${id}`;
    };

    it('round trips and preserves untouched field spans across edits', () => {
      const rand = prng(20261117);
      let checked = 0;
      for (let i = 0; i < 600; i++) {
        const line = generate(rand);
        const task = parse(line);
        expect(formatter.taskToLine(task, { mintId: false })).toBe(line);

        const edit = ['priority', 'due', 'content', 'project'][Math.floor(rand() * 4)];
        const edited = parse(line);
        if (edit === 'priority') edited.priority = 1;
        if (edit === 'due') edited.due = { isRecurring: false, date: '2027-01-02', string: '2027-01-02' };
        if (edit === 'content') edited.content = 'brand new text';
        if (edit === 'project') edited.project = { id: '', name: 'Edited', color: '#000' };
        const out = formatter.taskToLine(edited, { mintId: false });

        const before = findInlineFieldSpans(line.replace(/ \^[\w-]+$/, ''));
        const outRaw = rawFields(out.replace(/ \^[\w-]+$/, ''));
        const editedKey = edit === 'content' ? null : edit;
        let cursor = -1;
        for (const span of before) {
          if (span.canonicalKey && span.canonicalKey === editedKey) continue;
          const at = outRaw.indexOf(span.raw, cursor + 1);
          expect({ line, out, raw: span.raw, found: at > cursor }).toEqual({ line, out, raw: span.raw, found: true });
          cursor = at;
        }
        expect(out).toContain('#TaskCard');
        checked++;
      }
      expect(checked).toBeGreaterThanOrEqual(500);
    });
  });
});
