/**
 * Compares the bookings of a session's `reservations` list, which any reader
 * may write, with the documents the rules only let their holder write
 * (docs/chaines-reservations.md). Pure: `bookingGuard.ts` reads and writes.
 */

/** Who made a write, as far as Firestore says. */
export interface Writer {
  /** The functions, the admin commands, the owner editing the session. */
  isTrusted: boolean;
  /** Firestore states that nobody was signed in. */
  isAnonymous: boolean;
  /** The account, when it is told; never relied on to condemn a write. */
  uid: string | null;
}

export type Booking = Record<string, unknown> & { id: string };
type Fields = Record<string, unknown>;

/** What becomes of a booking that a write changed. */
export type Verdict =
  /** The document says the same, or there is nothing to compare with. */
  | { kind: "agreed" | "unbacked" | "unclear" }
  /** The writer may: the document follows the list (null: it goes). */
  | { kind: "followed"; document: Fields | null }
  /**
   * The writer may not: the list goes back to this (null: out of the list).
   * `planted`: they also made a document for somebody else's booking, to drop.
   */
  | { kind: "refused"; entry: Booking | null; planted?: true };

const FIELDS = [
  "id",
  "textStudyId",
  "section",
  "chosenById",
  "chosenByGuestId",
  "chosenByName",
  "isCompleted",
  "createdAt",
  "expiresAt",
] as const;

/** A guest identifier that only its secret writes (guestProofs, firestore.rules). */
const PROVEN_GUEST = /^guest-[0-9a-f]{64}$/;
/** The day reads of Nichmat 40 carry nobody: they go with their place. */
const DAY_READ = /^686\/\d{1,2}$/;

/** The fields of a document for this entry (bookingDocument, in the app). */
export function documentOf(entry: Fields): Fields {
  return Object.fromEntries(
    FIELDS.filter((key) => entry[key] !== undefined && entry[key] !== null)
      .filter((key) => key !== "chosenByGuestId" || !entry.chosenById)
      .map((key) => [key, entry[key]]),
  );
}

/** Whether two states are one: both absent, or the same fields. */
export function sameBooking(a: Fields | null | undefined, b: Fields | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  const left = documentOf(a);
  const right = documentOf(b);
  return FIELDS.every((key) => left[key] === right[key]);
}

export function bookingsById(reservations: unknown): Map<string, Booking> {
  const bookings = new Map<string, Booking>();
  if (!Array.isArray(reservations)) return bookings;
  for (const r of reservations as (Booking | null)[]) {
    if (!r || typeof r.id !== "string" || !r.id || r.id.includes("/")) continue;
    if (typeof r.textStudyId !== "string" || DAY_READ.test(r.textStudyId)) continue;
    if (!bookings.has(r.id)) bookings.set(r.id, r);
  }
  return bookings;
}

/** The identifiers a list carries twice, which no app writes. */
function repeatedIds(reservations: unknown): Set<string> {
  const seen = new Set<unknown>();
  const repeated = new Set<string>();
  for (const r of Array.isArray(reservations) ? (reservations as (Booking | null)[]) : []) {
    if (r && seen.has(r.id)) repeated.add(r.id);
    seen.add(r?.id);
  }
  return repeated;
}

/** The bookings a write added, changed, removed or repeated. */
export function changedIds(before: unknown, after: unknown): string[] {
  const was = bookingsById(before);
  const is = bookingsById(after);
  const repeated = repeatedIds(after);
  return [...new Set([...was.keys(), ...is.keys()])].filter(
    (id) => repeated.has(id) || !sameBooking(was.get(id), is.get(id)),
  );
}

/** Who holds a booking: an account, or else a guest. */
const holderOf = (b: Fields | undefined): unknown => b && (b.chosenById || b.chosenByGuestId);
const isProvenGuest = (b: Fields | undefined): boolean =>
  !!b && !b.chosenById && PROVEN_GUEST.test(String(b.chosenByGuestId));

/**
 * Whether a write changed something else than the bookings. The rules keep the
 * readers to the bookings alone (onlyReservationsChanged): such a write comes
 * from the server, the admin or the owner of the chain.
 */
export function changedMoreThanBookings(before: Fields, after: Fields): boolean {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].some(
    (key) => key !== "reservations" && JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
}

/** A draw nobody read in time: anyone may take its place. */
function isAbandoned(document: Fields, now: number): boolean {
  if (document.isCompleted === true || typeof document.expiresAt !== "string") return false;
  return new Date(document.expiresAt).getTime() < now;
}

/**
 * What to do with one booking. A write is refused only when it is certain that
 * its holder did not make it: they would have written the document too, or
 * Firestore states that nobody was signed in. Anything less is "unclear", and
 * stays.
 */
export function judge(
  id: string,
  states: { before?: Booking; after?: Booking; document?: Fields },
  writer: Writer,
  ownerId: unknown,
  now: number,
): Verdict {
  const { before, after, document } = states;
  const holder = (document ?? before ?? after)?.chosenById;
  const byHolder = writer.uid !== null && (writer.uid === holder || writer.uid === ownerId);
  const mayWrite = writer.isTrusted || byHolder;

  // An account's booking handed to a guest of the app, or a second booking
  // under the same identifier: no app does either.
  const isMoved = !!before && holderOf(document) !== holderOf(before);
  const isTaken = !!before?.chosenById && isProvenGuest(after);
  const isRepeated = !!document && isMoved && sameBooking(before, after);
  if (!mayWrite && before && (isTaken || isRepeated)) {
    return { kind: "refused", entry: before, ...(isMoved && { planted: true as const }) };
  }
  // Both gone tells nothing by itself: there may never have been a document.
  if ((document || !before) && sameBooking(after, document)) return { kind: "agreed" };
  if (mayWrite) {
    // A guest of an older app has no document to keep up.
    if (!document && !(byHolder && after?.chosenById)) return { kind: "unbacked" };
    return { kind: "followed", document: after ? documentOf(after) : null };
  }

  if (document) {
    // An abandoned draw is anyone's to remove, and the booking of a guest
    // without a secret (an older app's, or one the owner signed up) may be
    // changed by that guest, whom nothing tells from another.
    const isAnyones =
      (!after && isAbandoned(document, now)) || (!document.chosenById && !isProvenGuest(document));
    if (isAnyones) return { kind: "followed", document: after ? documentOf(after) : null };
    if (isProvenGuest(document) || writer.isAnonymous) {
      return { kind: "refused", entry: { ...document, id } };
    }
    return { kind: "unclear" };
  }
  // No document: an older app, and its account when one holds the booking.
  if (!holder || (!after && before && isAbandoned(before, now))) return { kind: "unbacked" };
  return writer.isAnonymous ? { kind: "refused", entry: before ?? null } : { kind: "unclear" };
}

/** A refused booking: what the list goes back to. */
export type Refusal = Extract<Verdict, { kind: "refused" }>;

/**
 * The list once the refused bookings are put back, or null when nothing is
 * left to do. One that moved again since is left to its own event. A removed
 * one comes back at the head, where the screens find it first, even when its
 * place was taken: removing it and booking over it takes a single write.
 */
export function restoreList(
  current: unknown,
  after: unknown,
  refused: ReadonlyMap<string, Refusal>,
): unknown[] | null {
  if (!Array.isArray(current)) return null;
  const now = bookingsById(current);
  const written = bookingsById(after);
  const todo = new Map(
    [...refused]
      .filter(([id, { planted }]) => planted || sameBooking(now.get(id), written.get(id)))
      .map(([id, { entry }]) => [id, entry]),
  );
  let changed = false;
  const next = (current as (Booking | null)[]).flatMap((r) => {
    if (!r || !todo.has(r.id)) return [r];
    changed = true;
    const entry = todo.get(r.id);
    // The first one gives its place back, a repeated one goes.
    return entry && now.get(r.id) === r ? [entry] : [];
  });
  const removed = [...todo].flatMap(([id, entry]) => (entry && !now.has(id) ? [entry] : []));
  return changed || removed.length > 0 ? [...removed, ...next] : null;
}
