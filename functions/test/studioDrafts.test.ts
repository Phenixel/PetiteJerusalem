/** What the studio reads besides the public lessons: only what is its author's. */
import { beforeEach, expect, it, vi } from "vitest";
import { FakeBucket, FakeFirestore } from "./fakeFirebase";

const fake = vi.hoisted(() => ({ db: null as unknown, bucket: null as unknown }));
vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => fake.db,
  FieldValue: { serverTimestamp: () => 0 },
}));
vi.mock("../src/bucket", () => ({ bucket: () => fake.bucket }));

const TOKEN = "0a".repeat(32);
let db: FakeFirestore;

beforeEach(() => {
  vi.resetModules();
  fake.db = db = new FakeFirestore();
  fake.bucket = new FakeBucket();
  db.docs.set(`studioTokens/${TOKEN}`, { active: true, auteurId: "rav" });
  for (let i = 0; i < 500; i += 1) {
    db.docs.set(`chiourim/autre-${i}`, { name: "x", auteurId: "autre", published: true });
    db.docs.set(`chiourViews/autre-${i}`, { views: 9 });
  }
});

async function list() {
  const { studioListDrafts } = await import("../src/studio");
  // The catalog's snapshot is made once for everyone: not counted below.
  await (await import("../src/chiourimIndexStore")).getSnapshot();
  db.reads = 0;
  return studioListDrafts.run({ data: { token: TOKEN } } as never);
}

it("counts the views of the author's lessons without reading all the others", async () => {
  for (const slug of ["un", "deux", "jamais"])
    db.docs.set(`chiourim/${slug}`, { name: slug, auteurId: "rav", published: true });
  db.docs.set("chiourViews/un", { views: 4 });
  db.docs.set("chiourViews/deux", { views: 1 });
  db.docs.set("chiourimDrafts/bientot", { slug: "bientot", name: "Bientôt", auteurId: "rav" });
  const result = await list();
  expect(result.views).toEqual({ un: 4, deux: 1 });
  expect(result.drafts.map((d) => (d as { slug?: string }).slug)).toEqual(["bientot"]);
  expect(db.reads).toBeLessThan(10);
});

it("opens for an author who has no lesson yet", async () => {
  expect(await list()).toEqual({ drafts: [], views: {} });
});

const reorder = async (slugs: string[]) =>
  (await import("../src/studio")).studioReorderSerie.run({
    data: { token: TOKEN, serieId: "serie", slugs },
  } as never);
const episodes = () =>
  Object.fromEntries(
    [...db.docs].filter(([, d]) => d.serieId === "serie").map(([path, d]) => [path, d.episode]),
  );

/** Two lessons online and two drafts, one of them without a number. */
function seedSerie() {
  const lesson = { auteurId: "rav", serieId: "serie" };
  db.docs.set("series/serie", { auteurId: "rav" });
  db.docs.set("chiourim/un", { ...lesson, episode: 1 });
  db.docs.set("chiourim/deux", { ...lesson, episode: 2 });
  db.docs.set("chiourimDrafts/quatre", { ...lesson, episode: null });
  db.docs.set("chiourimDrafts/trois", { ...lesson, episode: 3 });
}

it("reorders drafts and published lessons together", async () => {
  seedSerie();
  await reorder(["trois", "un", "quatre", "deux"]);
  expect(episodes()).toEqual({
    "chiourimDrafts/trois": 1,
    "chiourim/un": 2,
    "chiourimDrafts/quatre": 3,
    "chiourim/deux": 4,
  });
});

// The app up to 4.2.0 reads no draft: it cannot send them.
it("puts the drafts the author's app does not see after the others", async () => {
  seedSerie();
  expect(await reorder(["deux", "un"])).toEqual({ count: 4 });
  expect(episodes()).toEqual({
    "chiourim/deux": 1,
    "chiourim/un": 2,
    "chiourimDrafts/trois": 3,
    "chiourimDrafts/quatre": 4,
  });
});

it("still refuses a list that forgets a published lesson, or names a foreign one", async () => {
  seedSerie();
  const before = episodes();
  await expect(reorder(["un", "trois", "quatre"])).rejects.toThrow("Rechargez la page");
  await expect(reorder(["un", "deux", "autre-1"])).rejects.toThrow("Rechargez la page");
  expect(episodes()).toEqual(before);
});
