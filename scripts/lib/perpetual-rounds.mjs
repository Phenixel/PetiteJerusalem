/**
 * The copies of the perpetual chain's rounds (`perpetualRounds`, written by
 * functions/src/perpetualChain.ts), as chaine:tours and chaine:restaurer read
 * them. Pure.
 */

/** Who holds a reservation: an account, a guest, or nobody known. */
export function readerKey(reservation) {
  if (reservation?.chosenById) return `user:${reservation.chosenById}`;
  if (reservation?.chosenByGuestId) return `guest:${reservation.chosenByGuestId}`;
  return "inconnu";
}

/** The readers of a round, the busiest first. */
export function roundReaders(reservations) {
  const byKey = new Map();
  for (const r of Array.isArray(reservations) ? reservations : []) {
    if (!r) continue;
    const key = readerKey(r);
    const reader = byKey.get(key) ?? { key, name: "", held: 0, read: 0 };
    if (!reader.name && typeof r.chosenByName === "string") reader.name = r.chosenByName;
    reader.held++;
    if (r.isCompleted === true) reader.read++;
    byKey.set(key, reader);
  }
  return [...byKey.values()].sort((a, b) => b.read - a.read || b.held - a.held);
}

/** A copy's reservations, less those of the readers left out. */
export function roundToRestore(reservations, without) {
  const out = new Set(without);
  return (Array.isArray(reservations) ? reservations : []).filter(
    (r) => r && !out.has(readerKey(r)),
  );
}
