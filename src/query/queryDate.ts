import { parseIsoScheduleValue } from '../taskModule/fieldSyntax';
import { parseYearlessDay } from '../taskModule/temporal';
import { SugarDate } from '../utils/sugarDate';

/**
 * One date of a query block's `schedule: [start, end]`, in a form the date
 * parser reads the same way in every country. Older versions saved the
 * system's own format ("1.2.2027, 00:00:00"); words like "today" stay words.
 */
export function canonicalQueryDate(value: string): string {
  const text = parseYearlessDay(value.trim(), 'this year') ?? value;
  const known = parseIsoScheduleValue(text.replace(/(\d{1,2}:\d{2}):\d{2}$/, '$1'));
  if (!known) return value;
  return known.time ? `${known.date} ${known.time}` : known.date;
}

export function parseQueryDate(value: string): Date | null {
  if (!value?.trim()) return null;
  const date = SugarDate.create(canonicalQueryDate(value));
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
}

/** Midnight stands for the whole day. */
export function formatQueryDate(date: Date): string {
  const wholeDay = date.getHours() === 0 && date.getMinutes() === 0;
  return SugarDate.format(date, wholeDay ? '{yyyy}-{MM}-{dd}' : '{yyyy}-{MM}-{dd} {HH}:{mm}');
}
