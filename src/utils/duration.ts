import parse from 'parse-duration';

const BARE_NUMBER = /^\d+(?:\.\d+)?$/;
const CLOCK = /^(\d+):(\d{1,2})$/;
// parse-duration 2.x reads "1 30" as 130 (a space as thousands separator)
const SPACED_DIGITS = /\d\s+\d/;
// "1,5h" is one and a half hours in most of Europe; parse-duration drops the
// comma and reads 15. Three digits after it are thousands and stay.
const DECIMAL_COMMA = /(\d),(\d{1,2})(?!\d)/g;

/**
 * Minutes in a duration a user typed or a task field holds, or null.
 *
 * The one place every caller (the stored [duration:: ...] field, the card's
 * duration editor, quick add) turns text into minutes, so the rules for
 * numbers without a unit are TaskCard's and do not move with the library:
 * - a bare number is minutes: "30" = 30 (parse-duration 1.x read it as
 *   milliseconds, 2.x reads it in the requested unit)
 * - h:mm is hours and minutes: "1:30" = 90 (2.x reads it as m:ss)
 * - a number after a unit is the next smaller unit: "1h30" = 90 (1.x added
 *   30 milliseconds); h:mm:ss clocks the same, "1:30:00" = 90
 * - digits split by a space ("1 30") are not a duration: 2.x would read
 *   them as one number, 1.x read nonsense
 * Text with units ("90m", "1.5h", "2 hours", "1h 30m") goes to parse-duration.
 */
export function parseDurationMinutes(text: string): number | null {
  const value = text.trim().replace(DECIMAL_COMMA, '$1.$2');
  if (!value) return null;
  if (BARE_NUMBER.test(value)) return Number(value);
  const clock = value.match(CLOCK);
  if (clock) {
    const minutes = Number(clock[2]);
    if (minutes >= 60) return null;
    return Number(clock[1]) * 60 + minutes;
  }
  if (SPACED_DIGITS.test(value)) return null;
  const minutes = parse(value, 'm');
  if (minutes === null || minutes === undefined || Number.isNaN(minutes)) return null;
  return minutes;
}
