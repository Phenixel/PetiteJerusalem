import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isProxy, nextTick } from "vue";
import type { Session } from "../models/models";

/**
 * The sharing home used to read every session ever created, bookings
 * included, at each visit. It now reads the ongoing ones by pages: nobody
 * loses a session from view for that, neither the reader's own nor one a
 * search would find on a later page.
 */

const DAY = 86_400_000;
const store = vi.hoisted(() => ({
  docs: [] as { id: string; data: Record<string, unknown> }[],
  reads: [] as string[],
  missingIndex: false,
  failure: null as Error | null,
  failOn: "",
}));

vi.mock("../firebase/firestore", () => ({ db: {} }));
/** An error as the SDK makes it: its class matters, its constructor is private. */
const { refusal } = vi.hoisted(() => ({
  refusal: (sdk: { FirestoreError: unknown }, code: string): Error =>
    new (sdk.FirestoreError as new (code: string, message: string) => Error)(code, "refused"),
}));

vi.mock("firebase/firestore", async (original) => {
  const real = await original<typeof import("firebase/firestore")>();
  type Step = Record<string, unknown>;
  const millis = (value: unknown) =>
    value instanceof Date ? value.getTime() : (value as { toDate(): Date }).toDate().getTime();
  return {
    ...real,
    collection: (_db: unknown, path: string) => ({ path, steps: [] as Step[] }),
    where: (field: string, op: string, value: unknown) => ({ where: field, op, value }),
    orderBy: (order: string, direction: string) => ({ order, direction }),
    // The browser's local database copies the cursor: it refuses a Vue proxy,
    // and Firestore then stops answering for the whole tab.
    startAfter: (after: { id: string }) => {
      if (isProxy(after)) throw new Error("DataCloneError");
      return { after };
    },
    limit: (max: number) => ({ max }),
    query: (source: { path: string }, ...steps: Step[]) => ({ ...source, steps }),
    getDocs: async ({ steps }: { steps: Step[] }) => {
      const paged = steps.some((s) => "max" in s);
      store.reads.push(paged ? "page" : steps.length ? String(steps[0].where) : "all");
      if (store.failure) throw store.failure;
      if (store.failOn && steps[0]?.where === store.failOn) throw new Error("unavailable");
      if (paged && store.missingIndex) {
        throw refusal(real, "failed-precondition");
      }
      let docs = [...store.docs];
      for (const s of steps) {
        if (s.op === "==") docs = docs.filter((d) => d.data[s.where as string] === s.value);
        if (s.op === ">=")
          docs = docs.filter((d) => millis(d.data[s.where as string]) >= millis(s.value));
        if (s.order === "createdAt")
          docs.sort((a, b) => millis(b.data.createdAt) - millis(a.data.createdAt));
        if (s.after)
          docs = docs.slice(docs.findIndex((d) => d.id === (s.after as { id: string }).id) + 1);
        if (s.max) docs = docs.slice(0, s.max as number);
      }
      return { docs: docs.map((d) => ({ id: d.id, data: () => d.data })), empty: !docs.length };
    },
  };
});

const stamp = (ms: number) => ({ toDate: () => new Date(ms) });
const doc = (id: string, age: number, over: Record<string, unknown> = {}) => ({
  id,
  data: {
    name: id,
    description: "",
    type: "Tehilim",
    personId: "someone",
    creatorName: "Sarah",
    createdAt: stamp(Date.now() - age * DAY),
    dateLimit: stamp(Date.now() + 7 * DAY),
    reservations: [],
    ...over,
  },
});

async function newFeed() {
  const { useSessionFeed } = await import("../composables/useSessionFeed");
  return useSessionFeed({
    listed: (all: Session[]) => all.filter((s) => !s.isEnded).length,
  });
}

beforeEach(async () => {
  store.reads = [];
  store.missingIndex = false;
  store.failure = null;
  store.failOn = "";
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { firestoreService } = await import("../services/firestoreService");
  firestoreService.invalidateSessionsCache();
});

describe("the sessions of the sharing home", () => {
  it("reads one page for a visitor, the latest first, and the rest on demand", async () => {
    store.docs = [
      ...Array.from({ length: 70 }, (_, i) => doc(`s${i}`, i)),
      doc("over", 0, { dateLimit: stamp(Date.now() - 10 * DAY) }),
      doc("chain", 900, { perpetual: true, dateLimit: stamp(Date.UTC(2100, 0)) }),
    ];
    const feed = await newFeed();
    await feed.load();
    expect(store.reads.sort()).toEqual(["page", "perpetual"]);
    const ids = feed.sessions.value.map((s) => s.id);
    expect(ids).toHaveLength(51);
    expect(ids[0]).toBe("s0");
    expect(ids).toContain("chain");
    expect(ids).not.toContain("over");
    expect(feed.hasMore.value).toBe(true);

    await feed.loadMore();
    expect(feed.sessions.value).toHaveLength(71);
    expect(feed.hasMore.value).toBe(false);
  });

  it("goes on while a page holds almost nothing to show", async () => {
    store.docs = [
      ...Array.from({ length: 60 }, (_, i) => doc(`closed${i}`, i, { isEnded: true })),
      doc("open", 100),
    ];
    const feed = await newFeed();
    await feed.load();
    expect(feed.sessions.value.map((s) => s.id)).toContain("open");
  });

  it("gives a signed-in reader all the ongoing sessions, and all those they created", async () => {
    store.docs = [
      ...Array.from({ length: 120 }, (_, i) => doc(`s${i}`, i)),
      doc("mine-over", 500, { personId: "me", dateLimit: stamp(Date.now() - 90 * DAY) }),
    ];
    for (const known of ["before", "after"]) {
      const feed = await newFeed();
      if (known === "before") feed.setReader("me");
      await feed.load();
      if (known === "after") {
        expect(feed.readerReady.value).toBe(false);
        feed.setReader("me");
      }
      await vi.waitFor(() => expect(feed.readerReady.value).toBe(true));
      const ids = feed.sessions.value.map((s) => s.id);
      expect(ids).toHaveLength(121);
      expect(ids).toContain("mine-over");
      feed.setReader(null);
      await nextTick();
      expect(feed.readerReady.value).toBe(false);
    }
  });

  it("keeps a deadline of the day before, which is not over everywhere", async () => {
    store.docs = [doc("yesterday", 5, { dateLimit: stamp(Date.now() - 1.5 * DAY) })];
    const feed = await newFeed();
    await feed.load();
    expect(feed.sessions.value).toHaveLength(1);
  });

  it("reads the list as before while the index is being built", async () => {
    store.missingIndex = true;
    store.docs = [doc("s1", 1), doc("s2", 2)];
    const feed = await newFeed();
    await feed.load();
    expect(feed.error.value).toBeNull();
    expect(feed.sessions.value).toHaveLength(2);
    expect(store.reads).toContain("all");
  });

  it("keeps the public list when the reader's own sessions cannot be read", async () => {
    store.docs = [doc("s1", 1)];
    store.failOn = "personId";
    const feed = await newFeed();
    feed.setReader("me");
    await feed.load();
    expect(feed.error.value).toBeNull();
    expect(feed.readerError.value).not.toBeNull();
    expect(feed.sessions.value).toHaveLength(1);
    expect(feed.isLoading.value).toBe(false);

    store.failOn = "";
    await feed.load();
    expect(feed.readerError.value).toBeNull();
    expect(feed.readerReady.value).toBe(true);
  });

  it("keeps the code of a refused read, which words the message", async () => {
    const { firestoreService } = await import("../services/firestoreService");
    store.failure = refusal(await import("firebase/firestore"), "permission-denied");
    await expect(firestoreService.getSessions()).rejects.toMatchObject({
      code: "permission-denied",
    });
  });

  it("has the index its query needs", () => {
    const { indexes } = JSON.parse(readFileSync("firestore.indexes.json", "utf8"));
    expect(indexes).toContainEqual({
      collectionGroup: "sessions",
      queryScope: "COLLECTION",
      fields: [
        { fieldPath: "createdAt", order: "DESCENDING" },
        { fieldPath: "dateLimit", order: "DESCENDING" },
      ],
    });
  });
});
