import { formatQueryDate, parseQueryDate } from '../src/query/queryDate';
import moment from 'moment';
import { parseIsoScheduleValue } from '../src/taskModule/fieldSyntax';
import {
  inputHasExplicitTime,
  parseScheduleInput
} from '../src/taskModule/temporal';
import {
  getTemporalPresentation,
  getTemporalStatus
} from '../src/utils/temporalDisplay';

describe('temporal resolution', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-07-10T19:00:00'));
  });

  afterEach(() => jest.useRealTimers());

  it('distinguishes a day-only phrase from an explicit midnight instant', () => {
    expect(parseScheduleInput('tomorrow')).toEqual({
      isRecurring: false,
      date: '2026-07-11',
      string: '2026-07-11'
    });
    expect(parseScheduleInput('tomorrow at midnight')).toEqual({
      isRecurring: false,
      date: '2026-07-11',
      time: '00:00',
      string: '2026-07-11T00:00'
    });
    expect(parseScheduleInput('tomorrow at 23:59')).toEqual({
      isRecurring: false,
      date: '2026-07-11',
      time: '23:59',
      string: '2026-07-11T23:59'
    });
  });

  it('preserves minute resolution in canonical midnight values', () => {
    expect(parseScheduleInput('2026-07-11T00:00')).toEqual({
      isRecurring: false,
      date: '2026-07-11',
      time: '00:00',
      string: '2026-07-11T00:00'
    });
    expect(inputHasExplicitTime('Friday at noon')).toBe(true);
    expect(inputHasExplicitTime('Friday')).toBe(false);
  });
});

describe('48-hour hybrid presentation', () => {
  const now = moment('2026-07-10T19:00');

  it('keeps day-only values at calendar-day resolution', () => {
    expect(
      getTemporalPresentation(
        { isRecurring: false, date: '2026-07-11', string: '2026-07-11' },
        'due',
        now
      )
    ).toEqual({
      text: 'Tomorrow',
      tooltip: 'Any time on Sat, Jul 11'
    });
  });

  it('uses relative text for near exact instants, including midnight', () => {
    const midnight = {
      isRecurring: false,
      date: '2026-07-11',
      time: '00:00',
      string: '2026-07-11T00:00'
    };
    expect(getTemporalPresentation(midnight, 'due', now)).toEqual({
      text: 'in 5 hours',
      tooltip: 'Sat, Jul 11 · 12:00 AM'
    });

    const past = { ...midnight, date: '2026-07-10', time: '14:00' };
    expect(getTemporalPresentation(past, 'due', now).text).toBe('5 hours overdue');
    expect(getTemporalPresentation(past, 'scheduled', now).text).toBe('5 hours ago');
  });

  it('uses an absolute local date and time beyond 48 hours', () => {
    expect(
      getTemporalPresentation(
        {
          isRecurring: false,
          date: '2026-07-16',
          time: '09:00',
          string: '2026-07-16T09:00'
        },
        'scheduled',
        now
      )
    ).toEqual({
      text: 'Thu, Jul 16 · 9:00 AM',
      tooltip: 'Thu, Jul 16 · 9:00 AM'
    });
  });

  it('does not mark a day-only value past until its local day ends', () => {
    const dayOnly = {
      isRecurring: false,
      date: '2026-07-11',
      string: '2026-07-11'
    };
    expect(getTemporalStatus(dayOnly, null, false, moment('2026-07-11T23:59'))).toBeNull();
    expect(
      getTemporalStatus(dayOnly, null, false, moment('2026-07-12T00:00'))
    ).toBe('past-incomplete');
  });
});

describe('short dotted YY.MM.DD dates', () => {
  it('canonicalizes to ISO', () => {
    expect(parseScheduleInput('26.08.10')).toEqual({
      isRecurring: false,
      date: '2026-08-10',
      string: '2026-08-10'
    });
  });

  it('accepts an optional time after a space or T', () => {
    expect(parseScheduleInput('26.08.10 09:30')).toMatchObject({
      date: '2026-08-10',
      time: '09:30',
      string: '2026-08-10T09:30'
    });
    expect(parseScheduleInput('26.08.10T23:59')?.time).toBe('23:59');
  });

  it('rejects impossible calendar dates and times', () => {
    expect(parseIsoScheduleValue('26.02.30')).toBeNull();
    expect(parseIsoScheduleValue('26.13.01')).toBeNull();
    expect(parseIsoScheduleValue('26.08.10 24:00')).toBeNull();
  });

  it('accepts a real leap day only in leap years', () => {
    expect(parseIsoScheduleValue('28.02.29')?.date).toBe('2028-02-29');
    expect(parseIsoScheduleValue('27.02.29')).toBeNull();
  });

  it('does not accept other dotted shapes', () => {
    expect(parseIsoScheduleValue('2026.08.10')).toBeNull();
    expect(parseIsoScheduleValue('8.10')).toBeNull();
    expect(parseIsoScheduleValue('26.8.10')).toBeNull();
  });
});

describe('day-first D.M.YYYY dates', () => {
  it('reads the day before the month, with or without leading zeros', () => {
    for (const typed of ['01.02.2027', '1.2.2027']) {
      expect(parseScheduleInput(typed)).toEqual({
        isRecurring: false,
        date: '2027-02-01',
        string: '2027-02-01'
      });
    }
    expect(parseScheduleInput('30.12.2026')?.date).toBe('2026-12-30');
  });

  it('accepts an optional time', () => {
    expect(parseScheduleInput('1.2.2027 9:30')?.string).toBe('2027-02-01T09:30');
    expect(parseScheduleInput('1.2.2027, 18:00')?.string).toBe('2027-02-01T18:00');
  });

  it('rejects impossible dates and times', () => {
    expect(parseIsoScheduleValue('30.02.2027')).toBeNull();
    expect(parseIsoScheduleValue('12.31.2026')).toBeNull();
    expect(parseIsoScheduleValue('1.2.2027 24:00')).toBeNull();
  });
});

describe('days written without a year, over the turn of the year', () => {
  const on = (year: number, month: number, day: number) =>
    jest.useFakeTimers().setSystemTime(new Date(year, month - 1, day, 10, 0));
  afterEach(() => { jest.useRealTimers(); });
  const read = (text: string) => parseScheduleInput(text)?.string ?? null;

  it.each([
    // weeks begin on Monday; 2026 has a week 53, which is running on 30 December
    ['KW 3', '2027-01-18'], ['kw3', '2027-01-18'], ['KW 1', '2027-01-04'], ['week 3', '2027-01-18'],
    ['KW 52', '2027-12-27'], ['KW 53', '2026-12-30'],
    ['5.1.', '2027-01-05'], ['05.01.', '2027-01-05'], ['5.1', '2027-01-05'], ['5.1. 9:30', '2027-01-05T09:30'],
    ['29.12.', '2027-12-29'], ['30.12.', '2026-12-30'], ['31.12.', '2026-12-31'], ['29.2.', '2028-02-29'],
    ['jan 5', '2027-01-05'], ['5 jan', '2027-01-05'], ['january 5th', '2027-01-05'], ['1/5', '2027-01-05'],
    ['jan 5 at 3pm', '2027-01-05T15:00'], ['jan 5 noon', '2027-01-05T12:00'],
    ['dec 29', '2027-12-29'], ['dec 30', '2026-12-30'], ['dec 31', '2026-12-31'], ['feb 29', '2028-02-29'],
    ['monday', '2027-01-04'], ['wednesday', '2026-12-30'], ['friday', '2027-01-01'], ['the 5th', '2027-01-05'],
    ['tomorrow', '2026-12-31'], ['9am', '2026-12-30T09:00']
  ])('30 December 2026: %s is %s', (text, date) => {
    on(2026, 12, 30);
    expect(read(text)).toBe(date);
  });

  it.each([
    ['yesterday', '2026-12-29'], ['last monday', '2026-12-21'], ['jan 5 2026', '2026-01-05'], ['5.1.2026', '2026-01-05']
  ])('a past day someone asks for stays in the past: %s', (text, date) => {
    on(2026, 12, 30);
    expect(read(text)).toBe(date);
  });

  it.each(['KW 0', 'KW 54', '31.2.', '5.13.', '32.1.', '5.1. 25:00'])('%s is no date', (text) => {
    on(2026, 12, 30);
    expect(read(text)).toBeNull();
  });

  it('counts from the new year once it has begun', () => {
    on(2027, 1, 1);
    expect([read('KW 53'), read('KW 1'), read('5.1.'), read('dec 31'), read('jan 1')])
      .toEqual(['2027-01-01', '2027-01-04', '2027-01-05', '2027-12-31', '2027-01-01']);
  });

  it('a query range means this year, for every way to write the day', () => {
    on(2026, 12, 30);
    const day = (text: string) => formatQueryDate(parseQueryDate(text));
    expect(['jan 5', '5.1.', 'KW 3', '31.12.'].map(day)).toEqual(['2026-01-05', '2026-01-05', '2026-01-12', '2026-12-31']);
  });

  it('text a note already holds means the nearest such day, so an overdue one stays overdue', () => {
    on(2026, 12, 30);
    const stored = (text: string) => parseScheduleInput(text, true)?.string;
    expect(['jan 5', '5.1.', 'KW 3'].map(stored)).toEqual(['2027-01-05', '2027-01-05', '2027-01-18']);
    on(2027, 1, 20);
    expect(['jan 5', '5.1.', 'KW 3', 'dec 31', 'dec 31 2027', 'in 9 months'].map(stored))
      .toEqual(['2027-01-05', '2027-01-05', '2027-01-18', '2026-12-31', '2027-12-31', '2027-10-20']);
  });
});
