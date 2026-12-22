/**
 * When the reading reminders of a profile are due: at the fixed time the
 * reader chose, on their clock, and SUNSET_OFFSET_MINUTES before chkia.
 *
 * Everything here answers one question, "what is the first moment after this
 * one?", so that dailyReminder.ts can write the answer down and wait for it
 * instead of looking at every profile every five minutes. The moments are
 * instants, not times of day: a change of clocks, or a reader who lives in
 * another time zone, is settled here and nowhere else.
 *
 * Pure module: tested from src/__tests__/reminderSchedule.test.ts.
 */
import {
  readPlace,
  readTimeZone,
  SLOT_MINUTES,
  sunsetReminderOn,
  type ReminderPlace,
} from "./sunsetReminder";

const SLOT_MS = SLOT_MINUTES * 60_000;
const DAY_MS = 24 * 60 * 60_000;

const DEFAULT_HOUR = 18;
const DEFAULT_MINUTE = 0;

export type ReminderKind = "daily" | "sunset";

/** What decides of the due time, read from the profile (any app version). */
export interface ReminderSettings {
  /** The fixed time, null when the reader turned it off. */
  daily: { hour: number; minute: number } | null;
  /** The place of the reminder before chkia, null when it is off. */
  sunset: ReminderPlace | null;
  timeZone: string;
}

/** The start of the five-minute slot an instant falls in: the function's pace. */
export function slotStart(instant: number): number {
  return Math.floor(instant / SLOT_MS) * SLOT_MS;
}

function within(value: unknown, max: number, fallback: number): number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max
    ? (value as number)
    : fallback;
}

/** Null when the profile asks for no reminder at all. */
export function readSettings(prefs: Record<string, unknown>): ReminderSettings | null {
  if (prefs.pushReminderEnabled !== true) return null;
  // Missing from the profiles older than the reminder before chkia, when the
  // fixed time was the only one: missing means on.
  const daily =
    prefs.pushReminderDailyEnabled === false
      ? null
      : {
          hour: within(prefs.pushReminderHour, 23, DEFAULT_HOUR),
          minute: within(prefs.pushReminderMinute, 59, DEFAULT_MINUTE),
        };
  const sunset =
    prefs.pushSunsetReminderEnabled === true ? readPlace(prefs.pushReminderPlace) : null;
  if (!daily && !sunset) return null;
  return { daily, sunset, timeZone: readTimeZone(prefs.pushReminderPlace) };
}

// ---- The clock of a time zone ---------------------------------------------------

interface WallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

// Building an Intl.DateTimeFormat costs far more than using one.
const formatters = new Map<string, Intl.DateTimeFormat>();

function wallTime(instant: number, timeZone: string): WallTime {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      // h23, not hour12: false, which gives "24" at midnight on some versions.
      hourCycle: "h23",
    });
    formatters.set(timeZone, formatter);
  }
  const parts = formatter.formatToParts(instant);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** How far the zone's clocks are ahead of UTC at that instant, in ms. */
function offsetAt(instant: number, timeZone: string): number {
  const at = Math.floor(instant / 1000) * 1000;
  const wall = wallTime(at, timeZone);
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) - at;
}

/**
 * The instant a zone's clocks show this time on that day. Twice a year the
 * answer is not obvious: a time the clocks jump over is moved forward by the
 * jump (02:30 becomes 03:30), a time they show twice is the first one.
 */
export function instantOf(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  const asUtc = Date.UTC(year, month - 1, day, hour, minute);
  const before = offsetAt(asUtc - DAY_MS, timeZone);
  const after = offsetAt(asUtc + DAY_MS, timeZone);
  const valid = [asUtc - before, asUtc - after].filter(
    (instant) => instant + offsetAt(instant, timeZone) === asUtc,
  );
  return valid.length ? Math.min(...valid) : asUtc - before;
}

/** YYYY-MM-DD on the reader's clock: the key the app files its progress under. */
export function dayKey(instant: number, timeZone: string): string {
  const { year, month, day } = wallTime(instant, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}`;
}

// ---- The next moment --------------------------------------------------------------

/** The first of `at(day)` strictly after `after`, looking from the day before. */
function firstAfter(
  after: number,
  timeZone: string,
  at: (year: number, month: number, day: number) => number | null,
): number | null {
  const today = wallTime(after, timeZone);
  for (let shift = -1; shift <= 2; shift++) {
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + shift));
    const target = at(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    if (target !== null && slotStart(target) > after) return slotStart(target);
  }
  return null;
}

/** The first moment after `after` of one reminder; null when it has none soon. */
export function nextMoment(
  settings: ReminderSettings,
  kind: ReminderKind,
  after: number,
): number | null {
  if (kind === "daily") {
    const { daily, timeZone } = settings;
    if (!daily) return null;
    return firstAfter(after, timeZone, (year, month, day) =>
      instantOf(year, month, day, daily.hour, daily.minute, timeZone),
    );
  }
  const place = settings.sunset;
  if (!place) return null;
  // The day of the place, which readTimeZone gives unless its zone is unknown.
  return firstAfter(after, settings.timeZone, (year, month, day) => {
    const target = sunsetReminderOn(place, year, month, day);
    return target ? target.getTime() : null;
  });
}

/**
 * When to look at this profile again. Where the sun does not set these days,
 * the reminder before chkia has no moment: look again tomorrow.
 */
export function nextDue(settings: ReminderSettings, after: number): number {
  const moments = [nextMoment(settings, "daily", after), nextMoment(settings, "sunset", after)];
  if (settings.sunset && moments[1] === null) moments.push(slotStart(after) + DAY_MS);
  return Math.min(...moments.filter((moment): moment is number => moment !== null));
}

/** How late a reminder may still leave, after an outage or a long run. */
const GRACE_MS: Record<ReminderKind, number> = {
  daily: 60 * 60_000,
  // Twenty minutes before chkia: later than this, it is over.
  sunset: 15 * 60_000,
};

/**
 * The reminder to send now, given that everything up to `after` was dealt
 * with; null when none is due or when it is too late for it. When both are,
 * the one before chkia speaks: a single notification leaves.
 */
export function dueReminder(
  settings: ReminderSettings,
  after: number,
  now: number,
): { kind: ReminderKind; moment: number } | null {
  for (const kind of ["sunset", "daily"] as const) {
    const moment = nextMoment(settings, kind, Math.max(after, now - GRACE_MS[kind] - 1));
    if (moment !== null && moment <= now) return { kind, moment };
  }
  return null;
}
