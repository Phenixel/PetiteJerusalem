/**
 * La règle du tour de la chaîne perpétuelle, sans Firestore : quand un tour
 * est-il fini, que devient la session quand il l'est, et combien de temps une
 * place réservée tient sans être lue. La Cloud Function
 * onPerpetualSessionUpdated (perpetualChain.ts) l'applique ;
 * src/__tests__/perpetualChain.test.ts la tient.
 */

import { createHash } from "node:crypto";

/** Une réservation telle que le document de session la garde. */
export interface RoundReservation {
  textStudyId?: unknown;
  isCompleted?: unknown;
  chosenById?: unknown;
  chosenByGuestId?: unknown;
  expiresAt?: unknown;
  id?: unknown;
}

/**
 * Le temps qu'un Téhilim réservé à la main reste tenu sans être lu. Personne
 * ne possède la chaîne : sans échéance, une seule place réservée puis oubliée
 * arrêterait le tour à 149 sur 150, pour de bon. Un jour laisse le temps de
 * lire le soir ce qu'on a pris le matin.
 */
export const PERPETUAL_HOLD_MS = 24 * 60 * 60 * 1000;

/**
 * L'identifiant du premier Tehilim du catalogue (src/datas/textStudies.json) :
 * les places de la chaîne sont les textes `PERPETUAL_FIRST_TEXT_ID` à
 * `PERPETUAL_FIRST_TEXT_ID + slotCount - 1`. perpetualChain.test.ts vérifie
 * qu'il suit le catalogue.
 */
export const PERPETUAL_FIRST_TEXT_ID = 103;

/** La réservation porte-t-elle une place de la chaîne ? */
function isChainSlot(textStudyId: unknown, slotCount: number): textStudyId is string {
  if (typeof textStudyId !== "string") return false;
  const id = Number(textStudyId);
  return (
    String(id) === textStudyId &&
    Number.isInteger(id) &&
    id >= PERPETUAL_FIRST_TEXT_ID &&
    id < PERPETUAL_FIRST_TEXT_ID + slotCount
  );
}

/**
 * Les réservations de la chaîne, chacune avec son échéance, ou null si
 * aucune n'en manque. Une réservation non lue et sans échéance en reçoit une,
 * à `PERPETUAL_HOLD_MS` de maintenant ; les autres ne bougent pas : un tirage
 * garde la sienne (une heure, que l'app repousse tant qu'on lit), une place
 * lue n'en a plus besoin.
 *
 * L'échéance est celle que l'app connaît déjà (`expiresAt`, une date ISO) :
 * passée, la réservation est ignorée de tous les affichages et cède sa place
 * à la suivante, dans les versions déjà installées comme dans celle-ci.
 */
export function withHoldExpiry(reservations: unknown, now: Date): unknown[] | null {
  if (!Array.isArray(reservations)) return null;
  const latest = now.getTime() + PERPETUAL_HOLD_MS;
  const expiresAt = new Date(latest).toISOString();
  let stamped = false;
  const next = (reservations as (RoundReservation | null)[]).map((r) => {
    if (!r || typeof r !== "object" || r.isCompleted === true) return r;
    // Une échéance plus lointaine que la règle (posée à la main, ou
    // illisible) tiendrait la place sans fin : elle revient à un jour.
    if (r.expiresAt !== undefined && !holdsTooLong(r.expiresAt, latest)) return r;
    stamped = true;
    return { ...r, expiresAt };
  });
  return stamped ? next : null;
}

/** L'échéance dépasse-t-elle `latest`, ou ne se lit-elle pas comme une date ? */
function holdsTooLong(expiresAt: unknown, latest: number): boolean {
  if (typeof expiresAt !== "string") return true;
  const at = Date.parse(expiresAt);
  return Number.isNaN(at) || at > latest;
}

/**
 * Le tour est fini quand chaque place a une réservation lue. Les places sont
 * des textes à une seule section (les 150 Tehilim) : une place, c'est un
 * texte, quelle que soit la section que la réservation nomme. Sans
 * `slotCount` valide, le tour ne finit jamais : mieux vaut une chaîne qui ne
 * repart pas qu'une chaîne vidée par erreur.
 */
export function isRoundComplete(reservations: unknown, slotCount: unknown): boolean {
  if (!Array.isArray(reservations)) return false;
  if (typeof slotCount !== "number" || !Number.isInteger(slotCount) || slotCount <= 0) {
    return false;
  }
  const read = new Set<string>();
  for (const r of reservations as RoundReservation[]) {
    // Seules les places de la chaîne comptent : les règles laissent chacun
    // ajouter des réservations, et cent cinquante identifiants inventés,
    // marqués lus, finissaient le tour en deux écritures.
    if (r && r.isCompleted === true && isChainSlot(r.textStudyId, slotCount)) {
      read.add(r.textStudyId);
    }
  }
  return read.size >= slotCount;
}

/** Lecteurs distincts du tour : comptes et invités, comme la barre d'avancement. */
export function roundParticipants(reservations: unknown): number {
  if (!Array.isArray(reservations)) return 0;
  const who = new Set<string>();
  for (const r of reservations as RoundReservation[]) {
    if (!r) continue;
    if (typeof r.chosenById === "string" && r.chosenById) who.add(`user:${r.chosenById}`);
    else if (typeof r.chosenByGuestId === "string" && r.chosenByGuestId) {
      who.add(`guest:${r.chosenByGuestId}`);
    }
  }
  return who.size;
}

/** Ce que la session devient, un tour fini : vide, et un tour de plus au compteur. */
export interface NextRound<T> {
  reservations: [];
  cycle: number;
  completedCycles: number;
  cycleStartedAt: T;
  lastCycleStartedAt: T;
  lastCycleEndedAt: T;
  lastCycleParticipants: number;
  updatedAt: T;
}

/**
 * `now` et le début du tour sont des Timestamp côté Cloud Function, des
 * dates dans les tests : la règle ne dépend pas de leur type.
 */
export function nextRound<T>(
  session: {
    cycle?: unknown;
    completedCycles?: unknown;
    cycleStartedAt?: T | null;
    createdAt?: T | null;
    reservations?: unknown;
  },
  now: T,
): NextRound<T> {
  const completed = typeof session.completedCycles === "number" ? session.completedCycles : 0;
  const cycle = typeof session.cycle === "number" ? session.cycle : completed + 1;
  return {
    reservations: [],
    cycle: cycle + 1,
    completedCycles: completed + 1,
    cycleStartedAt: now,
    lastCycleStartedAt: session.cycleStartedAt ?? session.createdAt ?? now,
    lastCycleEndedAt: now,
    lastCycleParticipants: roundParticipants(session.reservations),
    updatedAt: now,
  };
}

/*
 * The guard of the round (docs/chaine-perpetuelle.md, "What protects a
 * round"). The rules cannot look inside the reservations array, so a write
 * that no app makes has to be recognised here, once it is done.
 */

/**
 * The reading a round needs at the very least, all its readers together: the
 * 150 psalms take two to three hours aloud, a fast reader about one.
 */
export const MIN_ROUND_READING_MS = 60 * 60 * 1000;
/**
 * However many readers: identifiers cost nothing to make up, and Psalm 119
 * alone takes longer than this.
 */
export const MIN_ROUND_ELAPSED_MS = 5 * 60 * 1000;

const isDateLike = (value: unknown): value is { toMillis(): number } | Date =>
  value instanceof Date || typeof (value as { toMillis?: unknown } | null)?.toMillis === "function";

function millisOf(value: unknown): number | null {
  if (!isDateLike(value)) return null;
  return value instanceof Date ? value.getTime() : value.toMillis();
}

/**
 * Why a complete round cannot have been read, or null. Without a start date
 * there is nothing to say, and the round counts.
 */
export function implausibleRound(
  session: { reservations?: unknown; cycleStartedAt?: unknown },
  nowMs: number,
): string | null {
  const startedAt = millisOf(session.cycleStartedAt);
  if (startedAt === null) return null;
  const elapsed = nowMs - startedAt;
  const readers = roundParticipants(session.reservations);
  if (elapsed >= MIN_ROUND_ELAPSED_MS && elapsed * readers >= MIN_ROUND_READING_MS) return null;
  return `${readers} reader(s) in ${Math.round(elapsed / 60000)} min`;
}

/**
 * How many psalms one write may mark read, or lose. The app moves one at a
 * time, each in its own write.
 */
export const MAX_READS_PER_WRITE = 5;

/** The psalms read in a list of reservations. */
function readTexts(reservations: unknown): Set<string> {
  const texts = new Set<string>();
  if (!Array.isArray(reservations)) return texts;
  for (const r of reservations as RoundReservation[]) {
    if (r && r.isCompleted === true && typeof r.textStudyId === "string") texts.add(r.textStudyId);
  }
  return texts;
}

/**
 * Whether one write of the reservations did what no app does: mark many
 * psalms read, or make many read ones disappear.
 */
export function isMassRewrite(before: unknown, after: unknown): boolean {
  const had = readTexts(before);
  const has = readTexts(after);
  const gained = [...has].filter((text) => !had.has(text)).length;
  const lost = [...had].filter((text) => !has.has(text)).length;
  return gained > MAX_READS_PER_WRITE || lost > MAX_READS_PER_WRITE;
}

/** One booking a mass rewrite touched: what it was, and what it became. */
export interface RewrittenBooking {
  id: string;
  /** Its state before, null when the rewrite added it. */
  from: Record<string, unknown> | null;
  /** The mark of its state after (markOf), null when the rewrite removed it. */
  to: string | null;
  /** When the rewrite was written (the document's update time). */
  at: number;
}

/** The reservations at one moment, and when they were written. */
export interface RoundState {
  reservations: unknown;
  at: number;
}

/**
 * How much of the rewrites is remembered: a document holds 1 MiB, and one that
 * cannot be written would keep the rewrite from being undone.
 */
const MAX_REMEMBERED_BYTES = 600_000;

/**
 * What tells two states of a booking apart, in short. Not its expiry, which
 * the server sets on its own (withHoldExpiry). Taken on the bounded copy, so
 * that a booking and its copy have the same mark.
 */
export function markOf(r: RoundReservation): string {
  const { textStudyId, section, isCompleted, chosenById, chosenByGuestId, chosenByName } =
    copyOf(r);
  const state = [textStudyId, section, isCompleted === true, chosenById, chosenByGuestId];
  return createHash("sha256")
    .update(JSON.stringify([...state, chosenByName]))
    .digest("base64")
    .slice(0, 22);
}

/** The bookings by identifier: the app writes none without one. */
function bookingsById(reservations: unknown): Map<string, RoundReservation> {
  const bookings = new Map<string, RoundReservation>();
  if (!Array.isArray(reservations)) return bookings;
  for (const r of reservations as RoundReservation[]) {
    if (r && typeof r.id === "string" && r.id && !bookings.has(r.id)) bookings.set(r.id, r);
  }
  return bookings;
}

/**
 * What a mass rewrite changed. `remembered` are the bookings of the rewrites
 * before it: of two in a row, whose events may come in any order, the second
 * must not have its state of before, already rewritten, taken for good.
 */
export function rewrittenBookings(
  before: RoundState,
  after: RoundState,
  remembered: readonly RewrittenBooking[] = [],
): RewrittenBooking[] {
  const was = bookingsById(before.reservations);
  const is = bookingsById(after.reservations);
  const changed: RewrittenBooking[] = [];
  for (const id of new Set([...was.keys(), ...is.keys()])) {
    const old = was.get(id);
    const next = is.get(id);
    const to = next ? markOf(next) : null;
    if ((old ? markOf(old) : null) === to) continue;
    changed.push({ id, from: old ? copyOf(old) : null, to, at: after.at });
  }
  const latestFirst = [...remembered].sort((a, b) => b.at - a.at);
  const earlier = new Map<string, RewrittenBooking[]>();
  for (const rewrite of latestFirst) {
    earlier.set(rewrite.id, [...(earlier.get(rewrite.id) ?? []), rewrite]);
  }
  for (const booking of changed) {
    // From one rewrite back to the one before it, never forward.
    for (const rewrite of earlier.get(booking.id) ?? []) {
      const mark = booking.from ? markOf(booking.from) : null;
      if (rewrite.at <= before.at && rewrite.to === mark) booking.from = rewrite.from;
    }
  }
  return changed;
}

/** What to remember, the latest last, within what a document holds. */
export function rememberRewrites(
  remembered: readonly RewrittenBooking[],
  changed: readonly RewrittenBooking[],
): RewrittenBooking[] {
  const kept: RewrittenBooking[] = [];
  let bytes = 0;
  for (const booking of [...remembered, ...changed].reverse()) {
    bytes += Buffer.byteLength(JSON.stringify(booking)) + 100;
    if (bytes > MAX_REMEMBERED_BYTES) break;
    kept.push(booking);
  }
  return kept.reverse();
}

/**
 * The reservations without the mass rewrite, or null when nothing of it is
 * left. Only a booking still as the rewrite left it goes back: what anyone
 * did since stays, and undoing twice changes nothing.
 */
export function undoRewrite(
  current: unknown,
  changed: readonly RewrittenBooking[],
): unknown[] | null {
  const rewritten = new Map(changed.map((booking) => [booking.id, booking]));
  const now = bookingsById(current);
  const restored = new Set<unknown>();
  let undone = false;
  const next: RoundReservation[] = [];
  for (const [id, r] of now) {
    const booking = rewritten.get(id);
    if (!booking || booking.to !== markOf(r)) {
      next.push(r);
      continue;
    }
    undone = true;
    if (!booking.from) continue;
    next.push(booking.from);
    restored.add(booking.from);
  }
  for (const { id, from, to } of changed) {
    if (to !== null || !from || now.has(id)) continue;
    undone = true;
    next.push(from);
    restored.add(from);
  }
  if (!undone) return null;
  // A place given back as read is not free: whoever took it meanwhile leaves it.
  const readAgain = readTexts([...restored]);
  return next.filter(
    (r) => restored.has(r) || r.isCompleted === true || !readAgain.has(String(r.textStudyId)),
  );
}

/**
 * The chain's places worth keeping in a copy: one reservation per psalm, the
 * read one first. Bounded, whatever was pushed into the array: a copy too
 * heavy to be written would keep the round from closing.
 */
export function roundReservations(reservations: unknown, slotCount: unknown): RoundReservation[] {
  if (!Array.isArray(reservations) || typeof slotCount !== "number") return [];
  const byText = new Map<string, RoundReservation>();
  for (const r of reservations as RoundReservation[]) {
    if (!r || !isChainSlot(r.textStudyId, slotCount)) continue;
    const kept = byText.get(r.textStudyId);
    if (!kept || (kept.isCompleted !== true && r.isCompleted === true))
      byText.set(r.textStudyId, r);
  }
  return [...byText.values()].map(copyOf);
}

/** The fields of a booking the app writes, bounded. */
function copyOf(r: RoundReservation): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  for (const key of COPIED_FIELDS) {
    const value = (r as Record<string, unknown>)[key];
    if (typeof value === "boolean" || typeof value === "number") copy[key] = value;
    else if (typeof value === "string") copy[key] = value.slice(0, 200);
  }
  return copy;
}

const COPIED_FIELDS = [
  "id",
  "textStudyId",
  "section",
  "chosenById",
  "chosenByGuestId",
  "chosenByName",
  "isCompleted",
  "createdAt",
  "expiresAt",
];

/** The counters a copy carries, so that restoring it brings them back too. */
export const ROUND_COUNTERS = [
  "cycle",
  "completedCycles",
  "cycleStartedAt",
  "lastCycleStartedAt",
  "lastCycleEndedAt",
  "lastCycleParticipants",
] as const;

export function roundCounters(session: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    ROUND_COUNTERS.filter((key) => session[key] !== undefined).map((key) => [key, session[key]]),
  );
}
