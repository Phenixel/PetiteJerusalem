import { dateTimeFormat } from "./intlCache";

/** A day of the civil calendar, as it is written: the month runs from 1 to 12. */
export interface CivilDate {
  year: number;
  month: number;
  day: number;
}

/** A day of the civil calendar and the time on the wall, in one place. */
export interface CivilDateTime extends CivilDate {
  hour: number;
  minute: number;
}

/**
 * The numbers `Intl` writes for an instant in a time zone, read field by
 * field and never out of a formatted string.
 *
 * The day of a place used to be read by cutting an `en-CA` date at its
 * hyphens ("2026-12-21"). That shape is a habit of a locale, not a promise:
 * the locale data of ICU 72 wrote the same date "12/21/2026", and every
 * browser built on it (Chromium 110, hence Samsung Internet 21) got
 * `Invalid Date` out of the split. The times page and the calendar then had
 * nothing to show, and the calendar failed to open (PostHog, December 21,
 * 2026). The parts carry their own names, whatever the locale does to their
 * order and their separators.
 */
function readFields(
  tzid: string,
  instant: Date | number,
  options: Intl.DateTimeFormatOptions,
): Record<string, number> {
  const fields: Record<string, number> = {};
  for (const part of dateTimeFormat("en-US", { timeZone: tzid, ...options }).formatToParts(
    instant,
  )) {
    if (part.type !== "literal") fields[part.type] = Number(part.value);
  }
  return fields;
}

const DAY_FIELDS = { year: "numeric", month: "numeric", day: "numeric" } as const;

/** The civil day it is at `instant`, in the time zone `tzid`. */
export function civilDateIn(tzid: string, instant: Date | number): CivilDate {
  const { year, month, day } = readFields(tzid, instant, DAY_FIELDS);
  return { year, month, day };
}

/** The civil day and the time of the clock at `instant`, in the time zone `tzid`. */
export function civilDateTimeIn(tzid: string, instant: Date | number): CivilDateTime {
  const { year, month, day, hour, minute } = readFields(tzid, instant, {
    ...DAY_FIELDS,
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  });
  // Some engines write midnight "24" even when asked for the 0 to 23 clock.
  return { year, month, day, hour: hour % 24, minute };
}

/** A civil day as the key of a `date` field: YYYY-MM-DD. */
export function civilDateKey({ year, month, day }: CivilDate): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
