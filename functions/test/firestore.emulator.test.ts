/**
 * What the functions do in a real Firestore: counting calls across instances,
 * the MCP store, the reading reminders, the cleanup of a deleted account.
 *
 * Needs the Firestore emulator (docs/tests.md), and is skipped without it:
 *
 *   firebase emulators:exec --only firestore --project demo-pj \
 *     "npm test --prefix functions"
 */
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";
import type { BatchResponse, MulticastMessage } from "firebase-admin/messaging";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  cleanUpAccount,
  DEPARTED,
  DEPARTED_NAME,
  finishDeletions,
  startDeletion,
  TOKEN_LIFE_MS,
} from "../src/accountCleanup";
import { runReminders, SCHEDULE } from "../src/dailyReminder";
import { firestoreStore } from "../src/mcp/store";
import { firestoreRateLimiter, RATE_COLLECTION } from "../src/rateLimit";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)("on the Firestore emulator", () => {
  let app: App;
  let db: Firestore;
  beforeAll(() => {
    // A project of its own: other suites may share the emulator.
    app = initializeApp({ projectId: "demo-pj-functions" }, "functions-test");
    db = getFirestore(app);
  });
  afterAll(() => deleteApp(app));
  beforeEach(async () => {
    const collections = await db.listCollections();
    await Promise.all(collections.map((collection) => db.recursiveDelete(collection)));
  });

  describe("the rate limiter", () => {
    const rule = { scope: "test", key: "203.0.113.7", max: 5, windowMs: 10 * MINUTE };

    it("shares the count between instances, and never lets one too many through", async () => {
      const instances = [firestoreRateLimiter(db), firestoreRateLimiter(db)];
      let allowed = 0;
      // Two at the same time, on two instances, then one after the other.
      for (let round = 0; round < 2; round++) {
        const results = await Promise.all(instances.map((i) => i.consume([rule])));
        allowed += results.filter((refused) => refused === null).length;
      }
      for (let call = 0; call < 6; call++) {
        if ((await instances[call % 2].consume([rule])) === null) allowed++;
      }
      expect(allowed).toBe(5);
      expect(await firestoreRateLimiter(db).consume([{ ...rule, key: "203.0.113.8" }])).toBeNull();
    }, 20_000);

    it("keeps no address, and a date the TTL policy sweeps", async () => {
      await firestoreRateLimiter(db).consume([rule]);
      const [doc] = (await db.collection(RATE_COLLECTION).get()).docs;
      expect(doc.id + JSON.stringify(doc.data())).not.toContain("203.0.113");
      expect(doc.get("expiresAt")).toBeInstanceOf(Timestamp);
      expect(doc.get("expiresAt").toMillis()).toBeGreaterThan(Date.now());
    });

    it("starts again with the next window", async () => {
      let now = Date.now();
      const limiter = firestoreRateLimiter(db, () => now);
      for (let i = 0; i < 5; i++) expect(await limiter.consume([rule])).toBeNull();
      expect(await limiter.consume([rule])).toBe(rule);
      now += rule.windowMs;
      expect(await limiter.consume([rule])).toBeNull();
    });

    it("counts on every rule or on none", async () => {
      const limiter = firestoreRateLimiter(db, () => 0);
      const own = { scope: "own", key: "a", max: 2, windowMs: 1000 };
      const wide = { scope: "wide", key: "all", max: 3, windowMs: 1000 };
      for (let i = 0; i < 5; i++) await limiter.consume([own, wide]);
      // Two went through; the three refused left the shared count alone.
      expect(await limiter.consume([{ ...own, key: "b" }, wide])).toBeNull();
      expect(await limiter.consume([{ ...own, key: "c" }, wide])).toBe(wide);
    });
  });

  describe("the MCP store", () => {
    it("writes a date the TTL policy sweeps, and reads milliseconds back", async () => {
      const store = firestoreStore(db);
      const expiresAt = Date.now() + MINUTE;
      await store.set("mcpTokens", "t1", { kind: "access", connection: "c1", expiresAt });
      const doc = await db.collection("mcpTokens").doc("t1").get();
      expect(doc.get("expiresAt")).toBeInstanceOf(Timestamp);
      expect(await store.get("mcpTokens", "t1")).toMatchObject({ expiresAt });
      expect(await store.find("mcpTokens", "connection", "c1")).toMatchObject([
        { id: "t1", data: { expiresAt } },
      ]);
      expect(await store.take("mcpTokens", "t1")).toMatchObject({ expiresAt });
      expect(await store.take("mcpTokens", "t1")).toBeUndefined();
    });

    it("still reads what the released server wrote", async () => {
      const expiresAt = Date.now() + MINUTE;
      await db
        .collection("mcpTokens")
        .doc("old")
        .set({ expiresAt, expireAt: new Date(expiresAt) });
      expect(await firestoreStore(db).get("mcpTokens", "old")).toMatchObject({ expiresAt });
    });
  });

  describe("the reading reminders", () => {
    // Tomorrow, so that the profiles written by the tests are older than now.
    const today = new Date(Date.now() + DAY);
    const utc = (hour: number, minute = 0) =>
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), hour, minute);
    const profile = (fields: object = {}) => ({
      pushReminderEnabled: true,
      pushReminderHour: 18,
      pushReminderMinute: 0,
      pushReminderPlace: { tzid: "UTC" },
      fcmTokens: ["device"],
      dailyReadingIds: ["1", "2"],
      bookmarks: ["not read by the function"],
      ...fields,
    });
    const profiles = () => db.collection("userPreferences");

    let sent: MulticastMessage[] = [];
    let failing = false;
    beforeEach(() => {
      sent = [];
      failing = false;
    });
    async function send(message: MulticastMessage): Promise<BatchResponse> {
      if (failing) throw new Error("FCM is down");
      sent.push(message);
      const responses = message.tokens.map((token) =>
        token === "dead"
          ? {
              success: false,
              error: { code: "messaging/registration-token-not-registered" } as never,
            }
          : { success: true },
      );
      const successCount = responses.filter((r) => r.success).length;
      return { responses, successCount, failureCount: responses.length - successCount };
    }
    const runAt = (now: number) => runReminders({ db, send, now });

    it("sends at the chosen time, once, and again the next day", async () => {
      await profiles().doc("u1").set(profile());
      expect(await runAt(utc(17))).toMatchObject({ scheduled: 1, due: 0, sent: 0 });
      expect(await runAt(utc(17, 55))).toMatchObject({ due: 0 });
      expect(await runAt(utc(18))).toMatchObject({ due: 1, sent: 1 });
      expect(sent[0].notification?.body).toContain("2 textes");
      for (const minute of [0, 5, 10, 35]) await runAt(utc(18, minute));
      expect(sent).toHaveLength(1);
      await runAt(utc(18) + DAY);
      expect(sent).toHaveLength(2);
    });

    it("does not send twice when two runs meet", async () => {
      await profiles().doc("u1").set(profile());
      await runAt(utc(17));
      await Promise.all([runAt(utc(18)), runAt(utc(18)), runAt(utc(18))]);
      expect(sent).toHaveLength(1);
    });

    it("loses a reminder rather than send it twice when the sending fails", async () => {
      await profiles().doc("u1").set(profile());
      await profiles().doc("u2").set(profile());
      await runAt(utc(17));
      failing = true;
      expect(await runAt(utc(18))).toMatchObject({ due: 2, failed: 2 });
      failing = false;
      await runAt(utc(18, 5));
      expect(sent).toHaveLength(0);
    });

    it("leaves a profile alone until its time: no read of it in between", async () => {
      await profiles().doc("u1").set(profile());
      await runAt(utc(12));
      const before = await db.collection(SCHEDULE).doc("u1").get();
      expect(before.get("dueAt").toMillis()).toBe(utc(18));
      expect(await runAt(utc(12, 5))).toMatchObject({ due: 0, scheduled: null });
      expect(await runAt(utc(12, 30))).toMatchObject({ due: 0, scheduled: 0 });
      const after = await db.collection(SCHEDULE).doc("u1").get();
      expect(after.updateTime?.isEqual(before.updateTime!)).toBe(true);
    });

    it("follows a change made by an app that knows nothing of the schedule", async () => {
      await profiles().doc("u1").set(profile());
      await runAt(utc(12));
      await profiles().doc("u1").update({ pushReminderHour: 15 });
      expect(await runAt(utc(12, 30))).toMatchObject({ scheduled: 1 });
      await runAt(utc(15));
      expect(sent).toHaveLength(1);
      // Nothing more at the former time.
      await runAt(utc(18));
      expect(sent).toHaveLength(1);
    });

    it("catches up a time that came between the change and the next pass", async () => {
      await runAt(utc(12));
      await profiles()
        .doc("new")
        .set(profile({ pushReminderHour: 12, pushReminderMinute: 10 }));
      await runAt(utc(12, 10));
      expect(sent).toHaveLength(0);
      await runAt(utc(12, 30));
      expect(sent).toHaveLength(1);
      await runAt(utc(13));
      expect(sent).toHaveLength(1);
    });

    it("keeps a time just chosen when the reader reads right after it", async () => {
      await runAt(utc(17, 45));
      await profiles().doc("u1").set(profile());
      await runAt(utc(18));
      // A reading position saved after the time, before the pass sees it.
      await profiles().doc("u1").update({ lastPosition: 3 });
      await runAt(utc(18, 15));
      expect(sent).toHaveLength(1);
    });

    it("schedules the others when a profile holds nonsense", async () => {
      const place = { latitude: 48, longitude: -2e9, tzid: "Europe/Paris" };
      const odd = { pushSunsetReminderEnabled: true, pushReminderDailyEnabled: false };
      await profiles()
        .doc("a")
        .set(profile({ ...odd, pushReminderPlace: place }));
      await profiles().doc("b").set(profile());
      await runAt(utc(17));
      await runAt(utc(18));
      expect(sent).toHaveLength(1);
      expect((await db.doc("serverState/reminderSweep").get()).exists).toBe(true);
    });

    it("asks the profile as it is when the time comes", async () => {
      await profiles().doc("off").set(profile());
      await profiles().doc("read").set(profile());
      await profiles().doc("gone").set(profile());
      await runAt(utc(17));
      await profiles().doc("off").update({ pushReminderEnabled: false });
      await profiles().doc("gone").delete();
      const date = new Date(utc(18)).toISOString().slice(0, 10);
      await profiles()
        .doc("read")
        .update({ dailyReadingProgress: { date, completedIds: ["1", "2"] } });
      expect(await runAt(utc(18))).toMatchObject({ due: 3, sent: 0 });
      expect(sent).toHaveLength(0);
      const left = (await db.collection(SCHEDULE).get()).docs.map((doc) => doc.id);
      expect(left).toEqual(["read"]);
    });

    it("sends before chkia at the place, and skips it once it is over", async () => {
      const place = { latitude: 31.8, longitude: 35.2, tzid: "Asia/Jerusalem" };
      const sunset = { pushSunsetReminderEnabled: true, pushReminderDailyEnabled: false };
      await profiles()
        .doc("u1")
        .set(profile({ ...sunset, pushReminderPlace: place, pushLocale: "en" }));
      await runAt(utc(4));
      const dueAt = (await db.collection(SCHEDULE).doc("u1").get()).get("dueAt").toMillis();
      await runAt(dueAt);
      expect(sent.map((message) => message.notification?.title)).toEqual(["Shkia is close 🌅"]);
      const next = (await db.collection(SCHEDULE).doc("u1").get()).get("dueAt").toMillis();
      expect(Math.abs(next - dueAt - DAY)).toBeLessThanOrEqual(5 * MINUTE);
      // The function was down at the time: half an hour later is after chkia.
      await runAt(next + 30 * MINUTE);
      expect(sent).toHaveLength(1);
    });

    it("forgets the devices FCM no longer knows", async () => {
      await profiles()
        .doc("u1")
        .set(profile({ fcmTokens: ["dead", "device"] }));
      await runAt(utc(17));
      expect(await runAt(utc(18))).toMatchObject({ sent: 1, failed: 0 });
      expect((await profiles().doc("u1").get()).get("fcmTokens")).toEqual(["device"]);
    });

    it("serves several pages of profiles in one run", async () => {
      const writer = db.bulkWriter();
      for (let i = 0; i < 650; i++) void writer.set(profiles().doc(`u${i}`), profile());
      await writer.close();
      expect(await runAt(utc(17))).toMatchObject({ scheduled: 650 });
      expect(await runAt(utc(18))).toMatchObject({ due: 650, sent: 650, failed: 0 });
      expect(await runAt(utc(18, 5))).toMatchObject({ due: 0 });
    }, 60_000);
  });

  describe("a deleted account", () => {
    const gone = { uid: "gone", email: "sarah@mail.fr" };
    const read = { textStudyId: "103", isCompleted: true, createdAt: "2026-12-01T10:00:00.000Z" };

    async function seed() {
      const docs: Record<string, object> = {
        "userPreferences/gone": { fcmTokens: ["t"] },
        "userPreferences/other": { fcmTokens: ["o"] },
        "parcours/gone": { days: {} },
        "reminderSchedule/gone": { settings: "x" },
        "support/t1": { uid: "gone", messages: [] },
        "support/t2": { uid: "other", messages: [], contact: "sarah@mail.fr" },
        "support/t3": { uid: null, messages: [], contact: "sarah@mail.fr" },
        "support/t4": { uid: null, messages: [], contact: "Sarah@Mail.fr" },
        "mcpTokens/a": { uid: "gone", connection: "c" },
        "mcpTokens/b": { uid: "other", connection: "d" },
        "reports/r1": { reporterId: "gone", reporterGuestId: null, reason: "spam" },
        "sessions/theirs": {
          personId: "gone",
          creatorName: "Sarah Levi",
          name: "Tehilim",
          reservations: [{ ...read, id: "1", chosenById: "other", chosenByName: "Dan" }],
        },
        "sessions/others": {
          personId: "other",
          creatorName: "Dan",
          name: "Chass",
          reservations: [
            { ...read, id: "1", chosenById: "gone", chosenByName: "Sarah Levi" },
            { ...read, id: "2", chosenById: "gone", isCompleted: false },
            { ...read, id: "3", chosenById: "other", chosenByName: "Dan" },
          ],
        },
        "sessions/others/guestContacts/g1": { guestId: "x", email: "sarah@mail.fr" },
        "sessions/others/guestContacts/g2": { guestId: "y", email: "dan@mail.fr" },
        "sessions/chaine-perpetuelle": { perpetual: true, personId: "team", reservations: [] },
        "sessions/chaine-perpetuelle/names/n1": { ownerId: "gone", firstName: "Sarah" },
        "sessions/chaine-perpetuelle/names/n2": { ownerId: "other", firstName: "Dan" },
        "perpetualRounds/copy": {
          reservations: [{ ...read, id: "1", chosenById: "gone", chosenByName: "Sarah Levi" }],
        },
      };
      for (const [path, data] of Object.entries(docs)) await db.doc(path).set(data);
    }

    /** The database, with one of its methods answering otherwise. */
    function dbWith<K extends "collection" | "collectionGroup">(method: K, other: Firestore[K]) {
      return new Proxy(db, {
        get(target, key) {
          if (key === method) return other;
          const value = Reflect.get(target, key);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    }
    const failingOn = (broken: string) =>
      dbWith("collection", (name) => {
        if (name === broken) throw new Error("unavailable");
        return db.collection(name);
      });

    /** Every document of the database, by path. */
    async function everything(): Promise<Record<string, unknown>> {
      const found: Record<string, unknown> = {};
      const visit = async (collections: FirebaseFirestore.CollectionReference[]) => {
        for (const collection of collections) {
          for (const ref of await collection.listDocuments()) {
            const snap = await ref.get();
            if (snap.exists) found[ref.path] = snap.data();
            await visit(await ref.listCollections());
          }
        }
      };
      await visit(await db.listCollections());
      return found;
    }

    it("leaves nothing that names the person, and nothing of others is touched", async () => {
      await seed();
      const before = await everything();
      await cleanUpAccount(db, gone);
      const after = await everything();
      // Someone else's message, whatever the contact it gives.
      const text = JSON.stringify({ ...after, "support/t2": null });
      expect(text).not.toContain("Sarah");
      expect(text).not.toContain("sarah@");
      expect(text).not.toContain('"gone"');
      expect(Object.keys(after).sort()).toEqual(
        [
          "mcpTokens/b",
          "perpetualRounds/copy",
          "reports/r1",
          "sessions/chaine-perpetuelle",
          "sessions/chaine-perpetuelle/names/n2",
          "sessions/others",
          "sessions/others/guestContacts/g2",
          "sessions/theirs",
          "support/t2",
          "userPreferences/other",
        ].sort(),
      );
      for (const path of ["support/t2", "userPreferences/other", "mcpTokens/b"]) {
        expect(after[path]).toEqual(before[path]);
      }
    });

    it("keeps their chains and what they read", async () => {
      await seed();
      await cleanUpAccount(db, gone);
      const theirs = (await db.doc("sessions/theirs").get()).data();
      expect(theirs).toMatchObject({ creatorName: DEPARTED_NAME, name: "Tehilim" });
      expect(theirs?.reservations).toHaveLength(1);
      const others = (await db.doc("sessions/others").get()).data();
      expect(others).toMatchObject({ personId: "other", creatorName: "Dan" });
      expect(others?.reservations.map((r: { id: string }) => r.id)).toEqual(["1", "3"]);
      expect(others?.reservations[0].isCompleted).toBe(true);
      // What tells the perpetual chain's guard that the server wrote.
      expect(others?.updatedAt).toBeInstanceOf(Timestamp);
      expect((await db.doc("sessions/chaine-perpetuelle").get()).get("updatedAt")).toBeUndefined();
    });

    it("can run again, and changes nothing more", async () => {
      await seed();
      await cleanUpAccount(db, gone);
      const once = await everything();
      await cleanUpAccount(db, gone);
      expect(await everything()).toEqual(once);
    });

    it("does not touch a guest's email the account never proved", async () => {
      await seed();
      await cleanUpAccount(db, { uid: "gone", email: null });
      expect((await db.doc("sessions/others/guestContacts/g1").get()).exists).toBe(true);
      expect((await db.doc("support/t3").get()).exists).toBe(true);
    });

    it("frees a Nichmat place with its days, and keeps the day the chain began", async () => {
      const place = (section: number) => ({
        id: `p${section}`,
        textStudyId: "686",
        section,
        isCompleted: false,
        chosenById: section === 7 ? "gone" : `reader-${section}`,
        createdAt: "2026-12-01T10:00:00.000Z",
      });
      const day = (section: number) => ({
        ...read,
        id: `d${section}`,
        textStudyId: "686/1",
        section,
      });
      const chain = db.doc("sessions/nichmat");
      await chain.set({
        type: "Nichmat",
        personId: "other",
        startsWhenFull: true,
        reservations: [...Array.from({ length: 40 }, (_, i) => place(i + 1)), day(7), day(8)],
      });
      for (const id of ["p7", "d7", "d8"]) {
        await chain.collection("reservations").doc(id).set({ id, textStudyId: "x" });
      }
      await cleanUpAccount(db, gone);
      const left = (await chain.get()).data()!;
      const ids = left.reservations.map((r: { id: string }) => r.id);
      expect(ids).toHaveLength(40);
      expect(ids).not.toContain("p7");
      expect(ids).not.toContain("d7");
      expect(ids).toContain("d8");
      expect(left).toMatchObject({ startDay: "2026-12-02", dateLimitDay: "2027-01-10" });
      const documents = await chain.collection("reservations").get();
      expect(documents.docs.map((d) => d.id)).toEqual(["d8"]);
    });

    // Newer sessions: one document per booking beside the list, and random
    // guest identifiers, tied to an address by `guestContacts` alone.
    describe("in a session with one document per booking", () => {
      const theirs = { chosenById: "gone", chosenByName: "Sarah Levi" };
      const asGuest = { chosenByGuestId: "guest-s", chosenByName: "Sarah" };
      const dan = { chosenByGuestId: "guest-d", chosenByName: "Dan" };
      const bookings = [
        { ...read, ...theirs, id: "read" },
        { ...read, ...theirs, id: "pending", isCompleted: false },
        { ...read, ...asGuest, id: "guest" },
        { ...read, ...dan, id: "dan" },
      ];
      const documents = () => db.collection("sessions/s/reservations");

      async function seedDocuments() {
        const contact = { ownerId: "gone", createdAt: Timestamp.now() };
        const docs: Record<string, object> = {
          "sessions/s": { personId: "gone", creatorName: "Sarah Levi", reservations: bookings },
          "sessions/s/guestContacts/guest-s": { ...contact, email: "sarah@mail.fr" },
          "sessions/s/guestContacts/guest-d": { ...contact, email: "dan@mail.fr" },
          // Taken out of the list by an older version: the document stayed.
          "sessions/s/reservations/orphan": { ...read, ...theirs, id: "orphan" },
          "sessions/s/reservations/orphan2": { ...read, ...asGuest, id: "orphan2" },
          "perpetualRounds/s-copy": { sessionId: "s", reservations: bookings },
          "perpetualRounds/s-rewrites": {
            sessionId: "s",
            rewrites: bookings.map((from) => ({ id: from.id, from, to: null, at: 1 })),
          },
        };
        for (const b of bookings) docs[`sessions/s/reservations/${b.id}`] = b;
        for (const [path, data] of Object.entries(docs)) await db.doc(path).set(data);
      }

      it("cleans the documents as the list, and what they booked as a guest", async () => {
        await seedDocuments();
        await cleanUpAccount(db, gone);
        const after = await everything();
        const text = JSON.stringify(after);
        for (const trace of ["Sarah", "sarah@", '"gone"', "guest-s"]) {
          expect(text).not.toContain(trace);
        }
        const list = (await db.doc("sessions/s").get()).get("reservations") as { id: string }[];
        expect(list.map((r) => r.id)).toEqual(["read", "guest", "dan"]);
        const docs = (await documents().get()).docs.map((d) => d.data());
        // Field for field: what the guard of the bookings compares.
        expect(docs).toEqual(expect.arrayContaining(list));
        expect(docs).toHaveLength(list.length);
        expect(after["sessions/s/reservations/dan"]).toEqual(bookings[3]);
        const rewrites = (after["perpetualRounds/s-rewrites"] as { rewrites: unknown[] }).rewrites;
        expect(rewrites).toHaveLength(1);
      });

      it("keeps the contact of another guest, under the owner the chain now names", async () => {
        await seedDocuments();
        await cleanUpAccount(db, gone);
        const contact = await db.doc("sessions/s/guestContacts/guest-d").get();
        expect(contact.get("email")).toBe("dan@mail.fr");
        expect(contact.get("ownerId")).toBe((await db.doc("sessions/s").get()).get("personId"));
      });

      it("keeps the contact while a step has failed: the next try needs it", async () => {
        await seedDocuments();
        await expect(cleanUpAccount(failingOn("perpetualRounds"), gone)).rejects.toThrow(
          "bookingCopies",
        );
        expect((await db.doc("sessions/s/guestContacts/guest-s").get()).exists).toBe(true);
        await cleanUpAccount(db, gone);
        expect(JSON.stringify(await everything())).not.toContain("Sarah");
      });

      it("does the same before the index on the contacts is built", async () => {
        await seedDocuments();
        // A chain deleted before them, whose contact stayed.
        await db.doc("sessions/deleted/guestContacts/guest-x").set({ email: "sarah@mail.fr" });
        // The emulator needs no index: the answer production gives without it.
        const unindexed = dbWith("collectionGroup", () => {
          throw Object.assign(new Error("The query requires an index."), { code: 9 });
        });
        await cleanUpAccount(unindexed, gone);
        const text = JSON.stringify(await everything());
        for (const trace of ["Sarah", "sarah@", '"gone"', "guest-s"]) {
          expect(text).not.toContain(trace);
        }
        expect(text).toContain("dan@mail.fr");
      });

      it("finishes a first pass that never could, without keeping the address", async () => {
        const now = Date.now();
        await seedDocuments();
        await db.doc("support/t3").set({ uid: null, contact: "Sarah@mail.fr", messages: [] });
        for (const broken of ["perpetualRounds", "support"]) {
          await expect(startDeletion(failingOn(broken), gone, now)).rejects.toThrow("again");
        }
        const mark = (await db.doc(`${DEPARTED}/gone`).get()).data();
        expect(mark).toMatchObject({ address: { hash: expect.stringMatching(/^[0-9a-f]{64}$/) } });
        expect(JSON.stringify(mark)).not.toContain("sarah");

        // Still broken: the mark stays, with what the next pass needs.
        const later = now + TOKEN_LIFE_MS;
        await expect(finishDeletions(failingOn("perpetualRounds"), later)).rejects.toThrow("1 acc");
        expect((await db.doc(`${DEPARTED}/gone`).get()).data()).toMatchObject({
          address: mark?.address,
          tries: 1,
        });

        await finishDeletions(db, later + MINUTE);
        const text = JSON.stringify(await everything());
        for (const trace of ["Sarah", "arah@", '"gone"', "guest-s", "address"]) {
          expect(text).not.toContain(trace);
        }
      });
    });

    it("finds the address again in a booking of the older versions", async () => {
      const now = Date.now();
      const booking = { ...read, id: "1", chosenByGuestId: "sarah@mail.fr", chosenByName: "Sarah" };
      await db.doc("sessions/old").set({ personId: "other", reservations: [booking] });
      await expect(startDeletion(failingOn("support"), gone, now)).rejects.toThrow("again");
      // That try cleaned the list already: as if it had stopped before.
      await db.doc("sessions/old").set({ personId: "other", reservations: [booking] });
      await finishDeletions(db, now + TOKEN_LIFE_MS);
      expect(JSON.stringify(await everything())).not.toMatch(/sarah/i);
    });

    it("keeps nothing of the address once the first pass is done, or when it is not proven", async () => {
      await startDeletion(db, gone, Date.now());
      await expect(
        startDeletion(failingOn("support"), { uid: "unproven", email: null }, Date.now()),
      ).rejects.toThrow("again");
      for (const uid of ["gone", "unproven"]) {
        const mark = (await db.doc(`${DEPARTED}/${uid}`).get()).data();
        expect(Object.keys(mark ?? {})).toEqual(["due"]);
      }
    });

    it("lets no account that always fails keep the others waiting", async () => {
      const now = Date.now();
      const due = Timestamp.fromMillis(now);
      for (let i = 0; i < 20; i++) await db.doc(`${DEPARTED}/bad${i}`).set({ due });
      await db.doc(`${DEPARTED}/good`).set({ due });
      await db.doc("userPreferences/good").set({ fcmTokens: ["late"] });
      const broken = dbWith("collection", (name) => {
        const real = db.collection(name);
        if (name !== "userPreferences") return real;
        const doc = (uid: string) => {
          if (uid.startsWith("bad")) throw new Error("unavailable");
          return real.doc(uid);
        };
        return { doc } as unknown as typeof real;
      });
      await expect(finishDeletions(broken, now + MINUTE)).rejects.toThrow("20 account(s)");
      await expect(finishDeletions(broken, now + 61 * MINUTE)).rejects.toThrow("19 account(s)");
      expect((await db.doc("userPreferences/good").get()).exists).toBe(false);
      expect((await db.doc(`${DEPARTED}/good`).get()).exists).toBe(false);
      expect((await db.collection(DEPARTED).get()).size).toBe(20);
    }, 60_000);

    it("erases what another device wrote before its token ran out", async () => {
      const now = Date.now();
      await startDeletion(db, gone, now);
      await db.doc("userPreferences/gone").set({ fcmTokens: ["late"] });
      await db.doc("parcours/gone").set({ days: {} });
      await finishDeletions(db, now + TOKEN_LIFE_MS - MINUTE);
      expect((await db.doc("userPreferences/gone").get()).exists).toBe(true);
      await finishDeletions(db, now + TOKEN_LIFE_MS);
      expect(await everything()).toEqual({});
    });
  });
});
