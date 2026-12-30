import { SugarDate } from '../utils/sugarDate';
import { formatScheduleValue, parseIsoScheduleValue } from './fieldSyntax';
import type { ScheduleDate } from './task';

/**
 * Whether the input names a clock time, rather than only a calendar day.
 *
 * This must be derived from the input text, not from Sugar's resulting clock:
 * Sugar represents several day-only phrases at 00:00 or 23:59, while those
 * same clocks can also be exact user-authored instants.
 */
export function inputHasExplicitTime(rawValue: string): boolean {
  const value = rawValue.trim();
  if (!value) return false;

  return (
    /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value) ||
    /\b\d{1,2}:\d{2}\s*(?:a\.?m\.?|p\.?m\.?)?\b/i.test(value) ||
    /\b\d{1,2}\s*(?:a\.?m\.?|p\.?m\.?)\b/i.test(value) ||
    /\bat\s+\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?\b/i.test(value) ||
    /\b(?:noon|midnight)\b/i.test(value)
  );
}

const CALENDAR_WEEK = /^(?:kw|cw|week)\.?\s*(\d{1,2})$/i;
const DAY_AND_MONTH = /^(\d{1,2})\.(\d{1,2})\.?(?:,? +((?:[01]?\d|2[0-3]):[0-5]\d))?$/;

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/** Monday of an ISO week, or null when the year has no such week. */
function mondayOfWeek(year: number, week: number): Date | null {
  const fourth = new Date(year, 0, 4); // always in week 1
  const monday = new Date(year, 0, 4 - ((fourth.getDay() + 6) % 7) + (week - 1) * 7);
  const thursday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 3);
  return week >= 1 && thursday.getFullYear() === year ? monday : null;
}

/**
 * Days written without a year that the date library reads as some day in 2001:
 * a calendar week (`KW 3`) and the day-first `5.1.`. Typed, they mean the next
 * such day; `stored` text in a note means the nearest one, so that a date does
 * not jump a year ahead on the day after it; a query range, which also looks
 * back, means `this year`. Undefined: not such a text; null: no such day.
 */
export function parseYearlessDay(
  value: string, which: 'next' | 'stored' | 'this year' = 'next'
): string | null | undefined {
  const stored = which === 'stored';
  const week = CALENDAR_WEEK.exec(value);
  const day = week ? null : DAY_AND_MONTH.exec(value);
  if (!week && !day) return undefined;
  const today = startOfToday();
  const days: Date[] = [];
  // a week further away than next year (week 53) is a typing error; 29 February is not
  for (let year = today.getFullYear() - 1; year <= today.getFullYear() + (week ? 1 : 8); year++) {
    if (week) {
      const monday = mondayOfWeek(year, Number(week[1]));
      const sunday = monday && new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
      // the running week has begun already: its first day still ahead is today
      if (monday) days.push(!stored && monday < today && sunday >= today ? today : monday);
    } else {
      const date = new Date(year, Number(day[2]) - 1, Number(day[1]));
      if (date.getMonth() === Number(day[2]) - 1 && date.getDate() === Number(day[1])) days.push(date);
    }
  }
  const away = (date: Date) => Math.abs(date.getTime() - today.getTime());
  const found = which === 'this year'
    ? days.find((date) => date.getFullYear() === today.getFullYear())
    : stored ? [...days].sort((a, b) => away(a) - away(b))[0]
    : days.find((date) => date >= today);
  if (!found) return null;
  return SugarDate.format(found, '{yyyy}-{MM}-{dd}') + (day?.[3] ? `T${day[3].padStart(5, '0')}` : '');
}

/**
 * The library reads `jan 5` as this year's and `monday` as this week's, also
 * when that day is over. Prefer the coming one, as above.
 */
function createDate(value: string, stored: boolean): Date | null {
  const date = SugarDate.create(value);
  if (!date || !SugarDate.isValid(date)) return null;
  const today = startOfToday();
  let found = date;
  if (date < today) {
    const coming = SugarDate.create(value, { future: true });
    const wanted = SugarDate.isValid(coming) && coming > date &&
      (!stored || coming.getTime() - today.getTime() < today.getTime() - date.getTime());
    if (wanted) found = coming;
  } else if (stored) {
    const over = SugarDate.create(value, { past: true });
    const halfYear = 183 * 24 * 60 * 60 * 1000;
    if (SugarDate.isValid(over) && date.getTime() - today.getTime() > halfYear &&
      today.getTime() - over.getTime() < halfYear) found = over;
  }
  if (/\bfeb/i.test(value) && /\b29(?:th)?\b/.test(value) && found.getMonth() !== 1) {
    // no 29 February in that year: the next leap year, never 1 March
    for (let year = today.getFullYear(); year <= today.getFullYear() + 8; year++) {
      const leap = SugarDate.create(`${value}, ${year}`);
      if (SugarDate.isValid(leap) && leap.getMonth() === 1 && leap >= today) return leap;
    }
    return null;
  }
  return found;
}

/**
 * Parse either TaskCard's canonical local-date grammar or a natural-language
 * input. Natural language is resolved once and immediately canonicalized.
 * `stored` is for text a note already holds, see parseYearlessDay.
 */
export function parseScheduleInput(rawValue: string, stored = false): ScheduleDate | null {
  const value = rawValue.trim();
  if (!value) return null;

  // The canonical grammar is unambiguous: the presence of T/space + HH:mm
  // itself carries minute resolution, including exact midnight and 23:59.
  const canonical = parseIsoScheduleValue(value);
  if (canonical) return canonical;

  const yearless = parseYearlessDay(value, stored ? 'stored' : 'next');
  if (yearless !== undefined) return yearless === null ? null : parseIsoScheduleValue(yearless);

  // Sugar interprets "tomorrow at midnight" as midnight at the *end* of
  // tomorrow (the following calendar date). TaskCard treats the named day as
  // authoritative and midnight/noon as its exact clock, matching canonical
  // `tomorrow-date T00:00` semantics.
  const namedTime = value.match(/\b(?:at\s+)?(midnight|noon)\b/i);
  if (namedTime) {
    const dayExpression = `${value.slice(0, namedTime.index ?? 0)} ${value.slice(
      (namedTime.index ?? 0) + namedTime[0].length
    )}`.trim();
    if (dayExpression) {
      const parsedDay = createDate(dayExpression, stored);
      if (parsedDay) {
        const schedule = {
          isRecurring: false,
          date: SugarDate.format(parsedDay, '{yyyy}-{MM}-{dd}'),
          time: namedTime[1].toLowerCase() === 'midnight' ? '00:00' : '12:00'
        } as ScheduleDate;
        schedule.string = formatScheduleValue(schedule);
        return schedule;
      }
    }
  }

  const parsed = createDate(value, stored);
  if (!parsed) return null;

  const schedule = {
    isRecurring: false,
    date: SugarDate.format(parsed, '{yyyy}-{MM}-{dd}'),
    ...(inputHasExplicitTime(value)
      ? { time: SugarDate.format(parsed, '{HH}:{mm}') }
      : {})
  } as ScheduleDate;

  // Phrases such as "tomorrow" are an input method, not persisted state.
  // Freezing the resolved value prevents it from drifting on later parses.
  schedule.string = formatScheduleValue(schedule);
  return schedule;
}
