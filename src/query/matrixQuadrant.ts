import { moment } from '../utils/obsidianMoment';
import type { Moment } from '../utils/obsidianMoment';
import { localMoment } from '../utils/temporalDisplay';
import type { ScheduleDate, ObsidianTask } from '../taskModule/task';

export type MatrixQuadrant = 'do' | 'plan' | 'delegate' | 'delete';

export const DEFAULT_URGENT_WITHIN_DAYS = 3;

function normalizeWithinDays(value: number): number {
  return Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : DEFAULT_URGENT_WITHIN_DAYS;
}

/**
 * Urgent when overdue, due today, or due within `withinDays` days. A date-only
 * due is the end of that local day; a timed due is that local instant.
 */
export function isUrgentDue(
  due: ScheduleDate | null | undefined,
  now: Moment,
  withinDays: number
): boolean {
  if (!due?.date) return false;
  const deadline = due.time ? localMoment(due) : localMoment(due).endOf('day');
  if (!deadline.isValid()) return false;
  const cutoff = now
    .clone()
    .add(normalizeWithinDays(withinDays), 'days')
    .endOf('day');
  return !deadline.isAfter(cutoff);
}

export function matrixQuadrant(
  task: Pick<ObsidianTask, 'priority' | 'due'>,
  now: Moment = moment(),
  withinDays: number = DEFAULT_URGENT_WITHIN_DAYS
): MatrixQuadrant {
  // spec scale (docs/format-spec.md): 1=highest, 2=high, 3=medium, 4=low/default
  const important = (task.priority ?? 4) <= 2;
  const urgent = isUrgentDue(task.due, now, withinDays);
  if (important) return urgent ? 'do' : 'plan';
  return urgent ? 'delegate' : 'delete';
}
