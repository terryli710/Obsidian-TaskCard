import { writable } from 'svelte/store';
import { App, MarkdownView, Notice, TFile } from 'obsidian';
import { TaskMonitor } from '../src/taskModule/taskMonitor';
import { TaskParser } from '../src/taskModule/taskParser';
import { TaskFormatter } from '../src/taskModule/taskFormatter';
import { TaskValidator } from '../src/taskModule/taskValidator';
import { ObsidianTask } from '../src/taskModule/task';
import { ProjectModule } from '../src/taskModule/project';
import { FileOperator } from '../src/renderer/fileOperator';
import { logger } from '../src/utils/log';
import { countTaskDescriptionLines } from '../src/utils/taskLine';

/**
 * TaskMonitor tests: the line-transforming helpers plus the file-level
 * monitors, driven through the mock Vault with real parser / formatter /
 * validator instances and a minimal plugin stub.
 *
 * layoutChangeHandler is driven through a stubbed workspace (active file plus
 * a MarkdownView whose getMode() is stubbed).
 */

const FILE_PATH = 'notes/monitor.md';
const DEFAULT_PROJECT = { id: 'proj-default', name: 'Default Project' };

const makeSettingsStore = () =>
  writable({
    parsingSettings: {
      indicatorTag: 'TaskCard',
      markdownStartingNotation: '%%*',
      markdownEndingNotation: '*%%',
      markdownSuffix: ' .'
    },
    displaySettings: {
      defaultMode: 'single-line',
      upcomingMinutes: 15,
      queryDisplayMode: 'line',
      styleMetadataInLivePreview: true
    },
    userMetadata: { defaultProject: DEFAULT_PROJECT }
  });

// legacy v1 hidden-span task line (converted by the reading-view pass)
const legacyLine = (content: string, id = 'legacy-1', project = 'Old Project') =>
  `- [ ] ${content} #TaskCard<span style="display:none">{"id":"${id}","priority":2,"order":0,"project":{"id":"proj-1","name":"${project}"},"sectionID":"","schedule":null,"due":null,"duration":null,"recurrence":null,"metadata":{"syncMappings":{"googleSyncSetting":{"id":"evt-9"}}}}</span> .`;

// let fire-and-forget promise chains (vault reads/writes) settle
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('TaskMonitor', () => {
  let app: App;
  let vault: any;
  let plugin: any;
  let monitor: TaskMonitor;
  let formatter: TaskFormatter;
  let loggerSpies: jest.SpyInstance[];

  const formattedLine = (props: Partial<ObsidianTask>): string =>
    formatter.taskToMarkdown(new ObsidianTask(props)).split('\n')[0];

  beforeEach(() => {
    loggerSpies = (['info', 'warn', 'error', 'debug'] as const).map((level) =>
      jest.spyOn(logger, level).mockImplementation(() => logger)
    );
    (Notice as any).__notices = [];

    const settingsStore = makeSettingsStore();
    app = new App();
    vault = app.vault;
    plugin = { app };
    plugin.fileOperator = new FileOperator(plugin, app);
    plugin.taskParser = new TaskParser(settingsStore as any, new ProjectModule());
    plugin.taskFormatter = new TaskFormatter(settingsStore as any);
    plugin.taskValidator = new TaskValidator(settingsStore as any);
    plugin.externalAPIManager = {
      createTask: jest.fn(async () => undefined),
      updateTask: jest.fn(),
      deleteTask: jest.fn()
    };
    plugin.storeSyncMappings = jest.fn(async () => undefined);
    formatter = plugin.taskFormatter;
    monitor = new TaskMonitor(plugin, app, settingsStore as any);
  });

  afterEach(() => {
    loggerSpies.forEach((spy) => spy.mockRestore());
  });

  describe('countTaskDescriptionLines (shared description rule)', () => {
    const task = '- [ ] task #TaskCard';

    it('counts deeper-indented bullet lines as description', () => {
      expect(
        countTaskDescriptionLines([task, '    - detail one', '    - detail two', 'unrelated line'])
      ).toBe(2);
    });

    it('counts deeper-indented plain continuation lines (single rule)', () => {
      // previously 0 under the monitor-only rule that required list syntax
      expect(countTaskDescriptionLines([task, '    plain indented text'])).toBe(1);
    });

    it('keeps a blank line that is followed by more description', () => {
      // previously 1: the monitor stopped at the blank line
      expect(countTaskDescriptionLines([task, '    - detail one', '', '    - after gap'])).toBe(3);
    });

    it('does not count a same-indentation bullet', () => {
      expect(countTaskDescriptionLines([task, '- sibling'])).toBe(0);
    });
  });

  describe('detectTasksFromLines', () => {
    it('detects a legacy task with its description span', () => {
      const legacy = legacyLine('water plants');
      const lines = [
        '# Heading',
        legacy,
        '    - use the green can',
        '    - back porch too',
        'trailing text'
      ];
      const details = monitor.detectTasksFromLines(lines);
      expect(details).toHaveLength(1);
      expect(details[0]).toEqual({
        taskMarkdown: `${legacy}\n    - use the green can\n    - back porch too`,
        startLine: 1,
        endLine: 4
      });
    });

    it('spans a loose list with a blank line between subtasks for a legacy line (issue #6)', () => {
      const lines = [
        legacyLine('Loose parent'),
        '    - [ ] Loose child one',
        '',
        '    - [ ] Loose child two'
      ];
      const details = monitor.detectTasksFromLines(lines);
      expect(details).toHaveLength(1);
      expect(details[0]).toMatchObject({ startLine: 0, endLine: 4, taskMarkdown: lines.join('\n') });
    });

    it('does not detect id-less v2, plain, or Tasks-emoji TaskCard lines', () => {
      const lines = [
        '- [ ] water plants #TaskCard',
        '- [ ] with fields #TaskCard [id:: fu-ly006] [scheduled::] [due:: 26.08.10]',
        '- [ ] Pay rent #TaskCard \u23eb \ud83d\udcc5 2026-08-01'
      ];
      expect(monitor.detectTasksFromLines(lines)).toHaveLength(0);
    });

    it('ignores registered v2 tasks and plain lines', () => {
      const lines = [
        formattedLine({ id: 'tc-done01', content: 'Already formatted' }),
        'plain text',
        '- [ ] no indicator tag here'
      ];
      expect(monitor.detectTasksFromLines(lines)).toHaveLength(0);
    });

    it('detects legacy v1 lines even when they carry a block id', () => {
      const legacy =
        '- [ ] old #TaskCard<span style="display:none">{"id":"x"}</span> . ^tc-abc123';
      expect(monitor.detectTasksFromLines([legacy])).toHaveLength(1);
    });

    it('detects multiple tasks with independent spans', () => {
      const lines = [
        legacyLine('first'),
        legacyLine('second', 'legacy-2'),
        '    - second desc',
        'text'
      ];
      const details = monitor.detectTasksFromLines(lines);
      expect(details).toHaveLength(2);
      expect(details[0]).toMatchObject({ startLine: 0, endLine: 1 });
      expect(details[1]).toMatchObject({ startLine: 1, endLine: 3 });
    });
  });

  describe('Markdown source context', () => {
    const literalLines = [
      '---', 'example: |', `  ${legacyLine('YAML', 'y1')}`, '---',
      '```markdown', legacyLine('backticks', 'b1'), '```',
      '~~~markdown', legacyLine('tildes', 't1'), '~~~',
      '%%', legacyLine('comment', 'c1'), '%%'
    ];

    it('never registers task-shaped YAML, fenced examples, or multiline comments, but converts a real legacy task', async () => {
      const real = legacyLine('real', 'r1');
      const source = [...literalLines, real].join('\n');
      const file = vault.__setFile(FILE_PATH, source);
      expect(monitor.detectTasksFromLines(literalLines)).toEqual([]);
      expect(monitor.detectTasksFromLines([...literalLines, real])).toHaveLength(1);
      await monitor.monitorFileToFormatTasks(file);
      const lines = vault.__getContent(FILE_PATH).split('\n');
      expect(lines.slice(0, literalLines.length)).toEqual(literalLines);
      expect(lines[literalLines.length]).toMatch(/^- \[ \] real #TaskCard .*\^tc-[a-z0-9]{6}$/);
      expect(lines[literalLines.length]).not.toContain('<span');
    });

    it('renames only source tasks outside literal contexts, preserving descendant suffixes', () => {
      const source = [...literalLines, '- [ ] real #TaskCard/work'];
      expect(monitor.changeIndicatorTagsForLines(source, 'task', 'TaskCard')).toEqual([
        ...literalLines, '- [ ] real #task/work'
      ]);
    });

    it('ignores indicator tags in an open multiline comment on a real task line', () => {
      expect(monitor.detectTasksFromLines([
        '- [ ] plain %% #TaskCard', 'still hidden', '%%'
      ])).toEqual([]);
      expect(monitor.detectTasksFromLines([
        `${legacyLine('plain')} %% #literal`, 'still hidden', '%%'
      ])).toEqual([]);
    });

    it('renames only visible tag occurrences when a comment crosses source lines', () => {
      const lines = ['- [ ] real #TaskCard/work %% literal #TaskCard', 'hidden #TaskCard', '%%'];
      expect(monitor.changeIndicatorTagsForLines(lines, 'task', 'TaskCard')).toEqual([
        '- [ ] real #task/work %% literal #TaskCard', 'hidden #TaskCard', '%%'
      ]);
    });

    it('keeps a real legacy task with a multiline comment unchanged during line normalization', async () => {
      const source = `${legacyLine('real')} %% multiline note\nhidden #literal\n%%`;
      const file = vault.__setFile(FILE_PATH, source);
      await monitor.monitorFileToFormatTasks(file);
      expect(vault.__getContent(FILE_PATH)).toBe(source);
      // control: the same task without the open comment does convert
      const control = vault.__setFile('notes/control.md', legacyLine('real'));
      await monitor.monitorFileToFormatTasks(control);
      expect(vault.__getContent('notes/control.md')).toMatch(/\^tc-[a-z0-9]{6}$/);
    });
  });

  describe('parseTaskWithLines', () => {
    it('parses a valid unformatted task and applies the default project', () => {
      const task = monitor.parseTaskWithLines([
        '- [ ] water plants #gardening #TaskCard'
      ]);
      expect(task).not.toBeNull();
      expect(task.content).toBe('water plants');
      expect(task.labels).toEqual(['#gardening']);
      // task had no project, so the settings-store default is injected
      expect(task.project).toEqual(DEFAULT_PROJECT);
    });

    it('returns null and raises a Notice for an invalid line', () => {
      const task = monitor.parseTaskWithLines(['not a task at all']);
      expect(task).toBeNull();
      expect((Notice as any).__notices.length).toBeGreaterThan(0);
      expect(String((Notice as any).__notices[0])).toContain(
        'Failed to parse task'
      );
    });
  });

  describe('formatTaskWithLines', () => {
    it('formats a valid task into v2 markdown lines', () => {
      const lines = monitor.formatTaskWithLines([
        '- [ ] water plants #TaskCard',
        '    - use the green can'
      ]);
      expect(lines[0]).toContain('- [ ] water plants #TaskCard');
      expect(lines[0]).not.toContain('<span');
      expect(lines[0]).toMatch(/ \^tc-[a-z0-9]{6}$/);
      expect(lines[1]).toBe('    - use the green can');
    });

    it("returns [''] for an unparseable task", () => {
      expect(monitor.formatTaskWithLines(['garbage'])).toEqual(['']);
    });
  });

  describe('changeIndicatorTagForLine', () => {
    it('replaces the indicator tag on a formatted task line', () => {
      const line = formattedLine({ id: 'tag-task', content: 'Retag me' });
      const updated = monitor.changeIndicatorTagForLine(
        line,
        'NewTag',
        'TaskCard'
      );
      expect(updated).toContain('#NewTag');
      expect(updated).not.toContain('#TaskCard');
    });

    it('renames the tag on plain (v2) task lines too', () => {
      const line = '- [ ] unformatted #TaskCard';
      expect(monitor.changeIndicatorTagForLine(line, 'NewTag', 'TaskCard')).toBe(
        '- [ ] unformatted #NewTag'
      );
    });

    it('replaces only the tag token, leaving content that mentions the tag text intact', () => {
      // content "Discuss TaskCard redesign" tagged #TaskCard, renaming
      // TaskCard -> NewTag: the #TaskCard token becomes #NewTag while the
      // plain word "TaskCard" in the content is untouched.
      const line = formattedLine({
        id: 'tricky-task',
        content: 'Discuss TaskCard redesign'
      });
      const updated = monitor.changeIndicatorTagForLine(
        line,
        'NewTag',
        'TaskCard'
      );
      expect(updated).toContain('Discuss TaskCard redesign');
      expect(updated).toContain('#NewTag');
      expect(updated).not.toContain('#TaskCard');
    });

    it('renames descendant tags while preserving suffixes and literal Markdown', () => {
      const line = '- [ ] Read `#TaskCard` #TaskCard/work #TaskCard/work/urgent #TaskCard-other ^tc-retag';
      expect(monitor.changeIndicatorTagForLine(line, 'task', 'TaskCard')).toBe(
        '- [ ] Read `#TaskCard` #task/work #task/work/urgent #TaskCard-other ^tc-retag'
      );
    });

    it('does not rename a longer tag that merely starts with the old tag', () => {
      const line = '- [ ] other #TaskCardX task #TaskCard <span style="display:none">{"id":"x"}</span>';
      const updated = monitor.changeIndicatorTagForLine(
        line,
        'NewTag',
        'TaskCard'
      );
      expect(updated).toContain('#TaskCardX');
      expect(updated).toContain('#NewTag');
    });
  });

  describe('changeProjectForLine', () => {
    const oldProject = { id: 'proj-1', name: 'Old Project' };
    const newProject = { id: 'proj-2', name: 'New Project' };

    it('swaps the project when the ids match', () => {
      const line = formattedLine({
        id: 'tc-proj01',
        content: 'Move me',
        project: oldProject
      });
      const updated = monitor.changeProjectForLine(line, newProject, oldProject);
      expect(updated).toContain('[project:: New Project]');
      expect(updated).not.toContain('Old Project');
      expect(updated).toContain('Move me');
    });

    it('renames the project on an id-less line without minting an id', () => {
      const line = '- [ ] Move me #TaskCard [project:: Old Project]';
      expect(monitor.changeProjectForLine(line, newProject, oldProject)).toBe(
        '- [ ] Move me #TaskCard [project:: New Project]'
      );
    });

    it('keeps an existing block id when renaming the project', () => {
      const line = '- [ ] Move me #TaskCard [project:: Old Project] ^tc-keep01';
      expect(monitor.changeProjectForLine(line, newProject, oldProject)).toBe(
        '- [ ] Move me #TaskCard [project:: New Project] ^tc-keep01'
      );
    });

    it('leaves tasks of other projects untouched', () => {
      const line = formattedLine({
        id: 'tc-other1',
        content: 'Stay put',
        project: { id: 'proj-3', name: 'Third Project' }
      });
      expect(monitor.changeProjectForLine(line, newProject, oldProject)).toBe(
        line
      );
    });

    it('leaves non-task lines untouched', () => {
      expect(monitor.changeProjectForLine('plain', newProject, oldProject)).toBe(
        'plain'
      );
    });
  });

  describe('YY.MM.DD dates in a formatted task line', () => {
    const line =
      '- [ ] Thing #TaskCard [scheduled:: 26.08.10] [project:: X] ^tc-abc123';

    it('parses without an error notice and round-trips byte-identical', () => {
      const notices: string[] = [];
      const task = plugin.taskParser.parseTaskMarkdown(line, (m: string) => notices.push(m));
      expect(task.schedule.date).toBe('2026-08-10');
      expect(task.schedule.string).toBe('2026-08-10');
      expect(notices).toEqual([]);
      expect(formatter.taskToLine(task)).toBe(line);
    });

    it('keeps the dotted value verbatim when another field changes', () => {
      const task = plugin.taskParser.parseTaskMarkdown(line);
      task.priority = 1;
      const out = formatter.taskToLine(task);
      expect(out).toContain('[scheduled:: 26.08.10]');
      expect(out).toContain('highest');
    });
  });

  describe('monitorFileToFormatTasks', () => {
    it('applies the rewrite at the task line despite a concurrent edit elsewhere in the file', async () => {
      const source = `---\nproject: before\n---\n${legacyLine('register')}`;
      const file = vault.__setFile(FILE_PATH, source);
      const concurrent = source.replace('before', 'after') + '\nexternal sync text';
      plugin.storeSyncMappings.mockImplementation(async () => {
        await vault.modify(file, concurrent);
      });
      await monitor.monitorFileToFormatTasks(file);
      const lines = vault.__getContent(FILE_PATH).split('\n');
      expect(lines[1]).toBe('project: after');
      expect(lines[3]).toMatch(/^- \[ \] register #TaskCard .*\^tc-[a-z0-9]{6}$/);
      expect(lines[4]).toBe('external sync text');
    });

    it('skips the rewrite after a concurrent insertion above the task, then a retry succeeds', async () => {
      const legacy = legacyLine('register');
      const file = vault.__setFile(FILE_PATH, `# H\n${legacy}`);
      const inserted = `new top line\n# H\n${legacy}`;
      plugin.storeSyncMappings.mockImplementationOnce(async () => {
        await vault.modify(file, inserted);
      });
      await monitor.monitorFileToFormatTasks(file);
      expect(vault.__getContent(FILE_PATH)).toBe(inserted);
      await monitor.monitorFileToFormatTasks(file);
      const lines = vault.__getContent(FILE_PATH).split('\n');
      expect(lines[0]).toBe('new top line');
      expect(lines[2]).toMatch(/\^tc-[a-z0-9]{6}$/);
    });

    it("never gives the first twin's rewrite to an identical second line", async () => {
      const twin = legacyLine('same');
      const file = vault.__setFile(FILE_PATH, `${twin}\n${twin}`);
      const edited = legacyLine('same edited');
      plugin.storeSyncMappings.mockImplementationOnce(async () => {
        await vault.modify(file, `${edited}\n${twin}`);
      });
      await monitor.monitorFileToFormatTasks(file);
      const lines = vault.__getContent(FILE_PATH).split('\n');
      expect(lines[0]).toBe(edited);
      const firstId: string = plugin.storeSyncMappings.mock.calls[0][0];
      const secondId: string = plugin.storeSyncMappings.mock.calls[1][0];
      expect(firstId).not.toBe(secondId);
      expect(lines[1]).toContain(`^${secondId}`);
      expect(lines[1]).not.toContain(`^${firstId}`);
    });

    it('does not rewrite a line concurrently wrapped in a code fence', async () => {
      const legacy = legacyLine('fenced');
      const file = vault.__setFile(FILE_PATH, legacy);
      const wrapped = `\`\`\`\n${legacy}\n\`\`\``;
      plugin.storeSyncMappings.mockImplementationOnce(async () => {
        await vault.modify(file, wrapped);
      });
      await monitor.monitorFileToFormatTasks(file);
      expect(vault.__getContent(FILE_PATH)).toBe(wrapped);
    });

    it('does not rewrite a line concurrently replaced by an id-less v2 line', async () => {
      const file = vault.__setFile(FILE_PATH, legacyLine('swap'));
      const v2 = '- [ ] swap #TaskCard';
      plugin.storeSyncMappings.mockImplementationOnce(async () => {
        await vault.modify(file, v2);
      });
      await monitor.monitorFileToFormatTasks(file);
      expect(vault.__getContent(FILE_PATH)).toBe(v2);
    });

    it('indicator-tag rename throws a conflict on a concurrent edit and writes nothing', async () => {
      const source = '- [ ] a #TaskCard ^tc-aaaaaa\n- [ ] b #TaskCard ^tc-bbbbbb';
      const file = vault.__setFile(FILE_PATH, source);
      const concurrent = source.replace('a #', 'a edited #');
      const original = vault.read.bind(vault);
      let first = true;
      vault.read = async (f: TFile) => {
        const content = await original(f);
        if (first) {
          first = false;
          vault.__setFile(FILE_PATH, concurrent);
        }
        return content;
      };
      await expect(monitor.changeIndicatorTagsForFile(file, 'Other', 'TaskCard')).rejects.toThrow();
      expect(vault.__getContent(FILE_PATH)).toBe(concurrent);
    });

    it('indicator-tag rename throws a conflict when a task is appended meanwhile', async () => {
      const source = '- [ ] a #TaskCard ^tc-aaaaaa';
      const file = vault.__setFile(FILE_PATH, source);
      const concurrent = `${source}\n- [ ] appended #TaskCard ^tc-cccccc`;
      const original = vault.read.bind(vault);
      let first = true;
      vault.read = async (f: TFile) => {
        const content = await original(f);
        if (first) {
          first = false;
          vault.__setFile(FILE_PATH, concurrent);
        }
        return content;
      };
      await expect(monitor.changeIndicatorTagsForFile(file, 'Other', 'TaskCard')).rejects.toThrow();
      expect(vault.__getContent(FILE_PATH)).toBe(concurrent);
    });

    it('legacy migration throws a conflict on a concurrent edit and writes nothing', async () => {
      const legacy = '- [ ] old %%*{"id":"x"}*%% #TaskCard';
      const file = vault.__setFile(FILE_PATH, legacy);
      const original = vault.read.bind(vault);
      let first = true;
      const concurrent = legacy.replace('old', 'older');
      vault.read = async (f: TFile) => {
        const content = await original(f);
        if (first) {
          first = false;
          vault.__setFile(FILE_PATH, concurrent);
        }
        return content;
      };
      await monitor.migrateLegacyTasksInVault(vault).catch(() => undefined);
      expect(vault.__getContent(FILE_PATH)).toBe(concurrent);
    });

    it('does not write when no line changes', async () => {
      const file = vault.__setFile(FILE_PATH, 'plain\ntext');
      const process = jest.spyOn(vault, 'process');
      await monitor.replaceTaskLines(file, ['plain', 'text'], ['plain', 'text']);
      expect(process).not.toHaveBeenCalled();
    });

    it('leaves an unformatted task and its description byte-identical', async () => {
      const content = [
        '# Garden notes',
        '- [ ] water plants #TaskCard',
        '    - use the green can',
        'closing line'
      ].join('\n');
      const file: TFile = vault.__setFile(FILE_PATH, content);
      const process = jest.spyOn(vault, 'process');
      const modify = jest.spyOn(vault, 'modify');

      await monitor.monitorFileToFormatTasks(file);

      expect(vault.__getContent(FILE_PATH)).toBe(content);
      expect(process).not.toHaveBeenCalled();
      expect(modify).not.toHaveBeenCalled();
      expect(plugin.externalAPIManager.createTask).not.toHaveBeenCalled();
      expect(plugin.storeSyncMappings).not.toHaveBeenCalled();
    });

    it('leaves multiple unformatted tasks byte-identical', async () => {
      const content = [
        '- [ ] first #TaskCard',
        'between',
        '- [ ] second #TaskCard',
        '    - second desc'
      ].join('\n');
      const file: TFile = vault.__setFile(FILE_PATH, content);
      const process = jest.spyOn(vault, 'process');

      await monitor.monitorFileToFormatTasks(file);

      expect(vault.__getContent(FILE_PATH)).toBe(content);
      expect(process).not.toHaveBeenCalled();
      expect(plugin.externalAPIManager.createTask).not.toHaveBeenCalled();
      expect(plugin.storeSyncMappings).not.toHaveBeenCalled();
    });

    it('leaves a file without unregistered tasks untouched', async () => {
      const content = ['# Nothing here', 'plain line'].join('\n');
      const file: TFile = vault.__setFile(FILE_PATH, content);
      await monitor.monitorFileToFormatTasks(file);
      expect(vault.__getContent(FILE_PATH)).toBe(content);
      expect(plugin.externalAPIManager.createTask).not.toHaveBeenCalled();
    });

    it('converts a legacy v1 span line to v2 without re-creating it externally', async () => {
      const legacy =
        '- [ ] Old task #TaskCard<span style="display:none">{"id":"legacy-1","priority":2,"order":0,"project":{"id":"proj-1","name":"Old Project"},"sectionID":"","schedule":null,"due":null,"duration":null,"recurrence":null,"metadata":{"syncMappings":{"googleSyncSetting":{"id":"evt-9"}}}}</span> .';
      const file: TFile = vault.__setFile(FILE_PATH, legacy);

      await monitor.monitorFileToFormatTasks(file);

      const line = vault.__getContent(FILE_PATH);
      expect(line).not.toContain('<span');
      expect(line).toContain('[priority:: high]');
      expect(line).toMatch(/ \^tc-[a-z0-9]{6}$/);
      // already-registered task: no duplicate external creation
      expect(plugin.externalAPIManager.createTask).not.toHaveBeenCalled();
      // its sync mappings move to the plugin data store under the new id
      expect(plugin.storeSyncMappings).toHaveBeenCalledWith(
        expect.stringMatching(/^tc-/),
        { googleSyncSetting: { id: 'evt-9' } }
      );
    });

    it('leaves a Tasks-emoji dialect line byte-identical', async () => {
      const emojiLine = '- [ ] Pay rent #TaskCard \u23eb \ud83d\udcc5 2026-08-01';
      const file: TFile = vault.__setFile(FILE_PATH, emojiLine);
      const process = jest.spyOn(vault, 'process');

      await monitor.monitorFileToFormatTasks(file);

      expect(vault.__getContent(FILE_PATH)).toBe(emojiLine);
      expect(process).not.toHaveBeenCalled();
      expect(plugin.externalAPIManager.createTask).not.toHaveBeenCalled();
      expect(plugin.storeSyncMappings).not.toHaveBeenCalled();
    });

    it('changes only the legacy line in a mixed note', async () => {
      const others = [
        '# Mixed',
        '- [ ] plain #TaskCard',
        '- [ ] fields #TaskCard [id:: fu-ly006] [scheduled::]',
        '    - sub'
      ];
      const content = [...others, legacyLine('old'), 'tail'].join('\n');
      const file: TFile = vault.__setFile(FILE_PATH, content);

      await monitor.monitorFileToFormatTasks(file);

      const lines = vault.__getContent(FILE_PATH).split('\n');
      expect(lines).toHaveLength(6);
      expect(lines.slice(0, 4)).toEqual(others);
      expect(lines[4]).toMatch(/^- \[ \] old #TaskCard .*\^tc-[a-z0-9]{6}$/);
      expect(lines[4]).not.toContain('<span');
      expect(lines[5]).toBe('tail');
      expect(plugin.storeSyncMappings).toHaveBeenCalledTimes(1);
    });
  });

  describe('legacy conversion in reading view', () => {
    const spanWithId = (id: string) => `${legacyLine('old')} ^${id}`;
    const notation = '- [ ] old #TaskCard %%* priority: 1 *%%';

    it('detects a %%* notation line', () => {
      expect(monitor.detectTasksFromLines([notation])).toHaveLength(1);
      expect(monitor.detectTasksFromLines([notation + ' ^tc-keep01'])).toHaveLength(1);
    });

    it.each([
      ['without a block id', notation, null],
      ['with a trailing tc- block id', notation + ' ^tc-keep01', 'tc-keep01'],
      ['with a trailing foreign block id', notation + ' ^my-block', 'my-block']
    ])('converts a %%* line %s through the layout handler', async (_name, line, kept) => {
      jest.useFakeTimers();
      try {
        const file: TFile = vault.__setFile(FILE_PATH, line);
        app.workspace.getActiveFile = () => file;
        const view = new (MarkdownView as any)();
        view.getMode = () => 'preview';
        app.workspace.activeLeaf = { view } as any;
        const pass = jest.spyOn(monitor, 'monitorFileToFormatTasks');
        monitor.layoutChangeHandler();
        jest.advanceTimersByTime(5);
        await (pass.mock.results[0].value as Promise<void>);
        const out = vault.__getContent(FILE_PATH);
        expect(out).not.toContain('%%*');
        expect(out).toContain('[priority::');
        if (kept) expect(out.endsWith(` ^${kept}`)).toBe(true);
        else expect(out).toMatch(/ \^tc-[a-z0-9]{6}$/);
        expect(plugin.externalAPIManager.createTask).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    // Review finding (night of 26.12.02): taskToLine cannot carry a
    // description, so converting these on view deleted the description.
    it.each([
      ['a %%* line with a block id', '- [ ] Legacy #TaskCard %%*description:secret line*%% ^tc-known01'],
      ['an id-less %%* line', '- [ ] Legacy #TaskCard %%*description:secret line*%%'],
      ['a hidden-span line', legacyLine('Legacy').replace('"priority":2', '"description":"secret line","priority":2')]
    ])('leaves %s whose notation carries a description byte-identical', async (_name, line) => {
      expect(plugin.taskParser.parseAnyTaskMarkdown(line).description).toBe('secret line');
      const source = `${line}\n    - existing subtask\nafter`;
      const file: TFile = vault.__setFile(FILE_PATH, source);
      const process = jest.spyOn(vault, 'process');
      await monitor.monitorFileToFormatTasks(file);
      expect(vault.__getContent(FILE_PATH)).toBe(source);
      expect(process).not.toHaveBeenCalled();
    });

    it('migration leaves a legacy line with a description unchanged and says so', async () => {
      const line = '- [ ] Legacy #TaskCard %%*description:secret line*%% ^tc-known01';
      const source = `${line}\n    2. [ ] existing child\nafter`;
      vault.__setFile(FILE_PATH, source);
      vault.__setFile('notes/other.md', legacyLine('plain'));
      expect(await monitor.migrateLegacyTasksInVault(vault)).toBe(1);
      expect(vault.__getContent(FILE_PATH)).toBe(source);
      expect(vault.__getContent('notes/other.md')).not.toContain('<span');
      expect(String((Notice as any).__notices.at(-1))).toContain('1 legacy task keeps its description in the old format');
    });

    it('still converts a hidden-span line', async () => {
      const file: TFile = vault.__setFile(FILE_PATH, legacyLine('old'));
      await monitor.monitorFileToFormatTasks(file);
      expect(vault.__getContent(FILE_PATH)).not.toContain('<span');
    });

    it('replaces a trailing block id on a span line with a fresh tc- id (known limitation)', async () => {
      // Obsidian block ids are only unique per file while sync mappings are
      // vault-global, so span conversion never adopts a native block id.
      const file: TFile = vault.__setFile(FILE_PATH, spanWithId('my-block'));
      await monitor.monitorFileToFormatTasks(file);
      const out = vault.__getContent(FILE_PATH);
      expect(out).not.toContain('<span');
      expect(out).toMatch(/ \^tc-[a-z0-9]{6}$/);
      expect(out).not.toContain('^my-block');
    });

    it('keeps both mappings under distinct new ids when two files share a block id', async () => {
      const lineFor = (uuid: string, evt: string) =>
        legacyLine('old', uuid).replace('evt-9', evt) + ' ^my-block';
      const fileA: TFile = vault.__setFile('a.md', lineFor('uuid-a', 'evt-A'));
      const fileB: TFile = vault.__setFile('b.md', lineFor('uuid-b', 'evt-B'));
      await monitor.monitorFileToFormatTasks(fileA);
      await monitor.monitorFileToFormatTasks(fileB);
      const calls = plugin.storeSyncMappings.mock.calls;
      expect(calls).toHaveLength(2);
      expect(calls[0][0]).toMatch(/^tc-[a-z0-9]{6}$/);
      expect(calls[1][0]).toMatch(/^tc-[a-z0-9]{6}$/);
      expect(calls[0][0]).not.toBe(calls[1][0]);
      expect(calls[0][1]).toEqual({ googleSyncSetting: { id: 'evt-A' } });
      expect(calls[1][1]).toEqual({ googleSyncSetting: { id: 'evt-B' } });
      expect(vault.__getContent('a.md').endsWith(` ^${calls[0][0]}`)).toBe(true);
      expect(vault.__getContent('b.md').endsWith(` ^${calls[1][0]}`)).toBe(true);
    });

    it('rejects a %%* line replaced by an id-less v2 line mid-write', async () => {
      const file = vault.__setFile(FILE_PATH, notation);
      const v2 = '- [ ] old #TaskCard';
      plugin.storeSyncMappings.mockImplementationOnce(async () => {
        await vault.modify(file, v2);
      });
      await monitor.monitorFileToFormatTasks(file);
      expect(vault.__getContent(FILE_PATH)).toBe(v2);
    });
  });

  describe('changeProjectForLine on legacy lines', () => {
    const oldProject = { id: 'proj-1', name: 'Old Project' };
    const newProject = { id: 'proj-2', name: 'New Project' };

    it('converts a legacy span line and mints an id (old behavior)', () => {
      const out = monitor.changeProjectForLine(legacyLine('old'), newProject, oldProject);
      expect(out).not.toContain('<span');
      expect(out).toContain('[project:: New Project]');
      expect(out).toMatch(/ \^tc-[a-z0-9]{6}$/);
    });

    it('keeps a legacy line with its own description unchanged instead of deleting the description', () => {
      const line = '- [ ] A #TaskCard %%*project:Old Project*%% %%*description:keep this*%%';
      expect(monitor.changeProjectForLine(line, newProject, oldProject)).toBe(line);
      const span = legacyLine('old').replace('"priority":2', '"description":"keep this","priority":2');
      expect(monitor.changeProjectForLine(span, newProject, oldProject)).toBe(span);
    });

    it('leaves a literal legacy-looking line untouched', () => {
      const line = '- [ ] Document `%%*` and ``*%%`` #TaskCard [project:: Old Project]';
      expect(monitor.changeProjectForLine(line, newProject, oldProject))
        .toBe(line.replace('Old Project', 'New Project'));
    });
  });

  describe('literal legacy-looking text is never converted', () => {
    const SPAN = '<span style="display:none">{"id":"x","priority":2}</span>';
    const LITERALS = [
      '- [ ] Document `%%*` and ``*%%`` #TaskCard',
      '- [ ] note ==%%* priority: 1 *%%== #TaskCard',
      '- [ ] inline code `%%* priority: 1 *%%` #TaskCard',
      `- [ ] span example \`${SPAN}\` #TaskCard`,
      '- [ ] fenced-looking ``a `%%* priority: 1 *%%` b`` #TaskCard',
      `- [ ] highlighted span ==${SPAN}== #TaskCard`
    ];

    it.each(LITERALS)('validator: %s is not legacy', (line) => {
      expect(plugin.taskValidator.hasLegacyNotation(line)).toBe(false);
      expect(monitor.detectTasksFromLines([line])).toEqual([]);
    });

    it('validator: real legacy notations are legacy', () => {
      const v = plugin.taskValidator;
      expect(v.hasLegacyNotation('- [ ] old #TaskCard %%* priority: 1 *%%')).toBe(true);
      expect(v.hasLegacyNotation(legacyLine('old'))).toBe(true);
      expect(v.hasLegacyNotation('- [ ] plain #TaskCard')).toBe(false);
    });

    it.each(LITERALS)('layoutChangeHandler leaves %s byte-identical', async (line) => {
      jest.useFakeTimers();
      try {
        const content = ['# H', line, '    desc', 'tail'].join('\n');
        const file: TFile = vault.__setFile(FILE_PATH, content);
        app.workspace.getActiveFile = () => file;
        const view = new (MarkdownView as any)();
        view.getMode = () => 'preview';
        app.workspace.activeLeaf = { view } as any;
        const writes = [jest.spyOn(vault, 'process'), jest.spyOn(vault, 'modify')];
        const pass = jest.spyOn(monitor, 'monitorFileToFormatTasks');
        monitor.layoutChangeHandler();
        jest.advanceTimersByTime(5);
        await (pass.mock.results[0].value as Promise<void>);
        expect(vault.__getContent(FILE_PATH)).toBe(content);
        writes.forEach((spy) => expect(spy).not.toHaveBeenCalled());
        expect(plugin.storeSyncMappings).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('the write guard skips a line the parse did not consume as legacy', async () => {
      // force detection to pass for a line the parser reads as plain text
      const line = '- [ ] plain #TaskCard';
      const file: TFile = vault.__setFile(FILE_PATH, line);
      jest.spyOn(monitor, 'detectTasksFromLines').mockReturnValue([
        { taskMarkdown: line, startLine: 0, endLine: 1 }
      ]);
      await monitor.monitorFileToFormatTasks(file);
      expect(vault.__getContent(FILE_PATH)).toBe(line);
      expect(plugin.storeSyncMappings).not.toHaveBeenCalled();
    });

    it('a real %%* line next to a literal one converts only the real one', async () => {
      const literal = LITERALS[0];
      const file: TFile = vault.__setFile(FILE_PATH,
        [literal, '- [ ] old #TaskCard %%* priority: 1 *%%'].join('\n'));
      await monitor.monitorFileToFormatTasks(file);
      const lines = vault.__getContent(FILE_PATH).split('\n');
      expect(lines[0]).toBe(literal);
      expect(lines[1]).toContain('[priority::');
      expect(lines[1]).not.toContain('%%*');
    });
  });

  describe('legacy metadata attribute', () => {
    it('a real %%*metadata:...*%% line still converts in reading view', async () => {
      const line = '- [ ] old #TaskCard %%*metadata:{"key":"value"}*%%';
      expect(plugin.taskParser.parseAnyTaskMarkdown(line).metadata.parsedLegacyNotation).toBe(true);
      const file: TFile = vault.__setFile(FILE_PATH, line);
      await monitor.monitorFileToFormatTasks(file);
      const written = vault.__getContent(FILE_PATH);
      expect(written).not.toContain('%%*');
      expect(written).toMatch(/^- \[ \] old #TaskCard.*\^tc-[a-z0-9]{6}$/);
    });
  });

  describe('opening a note never writes (issue #57)', () => {
    const NOTE_LINES = [
      '# Reading',
      '- [ ] plain #TaskCard',
      '- [ ] unknown fields #TaskCard [id:: fu-ly006] [scheduled::] [scheduled:: 26.08.10]',
      '- [ ] emoji #TaskCard \u23eb \ud83d\udcc5 2026-08-01',
      '- [ ] project #TaskCard [project:: Some Project]',
      '    description line',
      '    - [ ] subtask',
      '- [ ] sibling #TaskCard',
      'tail'
    ];

    const spyWrites = () => [
      jest.spyOn(vault, 'process'),
      jest.spyOn(vault, 'modify'),
      jest.spyOn(vault, 'create')
    ];

    const readingView = (file: TFile, mode = 'preview') => {
      app.workspace.getActiveFile = () => file;
      const view = new (MarkdownView as any)();
      view.getMode = () => mode;
      app.workspace.activeLeaf = { view } as any;
    };

    it.each([
      ['LF', '\n'],
      ['CRLF', '\r\n']
    ])('monitorFileToFormatTasks leaves a mixed %s note byte-identical', async (_name, eol) => {
      const content = NOTE_LINES.join(eol);
      const file: TFile = vault.__setFile(FILE_PATH, content);
      const writes = spyWrites();

      await monitor.monitorFileToFormatTasks(file);

      expect(vault.__getContent(FILE_PATH)).toBe(content);
      writes.forEach((spy) => expect(spy).not.toHaveBeenCalled());
      expect(plugin.externalAPIManager.createTask).not.toHaveBeenCalled();
      expect(plugin.storeSyncMappings).not.toHaveBeenCalled();
    });

    it.each([
      ['LF', '\n'],
      ['CRLF', '\r\n']
    ])('layoutChangeHandler in reading view leaves a mixed %s note byte-identical', async (_name, eol) => {
      jest.useFakeTimers();
      try {
        const content = NOTE_LINES.join(eol);
        const file: TFile = vault.__setFile(FILE_PATH, content);
        readingView(file);
        const writes = spyWrites();
        const pass = jest.spyOn(monitor, 'monitorFileToFormatTasks');

        monitor.layoutChangeHandler();
        jest.advanceTimersByTime(5);
        expect(pass).toHaveBeenCalledTimes(1); // the pass really ran
        await (pass.mock.results[0].value as Promise<void>);

        expect(vault.__getContent(FILE_PATH)).toBe(content);
        writes.forEach((spy) => expect(spy).not.toHaveBeenCalled());
        expect(plugin.externalAPIManager.createTask).not.toHaveBeenCalled();
        expect(plugin.storeSyncMappings).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('layoutChangeHandler does nothing outside reading view', () => {
      jest.useFakeTimers();
      try {
        const file: TFile = vault.__setFile(FILE_PATH, legacyLine('old'));
        readingView(file, 'source');
        const pass = jest.spyOn(monitor, 'monitorFileToFormatTasks');
        monitor.layoutChangeHandler();
        jest.advanceTimersByTime(5);
        expect(pass).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('layoutChangeHandler in reading view still converts a legacy line', async () => {
      jest.useFakeTimers();
      try {
        const file: TFile = vault.__setFile(FILE_PATH, ['- [ ] plain #TaskCard', legacyLine('old')].join('\n'));
        readingView(file);
        const pass = jest.spyOn(monitor, 'monitorFileToFormatTasks');
        monitor.layoutChangeHandler();
        jest.advanceTimersByTime(5);
        await (pass.mock.results[0].value as Promise<void>);
        const lines = vault.__getContent(FILE_PATH).split('\n');
        expect(lines[0]).toBe('- [ ] plain #TaskCard');
        expect(lines[1]).toMatch(/\^tc-[a-z0-9]{6}$/);
      } finally {
        jest.useRealTimers();
      }
    });

    it('the card write path still mints an id on an id-less line (see taskLinePatch.test.ts)', () => {
      const line = '- [ ] plain #TaskCard [priority:: high]';
      const out = formatter.taskToLine(plugin.taskParser.parseAnyTaskMarkdown(line));
      expect(out).toMatch(/^- \[ \] plain #TaskCard \[priority:: high\] \^tc-[a-z0-9]{6}$/);
    });
  });

  describe('monitorVaultToChangeIndicatorTags', () => {
    it('renames the indicator tag in every markdown file of the vault', async () => {
      const lineA = formattedLine({ id: 'a', content: 'Task A' });
      const lineB = formattedLine({ id: 'b', content: 'Task B' });
      vault.__setFile('a.md', lineA);
      vault.__setFile('b.md', ['intro', lineB].join('\n'));

      await monitor.monitorVaultToChangeIndicatorTags(
        vault,
        'NewTag',
        'TaskCard'
      );
      await flush(); // per-file updates are fire-and-forget inside the loop

      expect(vault.__getContent('a.md')).toContain('#NewTag');
      expect(vault.__getContent('a.md')).not.toContain('#TaskCard');
      const bLines = vault.__getContent('b.md').split('\n');
      expect(bLines[0]).toBe('intro');
      expect(bLines[1]).toContain('#NewTag');
    });
  });
});
