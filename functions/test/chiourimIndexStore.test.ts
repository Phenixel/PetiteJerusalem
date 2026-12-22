/** The snapshot of the catalog: built once per batch, read without the collection. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeBucket, FakeFirestore } from "./fakeFirebase";

const fake = vi.hoisted(() => ({ db: null as unknown, bucket: null as unknown }));
vi.mock("firebase-admin/firestore", () => ({ getFirestore: () => fake.db }));
vi.mock("../src/bucket", () => ({ bucket: () => fake.bucket }));

let db: FakeFirestore;
let bucket: FakeBucket;

beforeEach(() => {
  vi.resetModules();
  vi.useRealTimers();
  fake.db = db = new FakeFirestore();
  fake.bucket = bucket = new FakeBucket();
  db.docs.set("chiourim/un", { slug: "un", name: "Un", published: true });
  db.docs.set("chiourim/caché", { slug: "caché", name: "Caché", published: false });
});

const store = () => import("../src/chiourimIndexStore");
const slugs = (s: { catalog: { chiourim: { slug: string }[] } }) =>
  s.catalog.chiourim.map((c) => c.slug);

describe("the catalog's snapshot", () => {
  it("is built when missing, holds no draft, then answers without the collection", async () => {
    expect(slugs(await (await store()).getSnapshot())).toEqual(["un"]);
    // Another instance, later.
    vi.resetModules();
    db.reads = 0;
    expect(slugs(await (await store()).getSnapshot())).toEqual(["un"]);
    expect(db.reads).toBe(0);
  });

  it("is downloaded again only after a change", async () => {
    const { getSnapshot, refreshSnapshot } = await store();
    await refreshSnapshot(0);
    const first = await getSnapshot();
    vi.useFakeTimers({ now: Date.now() + 61_000 });
    expect(await getSnapshot()).toBe(first);
    expect(bucket.downloads).toBe(1);
    vi.useRealTimers();
    db.docs.set("chiourim/deux", { slug: "deux", name: "Deux", published: true });
    await refreshSnapshot(0);
    vi.useFakeTimers({ now: Date.now() + 200_000 });
    expect(slugs(await getSnapshot())).toEqual(["un", "deux"]);
  });

  it("is rebuilt once or twice for a batch, and never misses its last change", async () => {
    const { refreshSnapshot, getSnapshot } = await store();
    const batch = Array.from({ length: 50 }, (_, i) => i);
    await Promise.all(
      batch.map(async (i) => {
        await new Promise((resolve) => setTimeout(resolve, i));
        db.docs.set(`chiourim/b${i}`, { slug: `b${i}`, name: `B${i}`, published: true });
        await refreshSnapshot(20);
      }),
    );
    expect(slugs(await getSnapshot())).toHaveLength(51);
    // 1 state + 51 lessons a build: far from fifty of them.
    expect(db.reads).toBeLessThan(51 * 6);
  });

  it("still answers without Storage, and reads the collection once", async () => {
    const { getSnapshot } = await store();
    const file = bucket.file.bind(bucket);
    const down = async () => {
      throw Object.assign(new Error("storage down"), { code: 503 });
    };
    bucket.file = (path) => ({ ...file(path), getMetadata: down, save: down });
    expect(slugs(await getSnapshot())).toEqual(["un"]);
    db.reads = 0;
    expect(slugs(await getSnapshot())).toEqual(["un"]);
    expect(db.reads).toBe(0);
  });

  it("is rebuilt although one call was refused", async () => {
    const { refreshSnapshot } = await store();
    const run = db.runTransaction.bind(db);
    let refused = false;
    db.runTransaction = (work) => {
      if (refused) return run(work);
      refused = true;
      return Promise.reject(new Error("unavailable"));
    };
    await refreshSnapshot(0);
    expect(bucket.files.has("chiourimIndex/catalog.json.gz")).toBe(true);
  });

  it("keeps the mark of a failed build for the next pass", async () => {
    const { refreshSnapshot, catchUpSnapshot, getSnapshot } = await store();
    const file = bucket.file.bind(bucket);
    bucket.file = (path) => ({
      ...file(path),
      save: async () => {
        throw new Error("storage down");
      },
    });
    await expect(refreshSnapshot(0)).rejects.toThrow("storage down");
    bucket.file = file;
    await catchUpSnapshot();
    expect(bucket.files.has("chiourimIndex/catalog.json.gz")).toBe(true);
    expect(slugs(await getSnapshot())).toEqual(["un"]);
    // Nothing left to do: the hourly pass reads one document and stops.
    db.reads = 0;
    await catchUpSnapshot();
    expect(db.reads).toBe(0);
  });
});
