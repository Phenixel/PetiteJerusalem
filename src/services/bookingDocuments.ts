import { doc, serverTimestamp, type Transaction } from "firebase/firestore";
import { auth } from "../firebase/core";
import { db } from "../firebase/firestore";
import type { ReservationRecord } from "../models/models";
import { guestService } from "./guestService";
import { dayOfRecord } from "./nichmatChain";

/**
 * One document per booking, `sessions/{id}/reservations/{bookingId}`
 * (docs/chaines-reservations.md). The rules see who holds it, which they
 * cannot see in the `reservations` array that every released app still reads
 * and writes. Both are written in one transaction; the array stays what the
 * app reads, and the documents are what the server compares it with
 * (functions/src/bookingGuard.ts).
 */

/** The fields of a booking the rules know (validBooking, firestore.rules). */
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
] as const satisfies readonly (keyof ReservationRecord)[];

/** The document of a booking: its fields, without the empty ones. */
export function bookingDocument(record: ReservationRecord): ReservationRecord {
  const fields = FIELDS.filter((key) => record[key] !== undefined && record[key] !== null)
    // An account answers for the booking: the guest identifier is a leftover.
    .filter((key) => key !== "chosenByGuestId" || !record.chosenById)
    .map((key) => [key, record[key]]);
  return Object.fromEntries(fields) as unknown as ReservationRecord;
}

/**
 * Proves, in the commit that writes for a guest, that this device drew the
 * identifier: the rules check the secret against it. Nobody reads the proof,
 * and it goes away on its own (TTL on `expiresAt`).
 */
export function proveGuest(transaction: Transaction, guestId: string): void {
  const secret = guestService.secretOf(guestId);
  if (secret === null) return;
  transaction.set(doc(db, "guestProofs", guestId), { secret, expiresAt: serverTimestamp() });
}

/** The bookings a write changed: before and after, one of them missing at times. */
function changedBookings(
  before: readonly ReservationRecord[],
  after: readonly ReservationRecord[],
): { id: string; from?: ReservationRecord; to?: ReservationRecord }[] {
  const was = new Map(before.map((r) => [r.id, r]));
  const is = new Map(after.map((r) => [r.id, r]));
  const mark = (r?: ReservationRecord) => r && JSON.stringify(bookingDocument(r));
  return [...new Set([...was.keys(), ...is.keys()])]
    .map((id) => ({ id, from: was.get(id), to: is.get(id) }))
    .filter(({ from, to }) => mark(from) !== mark(to));
}

/**
 * Writes the documents of the bookings this write changed, as far as this
 * device can answer for them: its account's, its guest's, those a verified
 * email gives it (`claimed`), or all of them for the owner of the chain. The
 * others have no document of ours to write: a booking by an older version of
 * the app, an abandoned draw removed in passing (the server follows it).
 *
 * Returns the list to write: the rules want the entry and its document alike.
 */
export function writeBookingDocuments(
  transaction: Transaction,
  session: { id: string; ownerId: string },
  before: readonly ReservationRecord[],
  after: readonly ReservationRecord[],
  claimed: ReadonlySet<string> = new Set(),
): ReservationRecord[] {
  const uid = auth.currentUser?.uid;
  const ownsChain = uid !== undefined && uid === session.ownerId;
  const answersFor = (r: ReservationRecord | undefined): boolean => {
    if (!r || ownsChain) return true;
    if (r.chosenById) return r.chosenById === uid;
    const guestId = r.chosenByGuestId;
    return !!guestId && (guestService.secretOf(guestId) !== null || claimed.has(guestId));
  };
  // A Nichmat day read carries no identity: it goes with its place.
  const ours = changedBookings(before, after).filter(
    ({ from, to }) => dayOfRecord((to ?? from)!) === null && answersFor(from) && answersFor(to),
  );

  const written = new Map<string, ReservationRecord>();
  for (const { id, to } of ours) {
    const ref = doc(db, "sessions", session.id, "reservations", id);
    if (!to) {
      transaction.delete(ref);
      continue;
    }
    const entry = bookingDocument(to);
    written.set(id, entry);
    transaction.set(ref, entry);
  }
  if (!ownsChain) {
    const guests = ours
      .flatMap(({ from, to }) => [from, to])
      .map((r) => (r && !r.chosenById ? r.chosenByGuestId : undefined));
    for (const guestId of new Set(guests)) if (guestId) proveGuest(transaction, guestId);
  }
  return after.map((r) => written.get(r.id) ?? r);
}
