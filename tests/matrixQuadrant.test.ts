import { moment } from '../src/utils/obsidianMoment';
import { isUrgentDue, matrixQuadrant } from '../src/query/matrixQuadrant';
import { DefaultSettings, TaskCardSettings } from '../src/settings';
import { deepMerge } from '../src/utils/deepMerge';

const at = (s: string) => moment(s, 'YYYY-MM-DDTHH:mm', true);
const NOW = at('2026-11-18T10:00');
const d = (date: string, time?: string) => ({ isRecurring: false, date, time: time ?? null }) as any;

describe('isUrgentDue', () => {
  it('treats overdue date-only as urgent', () => {
    expect(isUrgentDue(d('2026-11-17'), NOW, 3)).toBe(true);
  });
  it('treats today date-only as urgent even late in the day', () => {
    expect(isUrgentDue(d('2026-11-18'), at('2026-11-18T23:30'), 0)).toBe(true);
  });
  it('treats a timed due earlier today (overdue) as urgent', () => {
    expect(isUrgentDue(d('2026-11-18', '08:00'), NOW, 0)).toBe(true);
  });
  it('uses the end of day today+N for date-only', () => {
    expect(isUrgentDue(d('2026-11-21'), NOW, 3)).toBe(true);
    expect(isUrgentDue(d('2026-11-22'), NOW, 3)).toBe(false);
  });
  it('uses the exact instant for timed dues', () => {
    expect(isUrgentDue(d('2026-11-21', '23:59'), NOW, 3)).toBe(true);
    expect(isUrgentDue(d('2026-11-22', '00:00'), NOW, 3)).toBe(false);
  });
  it('N = 0 means only overdue or today', () => {
    expect(isUrgentDue(d('2026-11-17'), NOW, 0)).toBe(true);
    expect(isUrgentDue(d('2026-11-18'), NOW, 0)).toBe(true);
    expect(isUrgentDue(d('2026-11-19'), NOW, 0)).toBe(false);
  });
  it('is false for missing or invalid dates', () => {
    expect(isUrgentDue(null, NOW, 3)).toBe(false);
    expect(isUrgentDue(undefined, NOW, 3)).toBe(false);
    expect(isUrgentDue(d('not-a-date'), NOW, 3)).toBe(false);
    expect(isUrgentDue(d('2026-13-45'), NOW, 3)).toBe(false);
  });
  it('falls back to 3 for negative, NaN or infinite N', () => {
    for (const n of [-1, NaN, Infinity]) {
      expect(isUrgentDue(d('2026-11-21'), NOW, n)).toBe(true);
      expect(isUrgentDue(d('2026-11-22'), NOW, n)).toBe(false);
    }
  });
  it('does not mutate now', () => {
    const now = NOW.clone();
    isUrgentDue(d('2026-11-21'), now, 3);
    expect(now.isSame(NOW)).toBe(true);
  });
});

describe('matrixQuadrant', () => {
  it('splits near vs far due by urgency (smoke case)', () => {
    expect(matrixQuadrant({ priority: 1, due: d('2026-11-20') }, NOW, 3)).toBe('do');
    expect(matrixQuadrant({ priority: 2, due: d('2027-01-18') }, NOW, 3)).toBe('plan');
    expect(matrixQuadrant({ priority: 4, due: d('2026-11-20') }, NOW, 3)).toBe('delegate');
    expect(matrixQuadrant({ priority: 3, due: d('2027-01-18') }, NOW, 3)).toBe('delete');
  });
  it('treats undated tasks as not urgent', () => {
    expect(matrixQuadrant({ priority: 1, due: null }, NOW, 3)).toBe('plan');
    expect(matrixQuadrant({ priority: undefined, due: undefined }, NOW, 3)).toBe('delete');
  });
  it('applies the same rule to completed tasks', () => {
    const task = { priority: 1 as const, due: d('2026-11-17'), completed: true };
    expect(matrixQuadrant(task, NOW, 3)).toBe('do');
  });
});

describe('urgentWithinDays setting', () => {
  it('defaults to 3', () => {
    expect(DefaultSettings.displaySettings.urgentWithinDays).toBe(3);
  });
  it('is filled in when merging settings saved without the key', () => {
    const defaults = JSON.parse(JSON.stringify(DefaultSettings)) as TaskCardSettings;
    const old = { displaySettings: { defaultMode: 'multi-line', upcomingMinutes: 20 } };
    const merged = deepMerge<TaskCardSettings>({}, defaults, old as Partial<TaskCardSettings>);
    expect(merged.displaySettings.urgentWithinDays).toBe(3);
    expect(merged.displaySettings.upcomingMinutes).toBe(20);
  });
});
