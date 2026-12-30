/** @jest-environment jsdom */

/**
 * Component tests for src/ui/Project.svelte
 *
 * Project.svelte imports SettingStore from src/settings, which is a plain
 * svelte writable store -- set it directly.
 */
import '@testing-library/jest-dom';

import { DefaultSettings, SettingStore, TaskCardSettings } from '../../src/settings';
import { fireEvent, loadSvelte, render, srcPath } from './testUtils';

let Project: any;

const WORK = { id: 'p1', name: 'Work', color: '#ff0000' };
const HOME = { id: 'p2', name: 'Home', color: '#00ff00' };

beforeAll(async () => {
  Project = await loadSvelte(srcPath('ui/Project.svelte'));
});

beforeEach(() => {
  const settings: TaskCardSettings = {
    ...DefaultSettings,
    userMetadata: {
      projects: [WORK, HOME],
      defaultProject: { id: '', name: '' }
    }
  };
  SettingStore.set(settings);
});

function makeSyncManager(project: any) {
  const openGlobalSearch = jest.fn();
  return {
    obsidianTask: {
      project,
      hasProject() {
        return this.project !== null && this.project.name.length > 0;
      }
    },
    taskCardStatus: { projectStatus: 'done' },
    getTaskCardStatus(key: string) {
      return (this.taskCardStatus as any)[key];
    },
    updateObsidianTaskAttribute: jest.fn(),
    openGlobalSearch,
    plugin: {
      app: {
        internalPlugins: {
          getPluginById: jest.fn(() => ({
            instance: { openGlobalSearch }
          }))
        }
      }
    }
  };
}

describe('Project', () => {
  test('single-line mode renders only the colored dot', () => {
    const { container } = render(Project, {
      props: {
        taskSyncManager: makeSyncManager(WORK),
        params: { mode: 'single-line' }
      }
    });

    const dot = container.querySelector('span.project-color') as HTMLElement;
    expect(dot).not.toBeNull();
    // jsdom normalizes the hex color to rgb()
    expect(dot.style.backgroundColor).toBe('rgb(255, 0, 0)');
    // no project name in single-line mode
    expect(container.querySelector('.project-name')).toBeNull();
    expect(dot.parentElement!.classList.contains('has-project')).toBe(true);
  });

  test('single-line mode renders an empty block when the task has no project', () => {
    const { container } = render(Project, {
      props: {
        taskSyncManager: makeSyncManager(null),
        params: { mode: 'single-line' }
      }
    });

    expect(container.querySelector('span.project-color')).toBeNull();
    expect(container.querySelector('.has-project')).toBeNull();
  });

  test('multi-line mode renders the project name and dot', () => {
    const { container } = render(Project, {
      props: {
        taskSyncManager: makeSyncManager(WORK),
        params: { mode: 'multi-line' }
      }
    });

    const name = container.querySelector('.project-name') as HTMLElement;
    expect(name.textContent!.trim()).toBe('Work');
    expect(name.getAttribute('aria-label')).toBe('Project - Work');
    expect(
      container.querySelector('span.project-color.clickable-icon')
    ).not.toBeNull();
  });

  test('clicking the project name opens a readable native v2 task search', async () => {
    const syncManager = makeSyncManager(WORK);
    const { container } = render(Project, {
      props: { taskSyncManager: syncManager, params: { mode: 'multi-line' } }
    });

    await fireEvent.click(container.querySelector('.project-name')!);

    expect(syncManager.openGlobalSearch).toHaveBeenCalledWith(
      'task:"project:: Work"'
    );
  });

  test('project search escapes quotes and backslashes for an exact phrase', async () => {
    const quotedProject = {
      id: 'p3',
      name: 'Client "A" \\ Archive',
      color: '#0000ff'
    };
    const syncManager = makeSyncManager(quotedProject);
    const { container } = render(Project, {
      props: { taskSyncManager: syncManager, params: { mode: 'multi-line' } }
    });

    await fireEvent.click(container.querySelector('.project-name')!);

    expect(syncManager.openGlobalSearch).toHaveBeenCalledWith(
      'task:"project:: Client \\"A\\" \\\\ Archive"'
    );
  });

  test('clicking the dot opens the picker popup listing the other projects', async () => {
    const { container } = render(Project, {
      props: {
        taskSyncManager: makeSyncManager(WORK),
        params: { mode: 'multi-line' }
      }
    });

    await fireEvent.click(
      container.querySelector('span.project-color.clickable-icon')!
    );

    const popup = container.querySelector('.project-popup')!;
    expect(popup).not.toBeNull();
    // one list: the current project first and checked, then the others
    const names = Array.from(popup.querySelectorAll('.project-option-name')).map((a) =>
      a.textContent!.trim()
    );
    expect(names).toEqual(['Work', 'Home']);
    const current = popup.querySelector('.project-option.current')!;
    expect(current.getAttribute('aria-selected')).toBe('true');
    expect(current.querySelector("[data-mock-icon=check]")).not.toBeNull();
  });

  test('selecting a project commits it and closes the popup', async () => {
    const syncManager = makeSyncManager(WORK);
    const { container } = render(Project, {
      props: { taskSyncManager: syncManager, params: { mode: 'multi-line' } }
    });

    await fireEvent.click(
      container.querySelector('span.project-color.clickable-icon')!
    );
    const homeOption = Array.from(
      container.querySelectorAll('.project-option')
    ).find((el) => el.textContent!.includes('Home'))!;
    await fireEvent.click(homeOption);

    expect(syncManager.updateObsidianTaskAttribute).toHaveBeenCalledWith(
      'project',
      HOME
    );
    expect(container.querySelector('.project-popup')).toBeNull();
    // the displayed project is now Home
    expect(
      (container.querySelector('.project-name') as HTMLElement).textContent!.trim()
    ).toBe('Home');
  });

  test('clicking outside the popup dismisses it without selecting', async () => {
    const syncManager = makeSyncManager(WORK);
    const { container } = render(Project, {
      props: { taskSyncManager: syncManager, params: { mode: 'multi-line' } }
    });

    await fireEvent.click(
      container.querySelector('span.project-color.clickable-icon')!
    );
    expect(container.querySelector('.project-popup')).not.toBeNull();

    await fireEvent.mouseDown(document.body);

    expect(container.querySelector('.project-popup')).toBeNull();
    expect(syncManager.updateObsidianTaskAttribute).not.toHaveBeenCalled();
    // the original project is still displayed
    expect(
      (container.querySelector('.project-name') as HTMLElement).textContent!.trim()
    ).toBe('Work');
  });

  test('Escape dismisses the popup without selecting', async () => {
    const syncManager = makeSyncManager(WORK);
    const { container } = render(Project, {
      props: { taskSyncManager: syncManager, params: { mode: 'multi-line' } }
    });

    await fireEvent.click(
      container.querySelector('span.project-color.clickable-icon')!
    );
    expect(container.querySelector('.project-popup')).not.toBeNull();

    await fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(container.querySelector('.project-popup')).toBeNull();
    expect(syncManager.updateObsidianTaskAttribute).not.toHaveBeenCalled();
  });

  test('multi-line mode renders nothing without a project', () => {
    const { container } = render(Project, {
      props: {
        taskSyncManager: makeSyncManager(null),
        params: { mode: 'multi-line' }
      }
    });

    expect(container.querySelector('.project-name')).toBeNull();
    expect(container.querySelector('.project-popup')).toBeNull();
  });
});

describe('Project picker: Markdown-only projects and creating a project', () => {
  const FRIENDS = { id: '', name: 'Friends', color: '#36abae' };

  function makePickerManager(project: any, markdownNames: unknown[] = [], created: any = null) {
    const manager: any = makeSyncManager(project);
    manager.plugin.cache = {
      taskCache: { database: { getAllIndexValues: jest.fn(() => markdownNames) } }
    };
    manager.plugin.createProject = jest.fn(async () => created);
    return manager;
  }

  async function openPicker(container: HTMLElement) {
    await fireEvent.click(container.querySelector('span.project-color.clickable-icon')!);
  }

  function optionNames(container: HTMLElement) {
    return Array.from(container.querySelectorAll('.project-option .project-option-name')).map((el) =>
      el.textContent!.trim()
    );
  }

  test('lists projects that exist only on Markdown tasks, not only the current one', async () => {
    const { container } = render(Project, {
      props: { taskSyncManager: makePickerManager(WORK, ['Work', 'Friends', 'Book club']), params: { mode: 'multi-line' } }
    });
    await openPicker(container);
    expect(optionNames(container)).toEqual(['Work', 'Home', 'Book club', 'Friends']);
  });

  test('a card whose project exists only in Markdown lists it first, then every other project', async () => {
    const { container } = render(Project, {
      props: { taskSyncManager: makePickerManager(FRIENDS, ['Friends', 'Book club']), params: { mode: 'multi-line' } }
    });
    await openPicker(container);
    expect(optionNames(container)).toEqual(['Friends', 'Work', 'Home', 'Book club']);
    expect(container.querySelector('.project-option.current')!.textContent).toContain('Friends');
  });

  test('choosing a Markdown-only project writes it with the parser shape', async () => {
    const manager = makePickerManager(WORK, ['Friends']);
    const { container } = render(Project, { props: { taskSyncManager: manager, params: { mode: 'multi-line' } } });
    await openPicker(container);
    const friends = Array.from(container.querySelectorAll('.project-option')).find((el) =>
      el.textContent!.includes('Friends')
    )!;
    await fireEvent.click(friends);
    expect(manager.updateObsidianTaskAttribute).toHaveBeenCalledWith(
      'project',
      expect.objectContaining({ id: '', name: 'Friends' })
    );
  });

  test('typing filters the list; a new name offers a create row', async () => {
    const { container } = render(Project, {
      props: { taskSyncManager: makePickerManager(WORK, ['Friends']), params: { mode: 'multi-line' } }
    });
    await openPicker(container);
    const input = container.querySelector('input.project-search') as HTMLInputElement;
    expect(input).not.toBeNull();

    await fireEvent.input(input, { target: { value: 'fr' } });
    expect(optionNames(container)).toEqual(['Friends', 'Create "fr"']);

    await fireEvent.input(input, { target: { value: 'home' } });
    expect(optionNames(container)).toEqual(['Home']);
    expect(container.querySelector('.project-option-create')).toBeNull();
  });

  test('Enter on a new name creates the project and puts it on the task', async () => {
    const GARDEN = { id: 'p9', name: 'Garden', color: '#f67088' };
    const manager = makePickerManager(WORK, [], GARDEN);
    const { container } = render(Project, { props: { taskSyncManager: manager, params: { mode: 'multi-line' } } });
    await openPicker(container);
    const input = container.querySelector('input.project-search') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'Garden' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    await Promise.resolve();
    await Promise.resolve();

    expect(manager.plugin.createProject).toHaveBeenCalledWith('Garden');
    expect(manager.updateObsidianTaskAttribute).toHaveBeenCalledWith('project', GARDEN);
    expect(container.querySelector('.project-popup')).toBeNull();
    expect((container.querySelector('.project-name') as HTMLElement).textContent!.trim()).toBe('Garden');
  });

  test('arrow keys move the highlight and Enter picks it', async () => {
    const manager = makePickerManager(WORK, []);
    const { container } = render(Project, { props: { taskSyncManager: manager, params: { mode: 'multi-line' } } });
    await openPicker(container);
    const input = container.querySelector('input.project-search') as HTMLInputElement;
    expect(container.querySelector('.project-option.highlighted')!.textContent).toContain('Work');
    await fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(container.querySelector('.project-option.highlighted')!.textContent).toContain('Home');
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(manager.updateObsidianTaskAttribute).toHaveBeenCalledWith('project', HOME);
  });

  test('opens with no registered projects, so the first one can be created from a card', async () => {
    SettingStore.set({
      ...DefaultSettings,
      userMetadata: { projects: [], defaultProject: { id: '', name: '' } }
    } as TaskCardSettings);
    const manager = makePickerManager(null, []);
    manager.taskCardStatus.projectStatus = 'selecting';
    const { container } = render(Project, { props: { taskSyncManager: manager, params: { mode: 'multi-line' } } });
    expect(container.querySelector('.project-popup')).not.toBeNull();
    expect(container.querySelector('input.project-search')).not.toBeNull();
    expect(container.querySelector('.project-option-empty')!.textContent!.trim()).toBe(
      'Type a name to create a project'
    );
  });
});

describe('Project picker: review fixes', () => {
  function makeManager(project: any, created: any = null) {
    const manager: any = makeSyncManager(project);
    manager.plugin.cache = { taskCache: { database: { getAllIndexValues: jest.fn(() => []) } } };
    manager.plugin.createProject = jest.fn(async () => created);
    return manager;
  }

  test('Enter while an input method is composing does not create or choose anything', async () => {
    const manager = makeManager(WORK, { id: 'x', name: 'lvxing', color: '#f67088' });
    const { container } = render(Project, { props: { taskSyncManager: manager, params: { mode: 'multi-line' } } });
    await fireEvent.click(container.querySelector('span.project-color.clickable-icon')!);
    const input = container.querySelector('input.project-search') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'lvxing' } });
    await fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    await fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    await fireEvent.keyDown(document.body, { key: 'Escape', isComposing: true });
    expect(manager.plugin.createProject).not.toHaveBeenCalled();
    expect(manager.updateObsidianTaskAttribute).not.toHaveBeenCalled();
    expect(container.querySelector('.project-popup')).not.toBeNull();
  });

  test('a highlight from hovering does not survive closing the picker', async () => {
    const manager = makeManager(WORK);
    const { container } = render(Project, { props: { taskSyncManager: manager, params: { mode: 'multi-line' } } });
    await fireEvent.click(container.querySelector('span.project-color.clickable-icon')!);
    const home = Array.from(container.querySelectorAll('.project-option')).find((el) => el.textContent!.includes('Home'))!;
    await fireEvent.mouseEnter(home);
    await fireEvent.keyDown(document.body, { key: 'Escape' });
    await fireEvent.click(container.querySelector('span.project-color.clickable-icon')!);
    const input = container.querySelector('input.project-search') as HTMLInputElement;
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(manager.updateObsidianTaskAttribute).toHaveBeenCalledWith('project', WORK);
  });

  test('a failed create keeps the picker open and the task unchanged', async () => {
    const manager = makeManager(WORK, null);
    const { container } = render(Project, { props: { taskSyncManager: manager, params: { mode: 'multi-line' } } });
    await fireEvent.click(container.querySelector('span.project-color.clickable-icon')!);
    const input = container.querySelector('input.project-search') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'Garden' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    await Promise.resolve(); await Promise.resolve();
    expect(manager.plugin.createProject).toHaveBeenCalledTimes(1);
    expect(manager.updateObsidianTaskAttribute).not.toHaveBeenCalled();
    expect(container.querySelector('.project-popup')).not.toBeNull();
  });
});
