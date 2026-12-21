/**
 * La chaîne perpétuelle de Tehilim (voir docs/chaine-perpetuelle.md) : dès que
 * la dernière place d'un tour est marquée lue, la session repart à zéro et son
 * compteur avance d'un tour. D'ici là, chaque place réservée à la main reçoit
 * une échéance : personne ne possède la chaîne pour libérer une place oubliée.
 *
 * Le trigger tourne avec le SDK admin : les règles Firestore ne laissent
 * personne d'autre vider les réservations d'une chaîne ni toucher à son
 * compteur. Il se déclenche sur toutes les sessions, mais sort aussitôt de
 * celles qui ne sont pas perpétuelles ; et c'est une transaction qui décide,
 * pour qu'un second déclenchement (sa propre écriture, une relance) ne compte
 * jamais deux fois le même tour.
 *
 * It also guards the round, since the rules cannot see inside the
 * reservations: a write no app makes is undone, a round nobody can have read
 * is not counted, and private copies (`perpetualRounds`, no rule opens them)
 * let the team put a round back (`chaine:restaurer`).
 */
import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { logger } from "firebase-functions/v2";
import {
  getFirestore,
  Timestamp,
  type DocumentData,
  type DocumentReference,
  type Firestore,
} from "firebase-admin/firestore";
import {
  implausibleRound,
  isMassRewrite,
  isRoundComplete,
  nextRound,
  roundCounters,
  roundParticipants,
  roundReservations,
  undoRewrite,
  withHoldExpiry,
} from "./perpetualRound";

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long a copy is kept (TTL on `expiresAt`, firestore.indexes.json). */
const CLOSED_COPY_DAYS = 90;
const HOURLY_COPY_DAYS = 14;

/** What is kept of a round. `kind` says why the copy was made. */
function roundCopy(
  sessionId: string,
  session: DocumentData,
  kind: "hourly" | "closed" | "discarded",
  now: Timestamp,
): DocumentData {
  const days = kind === "hourly" ? HOURLY_COPY_DAYS : CLOSED_COPY_DAYS;
  const reservations = roundReservations(session.reservations, session.slotCount);
  return {
    sessionId,
    kind,
    savedAt: now,
    expiresAt: Timestamp.fromMillis(now.toMillis() + days * DAY_MS),
    counters: roundCounters(session),
    readers: roundParticipants(reservations),
    read: reservations.filter((r) => r.isCompleted === true).length,
    reservations,
  };
}

/** The state of the chain, once an hour: what a round is put back from. */
async function keepHourlyCopy(
  db: Firestore,
  sessionId: string,
  session: DocumentData,
): Promise<void> {
  if (!Array.isArray(session.reservations) || session.reservations.length === 0) return;
  const now = Timestamp.now();
  const hour = now.toDate().toISOString().slice(0, 13);
  try {
    // `create` fails when this hour already has its copy: one write, no read.
    await db
      .collection("perpetualRounds")
      .doc(`${sessionId}-${hour}`)
      .create(roundCopy(sessionId, session, "hourly", now));
  } catch (error) {
    if ((error as { code?: unknown }).code !== 6) {
      logger.warn(`[perpetual] hourly copy of ${sessionId} not written`, error);
    }
  }
}

/** The emails guests left for a round that is over have no use any more. */
async function dropGuestContacts(ref: DocumentReference, before: Timestamp): Promise<void> {
  const db = getFirestore();
  const contacts = await ref.collection("guestContacts").where("createdAt", "<", before).get();
  const writer = db.bulkWriter();
  contacts.docs.forEach((doc) => void writer.delete(doc.ref));
  await writer.close();
}

export const onPerpetualSessionUpdated = onDocumentUpdated(
  "sessions/{sessionId}",
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after;
    const data = after?.data();
    if (!after || !before || data?.perpetual !== true) return;
    const { sessionId } = event.params;
    const db = getFirestore();

    // Readers only ever write `reservations`; the server and the admin's
    // commands also stamp `updatedAt`, and are free to rewrite the list.
    const byReader = JSON.stringify(before.updatedAt) === JSON.stringify(data.updatedAt);
    if (byReader) await keepHourlyCopy(db, sessionId, before);
    if (byReader && isMassRewrite(before.reservations, data.reservations)) {
      await db.runTransaction(async (transaction) => {
        const current = (await transaction.get(after.ref)).data();
        // Another round since: what was written then is gone.
        if (!current || current.cycle !== data.cycle) return;
        transaction.update(after.ref, {
          reservations: undoRewrite(before.reservations, data.reservations, current.reservations),
          updatedAt: Timestamp.now(),
        });
      });
      logger.warn(`[perpetual] session ${sessionId}: a write rewriting many psalms was undone`);
      return;
    }

    if (
      !isRoundComplete(data.reservations, data.slotCount) &&
      withHoldExpiry(data.reservations, new Date()) === null
    ) {
      return;
    }

    const closedAt = await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(after.ref);
      const current = snap.data();
      if (!current || current.perpetual !== true) return null;
      if (!isRoundComplete(current.reservations, current.slotCount)) {
        // Le tour continue : les places réservées sans échéance en reçoivent
        // une. Rien d'autre ne change, et un second passage n'a plus rien à
        // poser : cette écriture ne se relance pas elle-même.
        const held = withHoldExpiry(current.reservations, new Date());
        if (held) transaction.update(after.ref, { reservations: held });
        return null;
      }

      const now = Timestamp.now();
      const implausible = implausibleRound(current, now.toMillis());
      const copy = db.collection("perpetualRounds").doc(`${sessionId}-${now.toMillis()}`);
      transaction.set(
        copy,
        roundCopy(sessionId, current, implausible ? "discarded" : "closed", now),
      );
      if (implausible) {
        // Emptied all the same: a chain left full would stop everyone.
        transaction.update(after.ref, { reservations: [], cycleStartedAt: now, updatedAt: now });
        logger.warn(
          `[perpetual] session ${sessionId}: round ${current.cycle} not counted ` +
            `(${implausible}), copy ${copy.id}`,
        );
        return now;
      }
      const update = nextRound<Timestamp>(current, now);
      transaction.update(after.ref, { ...update });
      logger.info(
        `[perpetual] session ${sessionId} : tour ${update.cycle - 1} terminé ` +
          `(${update.lastCycleParticipants} lecteurs), le tour ${update.cycle} commence, ` +
          `copie ${copy.id}`,
      );
      return now;
    });
    if (closedAt) await dropGuestContacts(after.ref, closedAt);
  },
);
