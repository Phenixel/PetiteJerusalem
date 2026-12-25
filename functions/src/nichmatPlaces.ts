/**
 * What the server must know of a Nichmat 40 chain to take a reader out of it
 * (docs/nichmat-40-jours.md). Pure, and the same answers as the app's
 * `src/services/nichmatChain.ts`, which the functions cannot import: held
 * together by `src/__tests__/nichmatPlaces.test.ts`.
 */

const TEXT_ID = "686";
const PLACES = 40;
const DAYS = 40;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_RECORD = /^686\/(\d{1,2})$/;
const DAY_MS = 24 * 3600 * 1000;

interface Entry {
  textStudyId?: unknown;
  section?: unknown;
  createdAt?: unknown;
}

const isPlaceNumber = (section: unknown): section is number =>
  typeof section === "number" && Number.isInteger(section) && section >= 1 && section <= PLACES;

/** The place an entry holds, or null when it is not one. */
export function placeHeld(entry: unknown): number | null {
  const { textStudyId, section } = (entry ?? {}) as Entry;
  return textStudyId === TEXT_ID && isPlaceNumber(section) ? section : null;
}

/** The place a day read belongs to, or null when the entry is not one. */
export function placeOfDayRead(entry: unknown): number | null {
  const { textStudyId, section } = (entry ?? {}) as Entry;
  const day = typeof textStudyId === "string" ? DAY_RECORD.exec(textStudyId) : null;
  if (!day || Number(day[1]) < 1 || Number(day[1]) > DAYS) return null;
  return isPlaceNumber(section) ? section : null;
}

/** An ISO string, or a Firestore date. */
function timeOf(value: unknown): number {
  if (typeof value === "string") return Date.parse(value);
  if (value instanceof Date) return value.getTime();
  const toMillis = (value as { toMillis?: () => number } | null | undefined)?.toMillis;
  return typeof toMillis === "function" ? toMillis.call(value) : NaN;
}

const addDays = (day: string, count: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10);

function jerusalemDayOf(time: number): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(time));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/**
 * The start of a chain that waited for its forty readers and has them, when
 * nobody has recorded it: everyone still computes it from the places, so it
 * must be written down before one is freed. `lastDay` is the last of the
 * forty days, the deadline of the chain. Null when there is nothing to record.
 */
export function startToRecord(session: {
  startDay?: unknown;
  startsWhenFull?: unknown;
  reservations?: unknown;
}): { startDay: string; lastDay: string } | null {
  if (session.startsWhenFull !== true || !Array.isArray(session.reservations)) return null;
  if (typeof session.startDay === "string" && DAY_KEY.test(session.startDay)) return null;
  // The first entry wins when two share a place.
  const taken = new Map<number, number>();
  for (const entry of session.reservations as unknown[]) {
    const place = placeHeld(entry);
    if (place !== null && !taken.has(place)) taken.set(place, timeOf((entry as Entry).createdAt));
  }
  const times = [...taken.values()].filter(Number.isFinite);
  if (times.length < PLACES) return null;
  const startDay = addDays(jerusalemDayOf(Math.max(...times)), 1);
  return { startDay, lastDay: addDays(startDay, DAYS - 1) };
}
