/**
 * Duration text -> minutes, pinned at the three places TaskCard reads it:
 * the stored [duration:: ...] field (TaskParser.parseDuration), the card's
 * duration editor (parseDurationInputValue) and quick add. The rules for
 * numbers without a unit are TaskCard's own (src/utils/duration.ts), so a
 * parse-duration upgrade cannot change them.
 */
import { parseDurationMinutes } from '../src/utils/duration';
import { parseDurationInputValue } from '../src/autoSuggestions/valueSuggestions';
import { tokenizeQuickAddInput } from '../src/quickAdd/nlTokenizer';
import { TaskParser } from '../src/taskModule/taskParser';
import { ProjectModule } from '../src/taskModule/project';
import { SettingStore } from '../src/settings';

const parser = new TaskParser(SettingStore, new ProjectModule());
const quickAdd = (text: string) =>
  tokenizeQuickAddInput(`Call the plumber for ${text}`, [], 'TaskCard').tokens.find((t) => t.type === 'duration')?.canonical ?? null;
const hm = (hours: number, minutes: number) => ({ hours, minutes });

describe('numbers without a unit (TaskCard rules)', () => {
  test.each([
    ['30', 30],
    ['90', 90],
    ['1.5', 1.5],
    ['0', 0],
    ['100', 100],
    ['1:30', 90],
    ['0:45', 45],
    ['2:00', 120],
    ['1:30:00', 90],
    ['1h30', 90],
    ['1hr30', 90],
    ['2 hours 30', 150]
  ])('%s is %d minutes', (text, minutes) => {
    expect(parseDurationMinutes(text)).toBeCloseTo(minutes, 9);
  });

  test('digits split by a space are not a duration (2.x would read "1 30" as 130)', () => {
    for (const text of ['1 30', '2 30m', '1 000m']) {
      expect(parseDurationMinutes(text)).toBeNull();
      expect(parseDurationInputValue(text)).toBeNull();
    }
    // a space between a number and its unit, or between parts, is fine
    expect(parseDurationMinutes('1 h 30 m')).toBe(90);
    expect(parseDurationMinutes('2 hours 30')).toBe(150);
  });

  test('a clock with 60 or more minutes is not a duration', () => {
    expect(parseDurationMinutes('1:60')).toBeNull();
    expect(parseDurationInputValue('1:75')).toBeNull();
  });

  test('the duration editor keeps a bare number as minutes, as typed', () => {
    expect(parseDurationInputValue('30')).toEqual(hm(0, 30));
    expect(parseDurationInputValue('90')).toEqual(hm(0, 90));
    expect(parseDurationInputValue('1.5')).toEqual(hm(0, 2));
    expect(parseDurationInputValue('0')).toBeNull();
    expect(parseDurationInputValue('1:30')).toEqual(hm(1, 30));
    expect(parseDurationInputValue('0:00')).toEqual(hm(0, 0));
    // the minutes after a unit are kept (0.5.12 dropped them: 1h30 -> 1h)
    expect(parseDurationInputValue('1h30')).toEqual(hm(1, 30));
    expect(parseDurationInputValue('1:30:00')).toEqual(hm(1, 30));
  });

  test('a stored field without a unit reads in minutes (0.5.12 read milliseconds)', () => {
    expect(parser.parseDuration('30')).toEqual(hm(0, 30));
    expect(parser.parseDuration('90')).toEqual(hm(1, 30));
    expect(parser.parseDuration('1:30')).toEqual(hm(1, 30));
    expect(parser.parseDuration('1h30')).toEqual(hm(1, 30));
    expect(parser.parseDuration('0')).toEqual(hm(0, 0));
  });
});

describe('text with units reads exactly as before', () => {
  // the same results parse-duration 1.1.0 gave (0.5.12)
  test.each([
    ['1h', hm(1, 0), hm(1, 0)],
    ['1h30m', hm(1, 30), hm(1, 30)],
    ['1h 30m', hm(1, 30), hm(1, 30)],
    ['90m', hm(1, 30), hm(1, 30)],
    ['90 min', hm(1, 30), hm(1, 30)],
    ['2 hours', hm(2, 0), hm(2, 0)],
    ['2  hours', hm(2, 0), hm(2, 0)],
    ['1.5h', hm(1, 30), hm(1, 30)],
    ['45 sec', hm(0, 0.75), hm(0, 1)],
    ['1d', hm(24, 0), hm(24, 0)]
  ])('%s', (text, stored, editor) => {
    expect(parser.parseDuration(text)).toEqual(stored);
    expect(parseDurationInputValue(text)).toEqual(editor);
  });

  test('quick add durations are unchanged', () => {
    expect(quickAdd('1h')).toEqual(hm(1, 0));
    expect(quickAdd('1h 30m')).toEqual(hm(1, 30));
    expect(quickAdd('90 min')).toEqual(hm(1, 30));
    expect(quickAdd('2 hours')).toEqual(hm(2, 0));
    expect(quickAdd('1.5h')).toEqual(hm(1, 30));
    expect(quickAdd('30')).toBeNull(); // quick add requires a unit
  });

  test('not a duration', () => {
    for (const text of ['', '   ', 'abc', 'soon']) {
      expect(parseDurationMinutes(text)).toBeNull();
      expect(parser.parseDuration(text)).toBeNull();
      expect(parseDurationInputValue(text)).toBeNull();
    }
  });

  test('a negative duration reads as before in a stored field and is refused by the editor', () => {
    expect(parser.parseDuration('-5m')).toEqual(hm(-1, -5));
    expect(parseDurationInputValue('-5m')).toBeNull();
  });
});

test('a comma before one or two digits is a decimal comma', () => {
  expect(parseDurationMinutes('1,5h')).toBe(90);
  expect(parseDurationMinutes('0,25 h')).toBe(15);
  expect(parseDurationMinutes('1,000m')).toBe(1000);
});
