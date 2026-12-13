/** @jest-environment jsdom */
// The card project picker: Markdown-only projects are listed, and a typed
// name becomes a registered project with a palette color saved to settings.
// Plugin, cache, parser and indexed database are real; only UI adapters and
// the Dataview API are stubbed.
jest.mock('../src/renderer/index', () => ({ TaskCardRenderManager: class {}, StaticTaskListRenderManager: class {} }));
jest.mock('../src/renderer/StaticTaskListRenderer', () => ({}));
jest.mock('../src/utils/dataviewApi', () => ({ getDataviewApi: jest.fn() }));
import { App } from 'obsidian';
import { get } from 'svelte/store';
import { getDataviewApi as getAPI } from '../src/utils/dataviewApi';
import TaskCardPlugin from '../src/index';
import { SettingStore } from '../src/settings';
import { ProjectModule } from '../src/taskModule/project';
import { buildPickerOptions, isValidProjectName } from '../src/taskModule/project/pickerOptions';
import { paletteColorForName } from '../src/utils/colorPalette';

const WORK = { id: 'p1', name: 'Work', color: '#ff0000' };
const HOME = { id: 'p2', name: 'Home', color: '#00ff00' };
const names = (options: { name: string }[]) => options.map((p) => p.name);

describe('buildPickerOptions', () => {
  test('lists projects that exist only on Markdown tasks after the registered ones', () => {
    const { options, createName } = buildPickerOptions({
      current: WORK,
      registered: [WORK, HOME],
      markdownNames: ['Work', 'Friends', '', 'Book club', 'Home', null, 42]
    });
    expect(names(options)).toEqual(['Work', 'Home', 'Book club', 'Friends']);
    expect(createName).toBeNull();
    // same id-less shape and color the parser gives an inline project
    expect(options[3]).toEqual({ id: '', name: 'Friends', color: paletteColorForName('Friends') });
  });

  test('a Markdown-only current project comes first, and is not listed twice', () => {
    const friends = { id: '', name: 'Friends', color: paletteColorForName('Friends') };
    const { options } = buildPickerOptions({
      current: friends,
      registered: [WORK, HOME],
      markdownNames: ['Friends', 'Work']
    });
    expect(names(options)).toEqual(['Friends', 'Work', 'Home']);
  });

  test('a query filters case-insensitively and offers a new name for creation', () => {
    const filtered = buildPickerOptions({
      current: null,
      registered: [WORK, HOME],
      markdownNames: ['Friends'],
      query: 'o'
    });
    expect(names(filtered.options)).toEqual(['Work', 'Home']);
    expect(filtered.createName).toBe('o');

    const fresh = buildPickerOptions({ current: null, registered: [WORK], markdownNames: [], query: '  Garden  ' });
    expect(fresh.options).toEqual([]);
    expect(fresh.createName).toBe('Garden');
  });

  test('no create row for a name that exists in any case, registered or Markdown-only', () => {
    for (const query of ['work', 'WORK', 'friends']) {
      const { createName } = buildPickerOptions({
        current: null,
        registered: [WORK],
        markdownNames: ['Friends'],
        query
      });
      expect(createName).toBeNull();
    }
  });

  test('no create row for a name the task line cannot hold', () => {
    expect(isValidProjectName('Garden')).toBe(true);
    expect(isValidProjectName('R[x]')).toBe(true);
    expect(isValidProjectName('')).toBe(false);
    expect(isValidProjectName('   ')).toBe(false);
    expect(isValidProjectName('a\nb')).toBe(false);
    expect(isValidProjectName('a]b)c')).toBe(false);
    expect(buildPickerOptions({ current: null, registered: [], markdownNames: [], query: 'a]b)c' }).createName).toBeNull();
  });
});

describe('ProjectModule palette', () => {
  test('a new project gets a palette color no loaded project has', () => {
    const module = new ProjectModule();
    // the first two palette colors are already taken by saved projects
    module.updateProjects([
      { id: 'a', name: 'A', color: '#f67088' },
      { id: 'b', name: 'B', color: '#f37932' }
    ]);
    const created = module.addProjectByName('C');
    expect(created!.color).not.toBe('#f67088');
    expect(created!.color).not.toBe('#f37932');
    expect(created!.color).toMatch(/^#[0-9a-f]{6}$/);
  });

  test('deleting a project frees its palette color', () => {
    const module = new ProjectModule();
    // take all 15 palette colors, then free one
    const all = Array.from({ length: 15 }, (_, i) => module.addProjectByName('P' + i)!);
    module.deleteProjectById(all[3].id);
    expect(module.addProjectByName('Next')!.color).toBe(all[3].color);
  });
});

describe('TaskCardPlugin projects', () => {
  async function makePlugin() {
    const app = new App() as any;
    const plugin = new TaskCardPlugin(app, {} as any);
    await plugin.loadSettings();
    plugin.projectModule.updateProjects([WORK, HOME]);
    await plugin.saveProjects();
    return { app, plugin };
  }

  test('createProject registers the name with a palette color and saves it to settings', async () => {
    const { plugin } = await makePlugin();
    const created = await plugin.createProject('  Garden ');
    expect(created).toEqual({ id: expect.any(String), name: 'Garden', color: expect.stringMatching(/^#[0-9a-f]{6}$/) });
    expect(created!.id).not.toBe('');
    const saved = get(SettingStore).userMetadata.projects;
    expect(saved.map((p) => p.name)).toContain('Garden');
    expect(((await plugin.loadData()) as any).userMetadata.projects).toContainEqual(created);
    // the parser now resolves the name to the registered project
    expect(plugin.taskParser.parseProject('Garden')).toEqual(created);
  });

  test('createProject returns the existing project instead of a duplicate', async () => {
    const { plugin } = await makePlugin();
    expect(await plugin.createProject('Work')).toEqual(WORK);
    expect(get(SettingStore).userMetadata.projects.filter((p) => p.name === 'Work')).toHaveLength(1);
    expect(await plugin.createProject('   ')).toBeNull();
  });

  test('projects on Markdown tasks reach the picker through the task index', async () => {
    const { plugin } = await makePlugin();
    const text = 'Plan the picnic #TaskCard [project:: Friends]';
    const row = {
      path: 'notes/friends.md', status: ' ', text,
      position: { start: { line: 0, col: 0 }, end: { line: 0, col: text.length + 6 } }
    };
    (plugin.app as any).vault.__setFile('notes/friends.md', `- [ ] ${text}`);
    (getAPI as jest.Mock).mockReturnValue({ tryQuery: async () => ({ values: [row] }) });
    await plugin.cache.taskCache.initializeAndRefreshAllTasks();

    const markdownNames = plugin.cache.taskCache.database.getAllIndexValues('project')!;
    expect(markdownNames).toContain('Friends');
    const { options } = buildPickerOptions({
      current: WORK,
      registered: get(SettingStore).userMetadata.projects,
      markdownNames
    });
    expect(names(options)).toEqual(['Work', 'Home', 'Friends']);
  });
});

describe('ProjectModule palette bookkeeping (review fixes)', () => {
  test('a color two projects share stays taken when one of them is deleted', () => {
    const module = new ProjectModule();
    module.updateProjects([
      { id: 'a', name: 'A', color: '#f67088' },
      { id: 'b', name: 'B', color: '#f67088' }
    ]);
    module.deleteProjectById('a');
    expect(module.addProjectByName('C')!.color).not.toBe('#f67088');
  });

  test('recoloring a project frees its old color', () => {
    const module = new ProjectModule();
    const all = Array.from({ length: 15 }, (_, i) => module.addProjectByName('P' + i)!);
    const old = all[5].color!;
    module.updateProject({ id: all[5].id, color: '#123456' });
    expect(module.addProjectByName('Next')!.color).toBe(old);
  });
});

describe('TaskCardPlugin.createProject when saving fails', () => {
  test('returns null and leaves no half-created project behind', async () => {
    const app = new App() as any;
    const plugin = new TaskCardPlugin(app, {} as any);
    await plugin.loadSettings();
    plugin.projectModule.updateProjects([WORK]);
    await plugin.saveProjects();
    jest.spyOn(plugin, 'saveData').mockRejectedValueOnce(new Error('disk full'));

    expect(await plugin.createProject('Garden')).toBeNull();
    expect(plugin.projectModule.getProjectByName('Garden')).toBeUndefined();
    expect(get(SettingStore).userMetadata.projects.map((p) => p.name)).toEqual(['Work']);
  });
});
