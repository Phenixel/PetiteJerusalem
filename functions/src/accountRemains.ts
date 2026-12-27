/**
 * What becomes of the bookings of an account that no longer exists. Pure: the
 * rule only, applied by accountCleanup.ts.
 */

import { placeHeld, placeOfDayRead } from "./nichmatPlaces";

/** Who left: `email` only when the account had proved it was theirs. */
export interface DepartedAccount {
  uid: string;
  email: string | null;
  /** The guest identifiers they booked under in this chain, found by their email. */
  guestIds?: ReadonlySet<string>;
}

interface Booking {
  chosenById?: unknown;
  chosenByGuestId?: unknown;
  chosenByName?: unknown;
  isCompleted?: unknown;
}

/**
 * A booking of theirs carries their uid; or, made as a guest, one of their
 * guest identifiers, which was their email itself in the older versions.
 */
export function isTheirs(booking: Booking, { uid, email, guestIds }: DepartedAccount): boolean {
  if (booking.chosenById) return booking.chosenById === uid;
  const guest = booking.chosenByGuestId;
  if (typeof guest !== "string") return false;
  return (!!email && guest.trim().toLowerCase() === email) || !!guestIds?.has(guest);
}

/**
 * The bookings of a chain without that person, or null when they had none.
 *
 * - What they read stays read: the chain is other people's too, and it would
 *   lose a psalm said. It is no longer anyone's: no uid, no name, and
 *   `reader`, a random identifier that only keeps the count of readers right.
 * - What they had booked and not read becomes free again: nobody would come
 *   and read it, and the chain would wait for it.
 * - A place of a Nichmat 40 chain is never "read": it becomes free, and takes
 *   its day reads with it. They carry no identity, and whoever takes the place
 *   next would inherit them (the app does the same, `deleteReservations`).
 */
export function withoutAccount(
  reservations: unknown,
  account: DepartedAccount,
  reader: string,
): unknown[] | null {
  if (!Array.isArray(reservations)) return null;
  let changed = false;
  const freed = new Set<number>();
  const next: unknown[] = [];
  for (const entry of reservations as unknown[]) {
    const booking = entry as Booking | null;
    if (!booking || typeof booking !== "object" || !isTheirs(booking, account)) {
      next.push(entry);
      continue;
    }
    changed = true;
    const place = placeHeld(booking);
    if (place !== null) {
      freed.add(place);
      continue;
    }
    if (booking.isCompleted !== true) continue;
    const kept = { ...booking, chosenByGuestId: reader };
    delete kept.chosenById;
    delete kept.chosenByName;
    next.push(kept);
  }
  if (!changed) return null;
  // Two entries can share a place: it stays taken by the other one.
  for (const entry of next) freed.delete(placeHeld(entry) ?? 0);
  return next.filter((entry) => !freed.has(placeOfDayRead(entry) ?? 0));
}

/**
 * What the perpetual chain's guard remembers of the rewrites it undid
 * (`from`: a booking as it was), without that person's bookings, or null when
 * there were none: undoing a later rewrite would bring their name back.
 */
export function rewritesWithoutAccount(
  rewrites: unknown,
  account: DepartedAccount,
): unknown[] | null {
  if (!Array.isArray(rewrites)) return null;
  const kept = rewrites.filter((rewrite: { from?: Booking | null } | null) => {
    return !rewrite?.from || !isTheirs(rewrite.from, account);
  });
  return kept.length < rewrites.length ? kept : null;
}
