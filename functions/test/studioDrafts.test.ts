/** What the studio reads besides the public lessons: only what is its author's. */
import { beforeEach, expect, it, vi } from "vitest";
import { FakeBucket, FakeFirestore } from "./fakeFirebase";

const fake = vi.hoisted(() => ({ db: null as unknown, bucket: null as unknown }));
vi.mock("firebase-admin/firestore", () => ({ getFirestore: () => fake.db, FieldValue: {} }));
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
