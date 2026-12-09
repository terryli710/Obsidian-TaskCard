/**
 * SugarDate loads only the Sugar date methods the plugin uses. The expected
 * values below were produced by the full `sugar` package with the same pinned
 * clock, so they guard against the narrow import changing parsing behavior.
 */
import { SugarDate } from '../src/utils/sugarDate';

const fmt = (phrase: string): string | null => {
  const d = SugarDate.create(phrase);
  return SugarDate.isValid(d) ? SugarDate.format(d, '{yyyy}-{MM}-{dd}T{HH}:{mm}') : null;
};

describe('SugarDate natural-language parsing', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-07-10T19:00:00'));
  });
  afterEach(() => jest.useRealTimers());

  it.each([
    ['tomorrow', '2026-07-11T00:00'],
    ['next friday', '2026-07-17T00:00'],
    ['in 3 days', '2026-07-13T19:00'],
    ['friday at 3pm', '2026-07-10T15:00'],
    ['tomorrow at noon', '2026-07-11T12:00'],
    ['next monday at 9am', '2026-07-13T09:00'],
    ['3 weeks from now', '2026-07-31T19:00'],
    ['2026-08-01', '2026-08-01T00:00'],
    ['garbage', null]
  ])('parses %s', (phrase, expected) => {
    expect(fmt(phrase)).toBe(expected);
  });

  it('exposes the comparison helpers', () => {
    const a = SugarDate.create('2026-07-10');
    const b = SugarDate.create('2026-07-12');
    const mid = SugarDate.create('2026-07-11');
    expect(SugarDate.isBefore(a, b)).toBe(true);
    expect(SugarDate.isAfter(b, a)).toBe(true);
    expect(SugarDate.isBetween(mid, a, b)).toBe(true);
    expect(SugarDate.is(a, SugarDate.create('2026-07-10'))).toBe(true);
  });
});
