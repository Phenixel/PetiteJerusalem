/**
 * Takes the guests' emails out of a session's public document
 * (docs/chaines-reservations.md): the bookings made by older versions of the
 * app carry the email typed as their guest identifier. Each becomes a random
 * identifier, and the email goes to a contact only the chain's owner reads.
 *
 * Pure: `session:emails-invites` (scripts/admin.mjs) reads and writes.
 */

/** The identifiers the app draws: `guest-` and a uuid, or the hash of a secret. */
const RANDOM_GUEST_ID = /^guest-([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{64})$/i;

/** What the cleanup of a deleted account leaves on its bookings. */
const DELETED_ACCOUNT_ID = /^deleted-[\w-]+$/i;

/** Whether a guest identifier is something a person typed. */
export function isTypedGuestId(value) {
  return (
    typeof value === "string" &&
    value !== "" &&
    !RANDOM_GUEST_ID.test(value) &&
    !DELETED_ACCOUNT_ID.test(value)
  );
}

/**
 * The bookings of a session once cleaned, and the contacts to create; null
 * when there is nothing to clean. `contacts` are those the session already
 * has, oldest first: the same email keeps its identifier.
 *
 * @param {unknown} reservations
 * @param {{ guestId: string, email: string }[]} contacts
 * @param {() => string} newGuestId
 */
export function cleanGuestEmails(reservations, contacts, newGuestId) {
  if (!Array.isArray(reservations)) return null;
  const idByEmail = new Map();
  for (const { guestId, email } of contacts) {
    if (!idByEmail.has(email)) idByEmail.set(email, guestId);
  }
  const created = [];
  let cleaned = 0;
  const next = reservations.map((r) => {
    if (r === null || typeof r !== "object" || !isTypedGuestId(r.chosenByGuestId)) return r;
    cleaned++;
    const { chosenByGuestId, ...rest } = r;
    // An account answers for this one: the guest identifier is a leftover.
    if (rest.chosenById) return rest;
    const email = chosenByGuestId.trim().toLowerCase().slice(0, 254);
    let guestId = idByEmail.get(email);
    if (!guestId) {
      guestId = newGuestId();
      idByEmail.set(email, guestId);
      created.push({ guestId, email });
    }
    return { ...rest, chosenByGuestId: guestId };
  });
  return cleaned === 0 ? null : { reservations: next, contacts: created, cleaned };
}
