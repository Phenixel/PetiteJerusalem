import type { Session, TextStudyReservation } from "../models/models";
import { EnumTypeTextStudy } from "../models/typeTextStudy";
import { isReservationShape } from "./reservationShape";

/**
 * A session document as the app reads it, field by field.
 *
 * Anyone with an account writes a session, and anyone at all writes its
 * reservations: what comes back may carry any type in any field. One list as
 * a deadline, one number as a name, and the page that reads it throws, the
 * sharing home included, which lists every session. So nothing is copied as
 * it is: each field is kept if it has its type, and dropped or replaced
 * otherwise. The rules check the same fields when they are written
 * (firestore.rules); older documents, and the reservations, never were.
 *
 * Pure, and without Firebase: a date is told by its `toDate`.
 */

type Raw = Record<string, unknown>;

/** Beyond what the rules let through: only a hostile document gets there. */
const MAX_TEXT = 10_000;
const MAX_NAME = 300;
const MAX_BOOKS = 200;

const text = (value: unknown, max = MAX_NAME): string =>
  typeof value === "string" ? value.slice(0, max) : "";

const optionalText = (value: unknown, max = MAX_NAME): string | undefined =>
  text(value, max) || undefined;

const flag = (value: unknown): boolean | undefined =>
  typeof value === "boolean" ? value : undefined;

const count = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

/** A Firestore timestamp as a date; undefined for anything else. */
export function toDate(value: unknown): Date | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const convert = (value as { toDate?: unknown }).toDate;
  if (typeof convert !== "function") return undefined;
  const date: unknown = convert.call(value);
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date : undefined;
}

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const dayKey = (value: unknown): string | undefined =>
  typeof value === "string" && DAY.test(value) ? value : undefined;

const TYPES = new Set<unknown>(Object.values(EnumTypeTextStudy));

/**
 * The type of the texts. One that no longer exists (ParashaDevarim, up to
 * v2.1) or never did keeps its place in the lists, with no text to book: the
 * admin has to see such a session to handle it.
 */
function sessionType(value: unknown): EnumTypeTextStudy {
  if (TYPES.has(value)) return value as EnumTypeTextStudy;
  const label = typeof value === "string" && /^[A-Za-z]{1,40}$/.test(value) ? value : "";
  return (label && !(label in {}) ? label : "?") as EnumTypeTextStudy;
}

function parseReservation(entry: Raw & { id: string; textStudyId: string }): TextStudyReservation {
  const createdAt =
    typeof entry.createdAt === "string" ? new Date(entry.createdAt) : toDate(entry.createdAt);
  const reservation: TextStudyReservation = {
    id: entry.id,
    textStudyId: entry.textStudyId,
    isCompleted: entry.isCompleted === true,
    createdAt: createdAt && !Number.isNaN(createdAt.getTime()) ? createdAt : new Date(0),
  };
  if (typeof entry.section === "number") reservation.section = entry.section;
  const name = optionalText(entry.chosenByName);
  if (name) reservation.chosenByName = name;
  const accountId = optionalText(entry.chosenById);
  if (accountId) reservation.chosenById = accountId;
  const guestId = optionalText(entry.chosenByGuestId);
  if (guestId) reservation.chosenByGuestId = guestId;
  const expiresAt = optionalText(entry.expiresAt, 40);
  if (expiresAt) reservation.expiresAt = expiresAt;
  return reservation;
}

/** The entries of a `reservations` field that are bookings, in their order. */
export function parseReservations(value: unknown): TextStudyReservation[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isReservationShape).map((entry) => parseReservation(entry as never));
}

/** The session behind a document, whatever it holds. */
export function parseSession(id: string, data: Raw): Session {
  const session: Session = {
    id,
    name: text(data.name, 1000),
    type: sessionType(data.type),
    description: text(data.description, MAX_TEXT),
    // Unreadable, both read as now: the session neither passes for an old
    // one (it would take its slug, see getSessionBySlug) nor stays open.
    createdAt: toDate(data.createdAt) ?? new Date(),
    dateLimit: toDate(data.dateLimit) ?? new Date(),
    personId: text(data.personId),
    creatorName: text(data.creatorName),
    slug: text(data.slug),
    reservations: parseReservations(data.reservations),
    dateLimitDay: dayKey(data.dateLimitDay),
    isEnded: flag(data.isEnded),
    endedAt: toDate(data.endedAt),
    updatedAt: toDate(data.updatedAt),
    guestEmailRequired: flag(data.guestEmailRequired),
    hidden: flag(data.hidden),
    hiddenAt: toDate(data.hiddenAt),
    reportsCount: count(data.reportsCount),
    perpetual: flag(data.perpetual),
    slotCount: count(data.slotCount),
    cycle: count(data.cycle),
    completedCycles: count(data.completedCycles),
    cycleStartedAt: toDate(data.cycleStartedAt),
    lastCycleStartedAt: toDate(data.lastCycleStartedAt),
    lastCycleEndedAt: toDate(data.lastCycleEndedAt),
    lastCycleParticipants: count(data.lastCycleParticipants),
    startDay: dayKey(data.startDay),
    startsWhenFull: flag(data.startsWhenFull),
  };
  if (Array.isArray(data.selectedBooks)) {
    session.selectedBooks = data.selectedBooks
      .filter((book): book is string => typeof book === "string")
      .slice(0, MAX_BOOKS);
  }
  if (data.hiddenReason === "reports" || data.hiddenReason === "admin") {
    session.hiddenReason = data.hiddenReason;
  }
  return session;
}
