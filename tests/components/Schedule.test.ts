/** @jest-environment jsdom */

import '@testing-library/jest-dom';
import { fireEvent, loadSvelte, render, srcPath } from './testUtils';

let Schedule: any;

beforeAll(async () => {
  Schedule = await loadSvelte(srcPath('ui/Schedule.svelte'));
  jest.useFakeTimers({
    doNotFake: [
      'hrtime', 'nextTick', 'performance', 'queueMicrotask',
      'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout'
    ],
    now: new Date('2026-07-10T19:00:00')
  });
});

afterAll(() => jest.useRealTimers());

function renderSchedule(date: string, time?: string) {
  return render(Schedule, {
    props: {
      interactive: false,
      taskItem: {
        schedule: { isRecurring: false, date, time, string: date },
        duration: null,
        completed: false
      },
      params: { mode: 'multi-line' },
      displaySchedule: false
    }
  });
}

describe('Schedule hybrid display', () => {
  it('shows exact midnight relatively and exposes the exact instant in its title', () => {
    const { container } = renderSchedule('2026-07-11', '00:00');
    const chip = container.querySelector('.task-card-schedule-container')!;
    expect(chip.textContent).toContain('in 5 hours');
    expect(chip).toHaveAttribute('title', 'Sat, Jul 11 · 12:00 AM');
  });

  it('shows far exact times absolutely', () => {
    const { container } = renderSchedule('2026-07-16', '09:00');
    expect(container.textContent).toContain('Thu, Jul 16 · 9:00 AM');
  });

  it('shows day-only tomorrow as Tomorrow and keeps it neutral', () => {
    const { container } = renderSchedule('2026-07-11');
    const chip = container.querySelector('.task-card-schedule-container')!;
    expect(chip.textContent).toContain('Tomorrow');
    expect(chip.classList.contains('day-only')).toBe(true);
    expect(chip.classList.contains('passSchedule')).toBe(false);
  });

  it('keeps the compact live card click-to-expand instead of opening the editor', async () => {
    const schedule = {
      isRecurring: false,
      date: '2026-07-11',
      string: '2026-07-11'
    };
    const syncManager = {
      obsidianTask: {
        schedule,
        duration: null,
        completed: false,
        hasSchedule: () => true
      },
      taskCardStatus: { scheduleStatus: 'done' },
      getTaskCardStatus(key: string) {
        return (this.taskCardStatus as any)[key];
      },
      updateObsidianTaskAttribute: jest.fn()
    };
    const { container } = render(Schedule, {
      props: {
        interactive: true,
        taskSyncManager: syncManager,
        plugin: { taskParser: { parseSchedule: jest.fn() } },
        params: { mode: 'single-line' },
        displaySchedule: true
      }
    });

    await fireEvent.click(container.querySelector('.task-card-schedule-container')!);
    expect(container.querySelector('input.task-card-schedule')).toBeNull();
    expect(syncManager.taskCardStatus.scheduleStatus).toBe('done');
  });
});

describe('Schedule suggestion commit', () => {
  function renderEditing() {
    const syncManager = {
      obsidianTask: {
        schedule: { isRecurring: false, date: '2026-07-12', time: null, string: '2026-07-12' },
        duration: null,
        completed: false,
        hasSchedule: () => true
      },
      taskCardStatus: { scheduleStatus: 'done' },
      getTaskCardStatus(key: string) {
        return (this.taskCardStatus as any)[key];
      },
      updateObsidianTaskAttribute: jest.fn()
    };
    const result = render(Schedule, {
      props: {
        interactive: true,
        taskSyncManager: syncManager,
        plugin: {
          taskParser: {
            parseSchedule: (input: string) => {
              const m = input.match(/(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/);
              return m ? { isRecurring: false, date: m[1], time: m[2] ?? null, string: input } : null;
            }
          }
        },
        params: { mode: 'multi-line' },
        displaySchedule: true
      }
    });
    return { syncManager, ...result };
  }

  // The input is measured in a hidden element in the page: HTML typed or
  // pasted into it must stay text there.
  test('text typed as a date is never parsed as HTML', async () => {
    const added = jest.spyOn(document.body, 'appendChild');
    const { container } = renderEditing();
    await fireEvent.click(container.querySelector('.task-card-schedule-container')!);
    const input = container.querySelector('input.task-card-schedule') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: '<img src="x"> friday' } });
    const measured = added.mock.calls.map(([node]) => node as HTMLElement).filter((node) => node.textContent?.includes('friday'));
    expect(measured).toHaveLength(1);
    expect(measured[0].children).toHaveLength(0);
    added.mockRestore();
  });

  test('one Enter on a highlighted suggestion applies it and closes the editor', async () => {
    const { container, syncManager } = renderEditing();
    await fireEvent.click(container.querySelector('.task-card-schedule-container')!);
    const input = container.querySelector('input.task-card-schedule') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'tomorrow' } });

    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(syncManager.updateObsidianTaskAttribute).toHaveBeenCalledTimes(1);
    expect(syncManager.updateObsidianTaskAttribute).toHaveBeenCalledWith(
      'schedule',
      expect.objectContaining({ date: '2026-07-11' })
    );
    expect(container.querySelector('input.task-card-schedule')).toBeNull();
  });

  test('clicking a suggestion commits it and closes the editor', async () => {
    const { container, syncManager } = renderEditing();
    await fireEvent.click(container.querySelector('.task-card-schedule-container')!);
    const input = container.querySelector('input.task-card-schedule') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'tomorrow' } });

    await fireEvent.mouseDown(container.querySelector('button.task-card-value-suggestion')!);
    expect(syncManager.updateObsidianTaskAttribute).toHaveBeenCalledWith(
      'schedule',
      expect.objectContaining({ date: '2026-07-11' })
    );
    expect(container.querySelector('input.task-card-schedule')).toBeNull();
  });
});
