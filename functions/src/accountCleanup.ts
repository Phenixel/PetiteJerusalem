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
 */
import { randomBytes } from "node:crypto";
import { onUserDeleted } from "firebase-functions/v2/identity";
import { logger } from "firebase-functions/v2";
import {
  FieldPath,
  getFirestore,
  Timestamp,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { withoutAccount, type DepartedAccount } from "./accountRemains";
import { SCHEDULE } from "./dailyReminder";
import { cutConnectionsOf } from "./mcp/connections";
import { firestoreStore } from "./mcp/store";

/** Shown as the author of a chain whose creator left, in every version. */
export const DEPARTED_NAME = "Anonyme";
/** Deletes per batch (Firestore allows 500). */
const BATCH = 400;
/** Chains read at a time: one holds up to 5,000 bookings. */
const PAGE = 50;

export const onAccountDeleted = onUserDeleted(
  { retry: true, timeoutSeconds: 540, memory: "512MiB", maxInstances: 1 },
  async (event) => {
    const { uid, email, emailVerified } = event.data;
    const report = await cleanUpAccount(getFirestore(), {
      uid,
      // An address nobody proved may be someone else's: signing up with it
      // then leaving must not erase what its owner left as a guest.
      email: emailVerified && email ? email.trim().toLowerCase() : null,
    });
    logger.info("onAccountDeleted", report);
  },
);

/** How many documents each step erased or changed. */
export type CleanupReport = Record<string, number>;

export async function cleanUpAccount(
  db: Firestore,
  account: DepartedAccount,
): Promise<CleanupReport> {
  const { uid, email } = account;
  const reader = `deleted-${randomBytes(9).toString("base64url")}`;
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
    guestContacts: async () =>
      email ? deleteAll(db.collectionGroup("guestContacts").where("email", "==", email)) : 0,
    reports: () =>
      updateAll(db.collection("reports").where("reporterId", "==", uid), {
        reporterId: null,
        reporterGuestId: reader,
      }),
    createdChains: () =>
      updateAll(db.collection("sessions").where("personId", "==", uid), {
        personId: reader,
        creatorName: DEPARTED_NAME,
        updatedAt: Timestamp.now(),
      }),
    // `updatedAt` tells the perpetual chain's guard (perpetualChain.ts) that
    // the server wrote, not a reader rewriting others' bookings.
    bookings: () =>
      anonymiseBookings(db, "sessions", account, reader, () => ({ updatedAt: Timestamp.now() })),
    // The private copies a round of the perpetual chain is put back from.
    bookingCopies: () => anonymiseBookings(db, "perpetualRounds", account, reader, () => ({})),
  };

  // Each on its own: one that fails does not keep the others from erasing.
  const report: CleanupReport = {};
  const failed: string[] = [];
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
 * Goes through every chain: a booking sits in an array of maps, which no
 * query can search. Accounts are deleted rarely enough for that. The array is
 * read again in a transaction, so that a booking made meanwhile is kept.
 */
async function anonymiseBookings(
  db: Firestore,
  collection: string,
  account: DepartedAccount,
  reader: string,
  stamp: () => Record<string, unknown>,
): Promise<number> {
  let changed = 0;
  let cursor: string | null = null;
  for (;;) {
    let query = db
      .collection(collection)
      .orderBy(FieldPath.documentId())
      .select("reservations")
      .limit(PAGE);
    if (cursor !== null) query = query.startAfter(cursor);
    const page = await query.get();
    for (const doc of page.docs) {
      if (!withoutAccount(doc.get("reservations"), account, reader)) continue;
      await db.runTransaction(async (tx) => {
        const current = await tx.get(doc.ref);
        const reservations = withoutAccount(current.get("reservations"), account, reader);
        if (reservations) tx.update(doc.ref, { reservations, ...stamp() });
      });
      changed++;
    }
    if (page.size < PAGE) return changed;
    cursor = page.docs[page.size - 1].id;
  }
}
