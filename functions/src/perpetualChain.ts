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
  type DocumentSnapshot,
  type Firestore,
} from "firebase-admin/firestore";
import {
  implausibleRound,
  isMassRewrite,
  isRoundComplete,
  nextRound,
  rememberRewrites,
  rewrittenBookings,
  roundCounters,
  roundParticipants,
  roundReservations,
  undoRewrite,
  withHoldExpiry,
  type RewrittenBooking,
  type RoundState,
} from "./perpetualRound";

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long a copy is kept (TTL on `expiresAt`, firestore.indexes.json). */
const CLOSED_COPY_DAYS = 90;
const HOURLY_COPY_DAYS = 14;
/**
 * A complete round is looked at again after this long, before it closes: the
 * event of a rewrite that filled it may still be on its way.
 */
const SETTLE_MS = 4000;
const settled = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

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

/** The reservations of a version of the session, dated to the microsecond. */
function roundState(version: DocumentSnapshot): RoundState {
  const time = version.updateTime;
  return {
    reservations: version.data()?.reservations,
    at: time ? time.seconds * 1e6 + Math.floor(time.nanoseconds / 1000) : 0,
  };
}

/** Puts back what a mass rewrite changed. False when nothing of it is left. */
function undoMassRewrite(
  db: Firestore,
  before: DocumentSnapshot,
  after: DocumentSnapshot,
): Promise<boolean> {
  const { ref } = after;
  const journalRef = db.collection("perpetualRounds").doc(`${ref.id}-rewrites`);
  return db.runTransaction(async (transaction) => {
    const [snap, journal] = await Promise.all([transaction.get(ref), transaction.get(journalRef)]);
    const current = snap.data();
    // Another round since: what was written then is gone.
    if (!current || current.cycle !== after.data()?.cycle) return false;
    const remembered = (journal.data()?.rewrites ?? []) as RewrittenBooking[];
    const changed = rewrittenBookings(roundState(before), roundState(after), remembered);
    const now = Timestamp.now();
    transaction.set(journalRef, {
      sessionId: ref.id,
      expiresAt: Timestamp.fromMillis(now.toMillis() + DAY_MS),
      rewrites: rememberRewrites(remembered, changed),
    });
    const reservations = undoRewrite(current.reservations, changed);
    if (reservations) transaction.update(ref, { reservations, updatedAt: now });
    return reservations !== null;
  });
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
      const undone = await undoMassRewrite(db, event.data!.before, after);
      logger.warn(
        `[perpetual] session ${sessionId}: a write rewrote many psalms, ` +
          (undone ? "undone" : "nothing left to undo"),
      );
      return;
    }

    if (
      !isRoundComplete(data.reservations, data.slotCount) &&
      withHoldExpiry(data.reservations, new Date()) === null
    ) {
      return;
    }

    if (isRoundComplete(data.reservations, data.slotCount)) await settled();
    const closedAt = await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(after.ref);
      const current = snap.data();
      if (!current || current.perpetual !== true) return null;
      if (!isRoundComplete(current.reservations, current.slotCount)) {
        // Le tour continue : les places réservées sans échéance en reçoivent
        // une. Rien d'autre ne change, et un second passage n'a plus rien à
        // poser : cette écriture ne se relance pas elle-même.
        const held = withHoldExpiry(current.reservations, new Date());
        if (held) {
          transaction.update(after.ref, { reservations: held, updatedAt: Timestamp.now() });
        }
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
