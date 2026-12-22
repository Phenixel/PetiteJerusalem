/**
 * Holds the `reservations` list of a session to the documents of its bookings
 * (docs/chaines-reservations.md, "One document per booking"). The apps already
 * installed write the list alone, so the rules cannot close it; this function
 * looks at each change once it is made.
 *
 * `BOOKING_GUARD`, in functions/.env.<project>:
 *  - `log` (the default) keeps the documents up to date and says in the logs
 *    what it would put back;
 *  - `repair` puts it back.
 *
 * `repair` waits until the logs have shown how Firestore names the account
 * behind a write: Google does not document it, and an older app's own change
 * must never pass for somebody else's.
 */
import { onDocumentUpdatedWithAuthContext } from "firebase-functions/v2/firestore";
import { logger } from "firebase-functions/v2";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import {
  bookingsById,
  changedIds,
  changedMoreThanBookings,
  judge,
  restoreList,
  type Refusal,
  type Verdict,
  type Writer,
} from "./bookingRecords";

/** How many bookings one transaction looks at: a write may change thousands. */
const CHUNK = 200;

export const onSessionBookingsChanged = onDocumentUpdatedWithAuthContext(
  "sessions/{sessionId}",
  async (event) => {
    const change = event.data;
    if (!change) return;
    const { before, after } = change;
    const ids = changedIds(before.data()?.reservations, after.data()?.reservations);
    if (ids.length === 0) return;

    const writer: Writer = {
      // Every write of the server to a list of bookings also stamps
      // `updatedAt`: what Firestore says of the writer comes second.
      isTrusted:
        changedMoreThanBookings(before.data() ?? {}, after.data() ?? {}) ||
        event.authType === "service_account" ||
        event.authType === "system",
      isAnonymous: event.authType === "unauthenticated",
      uid: event.authId || null,
    };
    const repairs = process.env.BOOKING_GUARD === "repair";
    const counts: Partial<Record<Verdict["kind"], number>> = {};
    let restored = 0;
    for (let i = 0; i < ids.length; i += CHUNK) {
      const outcome = await holdToDocuments(ids.slice(i, i + CHUNK));
      for (const kind of outcome.kinds) counts[kind] = (counts[kind] ?? 0) + 1;
      restored += outcome.restored;
    }

    // Never the identifier itself: only whether it is the one of the booking.
    const held = bookingsById(after.data()?.reservations);
    const accounts = ids.map((id) => held.get(id)?.chosenById).filter(Boolean);
    const facts = {
      session: event.params.sessionId,
      authType: event.authType,
      namesAnAccount: writer.uid !== null,
      namesTheHolder: accounts.length > 0 && accounts.every((uid) => uid === writer.uid),
      heldByAccount: accounts.length,
      restored,
      ...counts,
    };
    if (counts.refused) logger.warn("[bookings] changed by someone else", facts);
    else logger.info("[bookings] changed", facts);

    /** Judges some of the changed bookings, against the state of now. */
    function holdToDocuments(chunk: string[]) {
      return getFirestore().runTransaction(async (transaction) => {
        const refs = chunk.map((id) => after.ref.collection("reservations").doc(id));
        const [session, ...documents] = await transaction.getAll(after.ref, ...refs);
        const data = session.data();
        const was = bookingsById(before.data()?.reservations);
        const is = bookingsById(after.data()?.reservations);
        const refused = new Map<string, Refusal>();
        const kinds: Verdict["kind"][] = [];
        documents.forEach((document, i) => {
          // Written since, with a later change: that one has its own event.
          // An event may also come twice, or late.
          const isLater =
            document.updateTime !== undefined &&
            after.updateTime !== undefined &&
            document.updateTime > after.updateTime;
          if (!data || isLater) return;
          const id = chunk[i];
          const verdict = judge(
            id,
            { before: was.get(id), after: is.get(id), document: document.data() },
            writer,
            data.personId,
            Date.now(),
          );
          kinds.push(verdict.kind);
          if (verdict.kind === "refused") {
            refused.set(id, verdict);
            if (verdict.planted) transaction.delete(document.ref);
          }
          if (verdict.kind !== "followed") return;
          if (verdict.document) transaction.set(document.ref, verdict.document);
          else transaction.delete(document.ref);
        });
        const list =
          repairs && refused.size > 0
            ? restoreList(data?.reservations, after.data()?.reservations, refused)
            : null;
        if (list) {
          transaction.update(after.ref, {
            reservations: list,
            // Tells this guard, and the perpetual chain's, that it is no reader.
            updatedAt: Timestamp.now(),
          });
        }
        return { kinds, restored: list ? refused.size : 0 };
      });
    }
  },
);
