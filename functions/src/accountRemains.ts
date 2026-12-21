/**
 * What becomes of the bookings of an account that no longer exists. Pure: the
 * rule only, applied by accountCleanup.ts.
 */

/** Who left: `email` only when the account had proved it was theirs. */
export interface DepartedAccount {
  uid: string;
  email: string | null;
}

interface Booking {
  chosenById?: unknown;
  chosenByGuestId?: unknown;
  chosenByName?: unknown;
  isCompleted?: unknown;
}

/**
 * A booking of theirs carries their uid, or, made as a guest with an older
 * version of the app, their email in place of a guest identifier.
 */
function isTheirs(booking: Booking, { uid, email }: DepartedAccount): boolean {
  if (booking.chosenById === uid) return true;
  return (
    !!email &&
    typeof booking.chosenByGuestId === "string" &&
    booking.chosenByGuestId.trim().toLowerCase() === email
  );
}

/**
 * The bookings of a chain without that person, or null when they had none.
 *
 * - What they read stays read: the chain is other people's too, and it would
 *   lose a psalm said. It is no longer anyone's: no uid, no name, and
 *   `reader`, a random identifier that only keeps the count of readers right.
 * - What they had booked and not read becomes free again: nobody would come
 *   and read it, and the chain would wait for it.
 */
export function withoutAccount(
  reservations: unknown,
  account: DepartedAccount,
  reader: string,
): unknown[] | null {
  if (!Array.isArray(reservations)) return null;
  let changed = false;
  const next: unknown[] = [];
  for (const entry of reservations as unknown[]) {
    const booking = entry as Booking | null;
    if (!booking || typeof booking !== "object" || !isTheirs(booking, account)) {
      next.push(entry);
      continue;
    }
    changed = true;
    if (booking.isCompleted !== true) continue;
    const kept = { ...booking, chosenByGuestId: reader };
    delete kept.chosenById;
    delete kept.chosenByName;
    next.push(kept);
  }
  return changed ? next : null;
}
