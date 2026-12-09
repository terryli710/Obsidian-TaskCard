/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { PositionedObsidianTask } from '../../src/taskModule/task';
import { SettingStore, DefaultSettings } from '../../src/settings';
import { loadSvelte, render, srcPath, tick } from './testUtils';

let Matrix: any;
beforeAll(async () => {
  Matrix = await loadSvelte(srcPath('ui/StaticTaskMatrix.svelte'));
});

const plugin = {
  app: { internalPlugins: { getPluginById: () => ({ instance: { openGlobalSearch: jest.fn() } }) }, workspace: { activeLeaf: { view: { getState: () => ({ mode: 'preview' }) } }, openLinkText: jest.fn() } },
  fileOperator: { updateLineInFile: jest.fn(), updateFile: jest.fn() }
};

function task(id: string, content: string, priority: number, due: string | null, line: number) {
  return new PositionedObsidianTask({
    id, content, priority,
    due: due ? { isRecurring: false, date: due } : null,
    docPosition: { filePath: 'matrix.md', start: { line, col: 0 }, end: { line: line + 1, col: 0 } }
  } as any);
}

function quadrantTitles(container: HTMLElement): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const name of ['do', 'plan', 'delegate', 'delete']) {
    const el = container.querySelector(`.category.${name}`)!;
    result[name] = Array.from(el.querySelectorAll('.static-task-card-content')).map((n) => n.textContent!.trim());
  }
  return result;
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 10, 18, 10, 0));
  SettingStore.set(JSON.parse(JSON.stringify(DefaultSettings)));
});

afterEach(() => {
  jest.useRealTimers();
});

test('a task due in 2 days is urgent, one due in 2 months is not (issue #25)', () => {
  const tasks = [
    task('tc-a00001', 'High soon', 2, '2026-11-20', 0),
    task('tc-a00002', 'High later', 2, '2027-01-18', 1),
    task('tc-a00003', 'Low soon', 4, '2026-11-20', 2),
    task('tc-a00004', 'Low later', 4, '2027-01-18', 3),
    task('tc-a00005', 'High undated', 1, null, 4)
  ];
  const { container } = render(Matrix, { taskList: tasks, plugin });
  expect(quadrantTitles(container)).toEqual({
    do: ['High soon'],
    plan: ['High later', 'High undated'],
    delegate: ['Low soon'],
    delete: ['Low later']
  });
  expect(container.querySelector('.category.plan .category-count')).toHaveTextContent('0/2');
});

test('changing the urgency window moves tasks and counts together', async () => {
  const { container } = render(Matrix, { taskList: [task('tc-b00001', 'In five days', 2, '2026-11-23', 0)], plugin });
  expect(quadrantTitles(container).plan).toEqual(['In five days']);
  SettingStore.update((s) => { s.displaySettings.urgentWithinDays = 5; return s; });
  await tick();
  expect(quadrantTitles(container).do).toEqual(['In five days']);
  expect(container.querySelector('.category.do .category-count')).toHaveTextContent('0/1');
});

test('urgency moves at local midnight without a task refresh', async () => {
  jest.setSystemTime(new Date(2026, 10, 18, 23, 59, 30));
  // due 2026-11-22 is 4 days away on the 18th, 3 days away on the 19th
  const { container } = render(Matrix, { taskList: [task('tc-c00001', 'Due on the 22nd', 2, '2026-11-22', 0)], plugin });
  expect(quadrantTitles(container).plan).toEqual(['Due on the 22nd']);
  jest.advanceTimersByTime(60_000);
  await tick();
  expect(quadrantTitles(container).do).toEqual(['Due on the 22nd']);
});
