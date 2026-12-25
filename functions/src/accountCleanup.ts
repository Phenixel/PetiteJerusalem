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
 *
 * Only the first pass is told the address. Its event comes back for a day at
 * most; if it never got to the end, the second pass has to know the address
 * again, and it is not kept in clear for that: `departedAccounts` holds a
 * salted hash, until the first pass that succeeds. What is left to erase
 * still carries the address, so it is found by comparing (findAddress), and
 * when nothing carries it, nothing is left. The hash does not hide the address
 * from who can read the database and try some: they would read it in clear in
 * those same documents. No rule opens the collection.
 */
import { createHash, randomBytes } from "node:crypto";
import { onUserDeleted } from "firebase-functions/v2/identity";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { logger } from "firebase-functions/v2";
import {
  FieldPath,
  FieldValue,
  getFirestore,
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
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
import { startToRecord } from "./nichmatPlaces";

/** Shown as the author of a chain whose creator left, in every version. */
export const DEPARTED_NAME = "Anonyme";
/** Deletes per batch (Firestore allows 500). */
const BATCH = 400;
/** Chains read at a time: one holds up to 5,000 bookings. */
const PAGE = 50;
/**
 * The accounts to go through again. Server only. `{uid}`: `due`, the time of
 * the next pass; `tries`, how many second passes began; `address`, only while
 * no pass that knew the address has succeeded.
 */
export const DEPARTED = "departedAccounts";
/** Second passes per run: each one goes through every chain. */
const PASSES = 20;
/** gRPC FAILED_PRECONDITION: what a query without its index answers. */
const NO_INDEX = 9;
/** An ID token lasts an hour; some room for clocks and writes on their way. */
export const TOKEN_LIFE_MS = 70 * 60 * 1000;

const HEAVY = { timeoutSeconds: 540, memory: "512MiB", maxInstances: 1 } as const;

export const onAccountDeleted = onUserDeleted({ ...HEAVY, retry: true }, async (event) => {
  const { uid, email, emailVerified } = event.data;
  const account = {
    uid,
    // An address nobody proved may be someone else's: signing up with it
    // then leaving must not erase what its owner left as a guest.
    email: emailVerified && email ? normalized(email) : null,
  };
  logger.info("onAccountDeleted", await startDeletion(getFirestore(), account, Date.now()));
});

export const finishAccountDeletions = onSchedule({ ...HEAVY, schedule: "every 60 minutes" }, () =>
  finishDeletions(getFirestore(), Date.now()),
);

const normalized = (address: unknown): string =>
  String(address ?? "")
    .trim()
    .toLowerCase();

/** An address that can be recognised, not read. */
interface AddressMark {
  salt: string;
  hash: string;
}

function markOf(email: string, salt = randomBytes(16).toString("hex")): AddressMark {
  return { salt, hash: createHash("sha256").update(`${salt}:${email}`).digest("hex") };
}

/**
 * The first pass, the one that knows the address. Written down before
 * anything: each try puts the second pass off, which so begins only once the
 * event has stopped coming back.
 */
export async function startDeletion(
  db: Firestore,
  account: DepartedAccount,
  now: number,
): Promise<CleanupReport> {
  const mark = db.collection(DEPARTED).doc(account.uid);
  await mark.set({
    due: Timestamp.fromMillis(now + TOKEN_LIFE_MS),
    ...(account.email && { address: markOf(account.email) }),
  });
  const report = await cleanUpAccount(db, account);
  await mark.update({ address: FieldValue.delete() });
  return report;
}

/** The second pass, for the accounts whose last token has run out. */
export async function finishDeletions(db: Firestore, now: number): Promise<void> {
  const due = await db
    .collection(DEPARTED)
    .where("due", "<=", Timestamp.fromMillis(now))
    .orderBy("due")
    .limit(PASSES)
    .get();
  let failed = 0;
  for (const mark of due.docs) {
    const { id: uid, ref } = mark;
    const tries = (Number(mark.get("tries")) || 0) + 1;
    try {
      // To the end of the queue before it starts: an account that fails every
      // time, or takes the whole run down, never keeps the others waiting.
      await ref.update({ due: Timestamp.fromMillis(now), tries });
      const address = mark.get("address") as AddressMark | undefined;
      if (address) logger.warn("finishAccountDeletions: a first pass never got to its end");
      // By the uid alone otherwise: that is what a late write carries.
      const email = address ? await findAddress(db, address) : null;
      const report = await cleanUpAccount(db, { uid, email });
      await ref.delete();
      logger.info("finishAccountDeletions", report);
    } catch (error) {
      failed++;
      logger.error(`finishAccountDeletions: one account kept after ${tries} tries`, error);
    }
  }
  if (failed) throw new Error(`${failed} account(s) to go through again.`);
}

/**
 * The address behind a mark, read where the cleanup would erase it: messages
 * sent signed out, contacts of guests, and bookings of the older versions,
 * whose guest identifier was the address. Null when none of them has it.
 */
async function findAddress(db: Firestore, { salt, hash }: AddressMark): Promise<string | null> {
  let found: string | null = null;
  const look = (value: unknown) => {
    const email = normalized(value);
    if (!found && email.includes("@") && markOf(email, salt).hash === hash) found = email;
  };
  const lookIn = (collection: string, fields: string[], read: (doc: DocumentSnapshot) => void) =>
    eachDocument(db, collection, fields, async (doc) => {
      read(doc);
      return false;
    });
  const lookAtBookings = (doc: DocumentSnapshot) => {
    const bookings = [doc.get("reservations") ?? [], doc.get("rewrites") ?? []].flat();
    for (const entry of bookings as ({ chosenByGuestId?: unknown; from?: unknown } | null)[]) {
      look(entry?.chosenByGuestId);
      look((entry?.from as { chosenByGuestId?: unknown } | null | undefined)?.chosenByGuestId);
    }
  };

  await lookIn("support", ["contact"], (doc) => look(doc.get("contact")));
  (await contactsOfEachChain(db, (contacts) => contacts.select("email"))).forEach((contact) =>
    look(contact.get("email")),
  );
  await lookIn("sessions", ["reservations"], lookAtBookings);
  await lookIn("perpetualRounds", ["reservations", "rewrites"], lookAtBookings);
  return found;
}

/**
 * The contacts of guests that a query picks, one chain after the other: a
 * query over all the chains at once needs an index of its own. A chain already
 * deleted counts, its contacts may have stayed.
 */
async function contactsOfEachChain(
  db: Firestore,
  pick: (contacts: Query) => Query,
): Promise<QueryDocumentSnapshot[]> {
  const chains = await db.collection("sessions").listDocuments();
  const found: QueryDocumentSnapshot[] = [];
  for (let i = 0; i < chains.length; i += PAGE) {
    const page = chains.slice(i, i + PAGE);
    const snaps = await Promise.all(
      page.map((chain) => pick(chain.collection("guestContacts")).get()),
    );
    found.push(...snaps.flatMap((snap) => snap.docs));
  }
  return found;
}

/**
 * The contacts that carry an address. The index comes with
 * firestore.indexes.json, and takes a while to build after its deployment.
 */
async function contactsAt(db: Firestore, email: string): Promise<QueryDocumentSnapshot[]> {
  const at = (contacts: Query) => contacts.where("email", "==", email);
  try {
    return (await at(db.collectionGroup("guestContacts")).get()).docs;
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code !== NO_INDEX) throw error;
    logger.warn("account cleanup: no index on guestContacts.email, reading chain by chain");
    return contactsOfEachChain(db, at);
  }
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
  let contacts: QueryDocumentSnapshot[] = [];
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
    // Written signed out, with the address they wanted the answer at: kept as
    // typed, capitals included, which a query would miss.
    supportSignedOut: async () => {
      if (!email) return 0;
      return eachDocument(db, "support", ["uid", "contact"], async (thread) => {
        if (thread.get("uid") || normalized(thread.get("contact")) !== email) return false;
        await thread.ref.delete();
        return true;
      });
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
      contacts = email ? await contactsAt(db, email) : [];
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
      if (!email) return 0;
      if (failed.length) throw new Error("kept until the other steps pass");
      return inBatches(contacts, (batch, { ref }) => batch.delete(ref));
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
  docs: QueryDocumentSnapshot[],
  write: (batch: FirebaseFirestore.WriteBatch, doc: QueryDocumentSnapshot) => void,
): Promise<number> {
  for (let i = 0; i < docs.length; i += BATCH) {
    const batch = docs[i].ref.firestore.batch();
    docs.slice(i, i + BATCH).forEach((doc) => write(batch, doc));
    await batch.commit();
  }
  return docs.length;
}

const deleteAll = async (query: Query) =>
  inBatches((await query.select().get()).docs, (batch, { ref }) => batch.delete(ref));

const updateAll = async (query: Query, fields: Record<string, unknown>) =>
  inBatches((await query.select().get()).docs, (batch, { ref }) => batch.update(ref, fields));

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
    // The day reads of a freed Nichmat place name nobody, and leave with it.
    const left = new Set(
      (reservations ?? []).map((entry) => (entry as { id?: unknown } | null)?.id),
    );
    const gone = new Set(
      ((reservations && current.get("reservations")) || [])
        .map((entry: { id?: unknown } | null) => entry?.id)
        .filter((id: unknown) => id !== undefined && !left.has(id)),
    );
    const theirs = all.docs.filter(
      (booking) => gone.has(booking.id) || isTheirs(booking.data(), account),
    );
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
    if (reservations) {
      // Before a place is freed: from the thirty-nine others, nobody could
      // work out any more the day a chain that waited to be full began.
      const start = startToRecord(current.data() ?? {});
      tx.update(doc.ref, {
        reservations,
        updatedAt: Timestamp.now(),
        ...(start && {
          startDay: start.startDay,
          dateLimitDay: start.lastDay,
          // The end of that day wherever the reader is; the day itself decides.
          dateLimit: Timestamp.fromMillis(Date.parse(`${start.lastDay}T23:59:59.999Z`)),
        }),
      });
    }
    return !!reservations || theirs.length > 0;
  });
}

function leaveCopy(
  doc: QueryDocumentSnapshot,
  account: DepartedAccount,
  reader: string,
): Promise<boolean> {
  const without = (copy: DocumentSnapshot) => {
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
