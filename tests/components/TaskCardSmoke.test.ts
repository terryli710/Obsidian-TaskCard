/** @jest-environment jsdom */

/**
 * Smoke tests for src/ui/TaskCard.svelte and src/ui/TaskItem.svelte.
 *
 * Both mount without the real plugin: they use a real ObsidianTask +
 * ObsidianTaskSyncManager, with the plugin reduced to the three surfaces the
 * write-back path touches (taskFormatter, fileOperator, externalAPIManager).
 * SettingStore keeps its defaults (defaultMode: 'single-line', no projects).
 */
import '@testing-library/jest-dom';
import { App, Menu, Notice } from 'obsidian';
import { FileOperator } from '../../src/renderer/fileOperator';
import { TaskFormatter } from '../../src/taskModule/taskFormatter';

import { DefaultSettings, SettingStore } from '../../src/settings';
import { ObsidianTask } from '../../src/taskModule/task';
import { ObsidianTaskSyncManager } from '../../src/taskModule/taskSyncManager';
import { fireEvent, loadSvelte, render, srcPath, waitFor } from './testUtils';

let TaskCard: any;
let TaskItem: any;

beforeAll(async () => {
  TaskCard = await loadSvelte(srcPath('ui/TaskCard.svelte'));
  TaskItem = await loadSvelte(srcPath('ui/TaskItem.svelte'));
});

function makePluginStub() {
  const plugin: any = {
    app: new App(),
    taskFormatter: new TaskFormatter(SettingStore),
    externalAPIManager: {
      updateTask: jest.fn(async () => undefined),
      deleteTask: jest.fn()
    },
    storeSyncMappings: jest.fn(async () => undefined),
    removeSyncMappings: jest.fn(async () => undefined)
  };
  plugin.fileOperator = new FileOperator(plugin, plugin.app);
  jest.spyOn(plugin.fileOperator, 'updateFile');
  return plugin;
}

function makeTaskMetadata() {
  return {
    sectionEl: document.createElement('div'),
    ctx: {
      getSectionInfo: () => ({ lineStart: 0, lineEnd: 5, text: '' })
    } as any,
    sourcePath: 'notes/test.md',
    mdSectionInfo: null,
    lineStartInSection: 1,
    lineEndsInSection: 2
  };
}

function makeSyncManager(
  taskProps: Partial<ObsidianTask>,
  plugin = makePluginStub()
) {
  const task = new ObsidianTask(taskProps);
  if (plugin.app.vault.__getContent('notes/test.md') === undefined) {
    const source = plugin.taskFormatter.taskToMarkdown(task);
    task.metadata.sourceMarkdown = source;
    plugin.app.vault.__setFile('notes/test.md', '# Header\n' + source);
  }
  const taskItemEl = document.createElement('div');
  taskItemEl.innerHTML =
    '<input class="task-list-item-checkbox" data-line="2" type="checkbox">';
  const syncManager = new ObsidianTaskSyncManager(plugin, {
    obsidianTask: task,
    taskItemEl,
    taskMetadata: { ...makeTaskMetadata(), lineEndsInSection: 1 + (task.metadata.sourceMarkdown?.split('\n').length ?? 1) } as any
  });
  return { task, plugin, syncManager };
}

describe('right-click on an open card', () => {
  const props = {
    content: 'Plan', description: 'Two beds', labels: ['#garden'],
    due: { isRecurring: false, date: '2026-12-20', string: '2026-12-20' },
    schedule: { isRecurring: false, date: '2026-12-18', string: '2026-12-18' },
    duration: { hours: 1, minutes: 0 }, recurrence: 'every week', project: { id: 'p', name: 'Home' }
  } as any;
  const openCard = () => {
    const { syncManager } = makeSyncManager(props);
    const update = jest.spyOn(syncManager, 'updateObsidianTaskAttribute').mockResolvedValue(undefined as any);
    const { container } = render(TaskCard, {
      taskSyncManager: syncManager, plugin: syncManager.plugin, params: { mode: 'multi-line' }
    });
    return { container, update };
  };
  let shown: jest.SpyInstance;
  beforeEach(() => { shown = jest.spyOn(Menu.prototype, 'showAtPosition'); shown.mockClear(); });
  const rightClick = async (target: Element) => {
    await fireEvent.mouseDown(target, { button: 2 });
    const native = await fireEvent.contextMenu(target);
    return { native, items: shown.mock.contexts.flatMap((menu: any) => menu.__items) };
  };

  test.each([
    ['.task-card-schedule-container', 'Remove scheduled date', 'schedule', null],
    ['.task-card-due-container', 'Remove due date', 'due', null],
    ['.task-card-duration-container', 'Remove duration', 'duration', null],
    ['.task-card-recurrence-container', 'Remove repeat', 'recurrence', null],
    ['.task-card-project .project-name', 'Remove project', 'project', null],
    ['.task-card-description', 'Remove description', 'description', '']
  ])('%s offers one thing: %s', async (selector, title, attribute, empty) => {
    const { container, update } = openCard();
    const { native, items } = await rightClick(container.querySelector(selector)!);
    expect(native).toBe(false);
    expect(items.map((item: any) => item.__title)).toEqual([title]);
    items[0].__onClick();
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(attribute, empty);
  });

  test('a label and the checkbox open only their own menu', async () => {
    const { container } = openCard();
    expect((await rightClick(container.querySelector('a.tag')!)).items
      .map((item: any) => item.__title)).toEqual(['Edit', 'Remove label']);
    shown.mockClear();
    expect((await rightClick(container.querySelector('.task-card-checkbox')!)).items).toHaveLength(4);
    expect(shown).toHaveBeenCalledTimes(1);
  });

  test('the rest of the card opens the card menu', async () => {
    const { container } = openCard();
    const { items } = await rightClick(container.querySelector('.task-card-content-project-line')!);
    expect(items.map((item: any) => item.__title)).toEqual(['Collapse card', 'Delete task']);
  });

  test('text selected beforehand keeps the menu of the app', async () => {
    const { container } = openCard();
    const description = container.querySelector('.task-card-description')!;
    document.getSelection()!.selectAllChildren(description);
    expect((await rightClick(description)).native).toBe(true);
    expect(shown).not.toHaveBeenCalled();
    document.getSelection()!.removeAllRanges();
  });
});

describe('TaskCard (smoke)', () => {
  test('a clipped live title opens on keyboard focus and closes when the card expands', async () => {
    const content = 'Write the complete project proposal and review all of its milestones';
    const { syncManager } = makeSyncManager({ content });
    const { container } = render(TaskItem, {
      taskSyncManager: syncManager, plugin: syncManager.plugin
    });
    const title = container.querySelector('.task-card-content')!;
    Object.defineProperties(title, { clientWidth: { value: 120 }, scrollWidth: { value: 600 } });
    const hitbox = container.querySelector('.obsidian-taskcard-hitbox')!;
    await fireEvent.focusIn(hitbox);
    expect(document.querySelector('[role="tooltip"]')).toHaveTextContent(content);
    await fireEvent.keyDown(hitbox, { key: 'Enter' });
    expect(container.querySelector('.task-card-major-block')).not.toBeNull();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
  });

  test('single-line mode renders checkbox, content and priority class', () => {
    const { syncManager } = makeSyncManager({
      content: 'Write tests',
      priority: 2,
      description: '- [ ] a\n- [x] b'
    });

    const { container } = render(TaskCard, {
      props: {
        taskSyncManager: syncManager,
        plugin: syncManager.plugin,
        params: { mode: 'single-line' }
      }
    });

    expect(container.querySelector('.task-card-single-line')).not.toBeNull();
    expect(
      container.querySelector('.task-card-content')!.textContent
    ).toContain('Write tests');
    const checkbox = container.querySelector(
      'input.task-card-checkbox'
    ) as HTMLInputElement;
    expect(checkbox.classList.contains('priority-2')).toBe(true);
    expect(checkbox.checked).toBe(false);
    // uncompleted task with 1/2 sub-tasks -> quiet progress count
    expect(container.querySelector('.single-line-progress')!.textContent).toBe(
      '1/2'
    );
  });

  test('multi-line mode renders content, description, duration and labels', async () => {
    const { syncManager } = makeSyncManager({
      content: 'Write tests',
      description: '- [ ] a\n- [x] b',
      duration: { hours: 1, minutes: 30 },
      labels: ['#alpha']
    });

    const { container } = render(TaskCard, {
      props: {
        taskSyncManager: syncManager,
        plugin: syncManager.plugin,
        params: { mode: 'multi-line' }
      }
    });

    expect(container.querySelector('.task-card-major-block')).not.toBeNull();
    expect(container.textContent).toContain('Write tests');
    await waitFor(() => expect(container.querySelectorAll('li')).toHaveLength(2));
    expect(container.querySelector('.duration-display')!.textContent).toContain(
      '1h 30m'
    );
    expect(container.querySelector('a.tag')!.textContent).toContain('#alpha');
    expect(container.querySelector('.task-card-menu-button')).not.toBeNull();
  });

  test('mode-toggle button dispatches switchMode with the target mode', async () => {
    const { syncManager } = makeSyncManager({ content: 'Write tests' });
    const { container, component } = render(TaskCard, {
      props: {
        taskSyncManager: syncManager,
        plugin: syncManager.plugin,
        params: { mode: 'multi-line' }
      }
    });

    const events: CustomEvent[] = [];
    component.$on('switchMode', (event) => events.push(event));

    await fireEvent.click(container.querySelector('button.mode-toggle-button')!);

    expect(events).toHaveLength(1);
    expect(events[0].detail).toEqual({ mode: 'single-line' });
  });

  test('expanded-card add and collapse controls stay together outside wrapping metadata', () => {
    const { syncManager } = makeSyncManager({ content: 'Launch plan', labels: ['#design', '#launch'] });
    const { container } = render(TaskCard, {
      taskSyncManager: syncManager,
      plugin: syncManager.plugin,
      params: { mode: 'multi-line' }
    });
    const actions = container.querySelector('.task-card-attribute-bottom-bar-right')!;
    expect(actions.querySelector('.task-card-add-attribute-button')).not.toBeNull();
    expect(actions.querySelector('.mode-toggle-button')).not.toBeNull();
    expect(container.querySelector('.task-card-attribute-bottom-bar-left')!.textContent).toContain('#design');
  });

  test('checkbox click writes the completion back through the plugin', async () => {
    const raw = '- [ ] Write tests #TaskCard ^tc-smoke1';
    const plugin = makePluginStub();
    plugin.fileOperator = new FileOperator(plugin, plugin.app);
    plugin.taskFormatter = new TaskFormatter(SettingStore);
    plugin.app.vault.__setFile('notes/test.md', '# Header\n' + raw + '\nTail');
    const { syncManager } = makeSyncManager({ id: 'tc-smoke1', content: 'Write tests',
      metadata: { sourceMarkdown: raw } }, plugin);
    syncManager.taskMetadata.lineEndsInSection = 2;
    const { container } = render(TaskCard, {
      props: {
        taskSyncManager: syncManager,
        plugin: syncManager.plugin,
        params: { mode: 'single-line' }
      }
    });

    await fireEvent.click(container.querySelector('input.task-card-checkbox')!);

    await waitFor(() => {
      expect(plugin.externalAPIManager.updateTask).toHaveBeenCalledTimes(1);
      expect(plugin.app.vault.__getContent('notes/test.md')).toMatch(
        /^# Header\n- \[x\] Write tests .*\^tc-smoke1\nTail$/
      );
    });
    expect(syncManager.obsidianTask.completed).toBe(true);
  });

  test.each(['changed source', 'disk failure'])('checkbox rolls back on %s without publishing sync', async failure => {
    const raw = '- [ ] Write tests #TaskCard ^tc-smoke1';
    const plugin = makePluginStub();
    plugin.fileOperator = new FileOperator(plugin, plugin.app);
    plugin.taskFormatter = new TaskFormatter(SettingStore);
    const current = failure === 'changed source' ? raw.replace('Write tests', 'User edit') : raw;
    plugin.app.vault.__setFile('notes/test.md', '# Header\n' + current);
    if (failure === 'disk failure') plugin.app.vault.process = async () => { throw new Error('disk unavailable'); };
    const { syncManager } = makeSyncManager({ id: 'tc-smoke1', content: 'Write tests', metadata: { sourceMarkdown: raw } }, plugin);
    syncManager.taskMetadata.lineEndsInSection = 2;
    const { container } = render(TaskCard, { props: { taskSyncManager: syncManager, plugin, params: { mode: 'single-line' } } });
    const noticesBefore = (Notice as any).__notices.length;
    const checkbox = container.querySelector('input.task-card-checkbox')!;
    await fireEvent.click(checkbox);
    await waitFor(() => expect((Notice as any).__notices.length).toBeGreaterThan(noticesBefore));
    await waitFor(() => expect(checkbox).not.toBeChecked());
    expect(syncManager.obsidianTask.completed).toBe(false);
    expect(plugin.app.vault.__getContent('notes/test.md')).toBe('# Header\n' + current);
    expect(plugin.externalAPIManager.updateTask).not.toHaveBeenCalled();
    expect(plugin.storeSyncMappings).not.toHaveBeenCalled();
  });

  // Reset SettingStore for tests below that need projects; keeps the "no
  // projects" default intact for every other test in this file.
  afterEach(() => {
    SettingStore.set(DefaultSettings);
  });

  test('add-attribute popover: a set priority drops out of the missing-attribute list on reopen', async () => {
    const { syncManager } = makeSyncManager({ content: 'Write tests' });
    const { container } = render(TaskCard, {
      props: {
        taskSyncManager: syncManager,
        plugin: syncManager.plugin,
        params: { mode: 'multi-line' }
      }
    });

    const findRow = (label: string) =>
      Array.from(
        container.querySelectorAll('.task-card-add-attribute-row')
      ).find((row) => row.textContent?.trim() === label);

    await fireEvent.click(
      container.querySelector('.task-card-add-attribute-button')!
    );
    expect(findRow('Priority')).toBeTruthy();

    await fireEvent.click(findRow('Priority')!);
    const highRow = Array.from(
      container.querySelectorAll('.task-card-add-attribute-submenu-row')
    ).find((row) => row.textContent?.includes('High'))!;
    await fireEvent.click(highRow);

    // updateTaskAttribute's write-back chain (external API + file write) has
    // more async hops than the model mutation itself, so wait for the
    // DOM-visible effect (the checkbox's priority class) rather than the
    // underlying task field, or the popover's `task` prop may not have
    // re-rendered yet by the time we reopen it below.
    await waitFor(() => {
      expect(
        container.querySelector('input.task-card-checkbox')?.className
      ).toContain('priority-1');
    });

    // popover closes on selection; reopen it and check the stale-list bug
    await fireEvent.click(
      container.querySelector('.task-card-add-attribute-button')!
    );
    expect(findRow('Priority')).toBeUndefined();
  });

  test('add-attribute popover: Project opens the project picker and assigning a project renders its chip', async () => {
    SettingStore.set({
      ...DefaultSettings,
      userMetadata: {
        ...DefaultSettings.userMetadata,
        projects: [{ id: 'work', name: 'Work', color: '#5b8def' }]
      }
    });

    const { syncManager } = makeSyncManager({ content: 'Write tests' });
    const { container } = render(TaskCard, {
      props: {
        taskSyncManager: syncManager,
        plugin: syncManager.plugin,
        params: { mode: 'multi-line' }
      }
    });

    await fireEvent.click(
      container.querySelector('.task-card-add-attribute-button')!
    );
    const projectRow = Array.from(
      container.querySelectorAll('.task-card-add-attribute-row')
    ).find((row) => row.textContent?.trim() === 'Project')!;
    await fireEvent.click(projectRow);

    expect(syncManager.getTaskCardStatus('projectStatus')).toBe('selecting');
    const popup = container.querySelector('.project-popup');
    expect(popup).not.toBeNull();

    const workOption = Array.from(
      popup!.querySelectorAll('.project-option')
    ).find((el) => el.textContent?.includes('Work'))!;
    await fireEvent.click(workOption);

    await waitFor(() => {
      expect(syncManager.obsidianTask.project?.name).toBe('Work');
    });
    expect(container.querySelector('.project-name')!.textContent).toContain(
      'Work'
    );
  });
});

describe('TaskItem (smoke)', () => {
  test('renders a single-line task-list item with the data-line of its checkbox', () => {
    const { syncManager } = makeSyncManager({ content: 'Write tests' });

    const { container } = render(TaskItem, {
      props: { taskSyncManager: syncManager, plugin: syncManager.plugin }
    });

    const li = container.querySelector('li.obsidian-taskcard')!;
    expect(li).not.toBeNull();
    expect(li.classList.contains('mode-single-line')).toBe(true); // default mode
    expect(li.getAttribute('data-line')).toBe('2');
    expect(li.textContent).toContain('Write tests');
  });

  test('clicking the hitbox switches to multi-line mode in memory without a file write', async () => {
    const { syncManager, plugin } = makeSyncManager({ content: 'Write tests' });

    const { container } = render(TaskItem, {
      props: { taskSyncManager: syncManager, plugin: syncManager.plugin }
    });

    await fireEvent.click(container.querySelector('.obsidian-taskcard-hitbox')!);

    const li = container.querySelector('li.obsidian-taskcard')!;
    expect(li.classList.contains('mode-multi-line')).toBe(true);
    expect(
      syncManager.obsidianTask.metadata!.taskDisplayParams
    ).toEqual({ mode: 'multi-line' });
    // v2: display state is ephemeral UI state, never written to the note
    expect(plugin.fileOperator.updateFile).not.toHaveBeenCalled();
  });

  test('honors a persisted multi-line display param on mount', () => {
    const { syncManager } = makeSyncManager({
      content: 'Write tests',
      metadata: { taskDisplayParams: { mode: 'multi-line' } }
    });

    const { container } = render(TaskItem, {
      props: { taskSyncManager: syncManager, plugin: syncManager.plugin }
    });

    expect(
      container
        .querySelector('li.obsidian-taskcard')!
        .classList.contains('mode-multi-line')
    ).toBe(true);
  });
});
