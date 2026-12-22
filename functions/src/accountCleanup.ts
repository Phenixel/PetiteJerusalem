/**
 * What a deleted account leaves behind (docs/moderation.md, "Deleting an
 * account"). The app erases most of it itself just before deleting the
 * account (authService.deleteAccount), but as best it can: a lost connection,
 * an older version, or an account deleted from the Firebase console leave
 * everything in place. This trigger does it all again, on the server.
 *
 * Erased: the preferences (notification tokens, bookmarks, positions), Mon
 * parcours, the messages to the team, the prayer names, the emails left when
 * booking as a guest, the reminder's schedule, the assistants connected.
 *
 * Kept, without the person: the chains they created, since others read in
 * them (no more owner, no more name: only the admin can manage them), what
 * they read in a chain (accountRemains.ts), and the reports they sent.
 *
 * The event may come more than once, and a failure asks for another: every
 * step can run again. No name nor address goes to the logs.
 *
 * It is done a second time a little later (finishAccountDeletions). Another
 * device of theirs stays signed in until its ID token runs out, an hour at
 * most, and the rules cannot tell that the account is gone: what it writes
 * meanwhile, their preferences for instance, would stay for good.
 */
import { randomBytes } from "node:crypto";
import { onUserDeleted } from "firebase-functions/v2/identity";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { logger } from "firebase-functions/v2";
import {
  FieldPath,
  FieldValue,
  getFirestore,
  Timestamp,
  type DocumentReference,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import {
  isTheirs,
  rewritesWithoutAccount,
  withoutAccount,
  type DepartedAccount,
} from "./accountRemains";
import { SCHEDULE } from "./dailyReminder";
import { cutConnectionsOf } from "./mcp/connections";
import { firestoreStore } from "./mcp/store";

/** Shown as the author of a chain whose creator left, in every version. */
export const DEPARTED_NAME = "Anonyme";
/** Deletes per batch (Firestore allows 500). */
const BATCH = 400;
/** Chains read at a time: one holds up to 5,000 bookings. */
const PAGE = 50;
/** The accounts to go through again: `{uid}`, `leftAt`. Server only. */
export const DEPARTED = "departedAccounts";
/** An ID token lasts an hour; some room for clocks and writes on their way. */
export const TOKEN_LIFE_MS = 70 * 60 * 1000;

const HEAVY = { timeoutSeconds: 540, memory: "512MiB", maxInstances: 1 } as const;

export const onAccountDeleted = onUserDeleted({ ...HEAVY, retry: true }, async (event) => {
  const { uid, email, emailVerified } = event.data;
  const db = getFirestore();
  await db.collection(DEPARTED).doc(uid).set({ leftAt: Timestamp.now() });
  const report = await cleanUpAccount(db, {
    uid,
    // An address nobody proved may be someone else's: signing up with it
    // then leaving must not erase what its owner left as a guest.
    email: emailVerified && email ? email.trim().toLowerCase() : null,
  });
  logger.info("onAccountDeleted", report);
});

export const finishAccountDeletions = onSchedule({ ...HEAVY, schedule: "every 60 minutes" }, () =>
  finishDeletions(getFirestore(), Date.now()),
);

/** The second pass, for the accounts whose last token has run out. */
export async function finishDeletions(db: Firestore, now: number): Promise<void> {
  const due = await db
    .collection(DEPARTED)
    .where("leftAt", "<=", Timestamp.fromMillis(now - TOKEN_LIFE_MS))
    .limit(20)
    .get();
  let failed = 0;
  for (const { id: uid, ref } of due.docs) {
    try {
      // By the uid alone: that is what a late write carries.
      const report = await cleanUpAccount(db, { uid, email: null });
      await ref.delete();
      logger.info("finishAccountDeletions", report);
    } catch (error) {
      failed++;
      logger.error("finishAccountDeletions: one account kept for the next run", error);
    }
  }
  if (failed) throw new Error(`${failed} account(s) to go through again.`);
}

/** How many documents each step erased or changed. */
export type CleanupReport = Record<string, number>;

export async function cleanUpAccount(
  db: Firestore,
  account: DepartedAccount,
): Promise<CleanupReport> {
  const { uid, email } = account;
  const reader = `deleted-${randomBytes(9).toString("base64url")}`;
  /** Their guest identifiers in each chain (docs/chaines-reservations.md). */
  const guestIds = new Map<string, Set<string>>();
  const inChain = (id: string): DepartedAccount => ({ ...account, guestIds: guestIds.get(id) });
  const theirContacts = () =>
    email ? db.collectionGroup("guestContacts").where("email", "==", email) : null;
  const failed: string[] = [];
  const steps: Record<string, () => Promise<number>> = {
    profile: async () => {
      const refs = ["userPreferences", "parcours", SCHEDULE].map((name) =>
        db.collection(name).doc(uid),
      );
      await Promise.all(refs.map((ref) => ref.delete()));
      return refs.length;
    },
    support: () => deleteAll(db.collection("support").where("uid", "==", uid)),
    // Written signed out, with the address they wanted the answer at.
    supportSignedOut: async () => {
      if (!email) return 0;
      const threads = await db.collection("support").where("contact", "==", email).get();
      const theirs = threads.docs.filter((thread) => !thread.get("uid"));
      await Promise.all(theirs.map((thread) => thread.ref.delete()));
      return theirs.length;
    },
    assistants: () => cutConnectionsOf(firestoreStore(db), uid),
    prayerNames: async () => {
      const chains = await db.collection("sessions").where("perpetual", "==", true).select().get();
      const counts = await Promise.all(
        chains.docs.map((chain) =>
          deleteAll(chain.ref.collection("names").where("ownerId", "==", uid)),
        ),
      );
      return counts.reduce((sum, count) => sum + count, 0);
    },
    // The only link between their address and what they booked as a guest.
    guestIdentities: async () => {
      const contacts = (await theirContacts()?.get())?.docs ?? [];
      for (const { id, ref } of contacts) {
        const chain = ref.parent.parent?.id ?? "";
        guestIds.set(chain, (guestIds.get(chain) ?? new Set<string>()).add(id));
      }
      return contacts.length;
    },
    reports: () =>
      updateAll(db.collection("reports").where("reporterId", "==", uid), {
        reporterId: null,
        reporterGuestId: reader,
      }),
    createdChains: async () => {
      const chains = await db.collection("sessions").where("personId", "==", uid).select().get();
      for (const { ref } of chains.docs) await leaveChain(ref, uid, reader);
      return chains.size;
    },
    bookings: () =>
      eachDocument(db, "sessions", ["reservations"], (doc) =>
        leaveBookings(doc, inChain(doc.id), reader),
      ),
    // The private copies a round of the perpetual chain is put back from, and
    // what its guard remembers.
    bookingCopies: () =>
      eachDocument(db, "perpetualRounds", ["reservations", "rewrites", "sessionId"], (doc) =>
        leaveCopy(doc, inChain(String(doc.get("sessionId"))), reader),
      ),
    // Last, and only once their bookings are done: the next try needs them.
    guestContacts: async () => {
      const contacts = theirContacts();
      if (!contacts) return 0;
      if (failed.length) throw new Error("kept until the other steps pass");
      return deleteAll(contacts);
    },
  };

  // Each on its own: one that fails does not keep the others from erasing.
  const report: CleanupReport = {};
  for (const [name, step] of Object.entries(steps)) {
    try {
      report[name] = await step();
    } catch (error) {
      failed.push(name);
      logger.error(`onAccountDeleted: ${name} failed`, error);
    }
  }
  if (failed.length) throw new Error(`Account cleanup to run again: ${failed.join(", ")}.`);
  return report;
}

async function inBatches(
  query: Query,
  write: (batch: FirebaseFirestore.WriteBatch, doc: QueryDocumentSnapshot) => void,
): Promise<number> {
  const snap = await query.select().get();
  for (let i = 0; i < snap.docs.length; i += BATCH) {
    const batch = query.firestore.batch();
    snap.docs.slice(i, i + BATCH).forEach((doc) => write(batch, doc));
    await batch.commit();
  }
  return snap.size;
}

const deleteAll = (query: Query) => inBatches(query, (batch, doc) => batch.delete(doc.ref));

const updateAll = (query: Query, fields: Record<string, unknown>) =>
  inBatches(query, (batch, doc) => batch.update(doc.ref, fields));

/**
 * A chain they created goes on without an owner. The emails its guests left
 * name its owner too, and must keep naming the same one: the rules compare.
 */
function leaveChain(ref: DocumentReference, uid: string, reader: string): Promise<void> {
  return ref.firestore.runTransaction(async (tx) => {
    const contacts = await tx.get(ref.collection("guestContacts").where("ownerId", "==", uid));
    contacts.docs.forEach((contact) => tx.update(contact.ref, { ownerId: reader }));
    tx.update(ref, {
      personId: reader,
      creatorName: DEPARTED_NAME,
      updatedAt: Timestamp.now(),
    });
  });
}

/**
 * Takes them out of the bookings of a chain: the list, and the documents that
 * go with it (`sessions/{id}/reservations`, one per booking), in one write so
 * that the two always agree. Most chains only have the list. A document may
 * also be left without its entry: it goes. True when something changed.
 *
 * `updatedAt` tells the guards of the bookings (perpetualChain.ts,
 * bookingGuard.ts) that the server wrote, not a reader.
 */
async function leaveBookings(
  doc: QueryDocumentSnapshot,
  account: DepartedAccount,
  reader: string,
): Promise<boolean> {
  const documents = doc.ref.collection("reservations");
  const concerned =
    withoutAccount(doc.get("reservations"), account, reader) !== null ||
    !!account.guestIds ||
    !(await documents.where("chosenById", "==", account.uid).limit(1).get()).empty ||
    (!!account.email &&
      !(await documents.where("chosenByGuestId", "==", account.email).limit(1).get()).empty);
  if (!concerned) return false;

  return doc.ref.firestore.runTransaction(async (tx) => {
    const [current, all] = await Promise.all([
      tx.get(doc.ref),
      tx.get(documents.select("chosenById", "chosenByGuestId")),
    ]);
    const reservations = withoutAccount(current.get("reservations"), account, reader);
    const kept = new Set(
      (reservations ?? [])
        .map((entry) => entry as { id?: unknown; chosenByGuestId?: unknown } | null)
        .filter((entry) => entry?.chosenByGuestId === reader)
        .map((entry) => entry?.id),
    );
    const theirs = all.docs.filter((booking) => isTheirs(booking.data(), account));
    for (const booking of theirs) {
      if (!kept.has(booking.id)) tx.delete(booking.ref);
      else {
        tx.update(booking.ref, {
          chosenByGuestId: reader,
          chosenById: FieldValue.delete(),
          chosenByName: FieldValue.delete(),
          isCompleted: true,
        });
      }
    }
    if (reservations) tx.update(doc.ref, { reservations, updatedAt: Timestamp.now() });
    return !!reservations || theirs.length > 0;
  });
}

function leaveCopy(
  doc: QueryDocumentSnapshot,
  account: DepartedAccount,
  reader: string,
): Promise<boolean> {
  const without = (copy: FirebaseFirestore.DocumentSnapshot) => {
    const reservations = withoutAccount(copy.get("reservations"), account, reader);
    const rewrites = rewritesWithoutAccount(copy.get("rewrites"), account);
    if (!reservations && !rewrites) return null;
    return { ...(reservations && { reservations }), ...(rewrites && { rewrites }) };
  };
  if (!without(doc)) return Promise.resolve(false);
  return doc.ref.firestore.runTransaction(async (tx) => {
    const update = without(await tx.get(doc.ref));
    if (update) tx.update(doc.ref, update);
    return update !== null;
  });
}

/**
 * Goes through a whole collection, and counts what `visit` changed: a booking
 * sits in an array of maps, which no query can search. Accounts are deleted
 * rarely enough for that.
 */
async function eachDocument(
  db: Firestore,
  collection: string,
  fields: string[],
  visit: (doc: QueryDocumentSnapshot) => Promise<boolean>,
): Promise<number> {
  let changed = 0;
  let cursor: string | null = null;
  for (;;) {
    let query = db
      .collection(collection)
      .orderBy(FieldPath.documentId())
      .select(...fields)
      .limit(PAGE);
    if (cursor !== null) query = query.startAfter(cursor);
    const page = await query.get();
    changed += (await Promise.all(page.docs.map(visit))).filter(Boolean).length;
    if (page.size < PAGE) return changed;
    cursor = page.docs[page.size - 1].id;
  }
}
