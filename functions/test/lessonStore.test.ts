/** Where a lesson lives: a draft and its audio are never where the public reads. */
import { beforeEach, describe, expect, it } from "vitest";
import { lessonStore } from "../src/lessonStore";
import { setPublished } from "../src/lessonPublishing";
import { FakeBucket, FakeFirestore } from "./fakeFirebase";

let db: FakeFirestore;
let bucket: FakeBucket;
let store: ReturnType<typeof lessonStore>;

const publicPaths = () => [
  ...[...db.docs.keys()].filter((p) => p.startsWith("chiourim/")),
  ...[...bucket.files.keys()].filter((p) => p.startsWith("chiourim/")),
];

beforeEach(() => {
  db = new FakeFirestore();
  bucket = new FakeBucket();
  store = lessonStore({ db, bucket, serverTimestamp: () => "now" });
});

/** A draft with its audio in place. */
async function draft(name = "Cours") {
  const slug = await store.reserve(name, () => ({ name, auteurId: "rav" }));
  const path = `chiourimDrafts/${slug}/audio.mp3`;
  bucket.put(path, 42);
  await db
    .collection("chiourimDrafts")
    .doc(slug)
    .update(await store.audioFields(path));
  return slug;
}

describe("a slug", () => {
  it("is given once, even to lessons sent together", async () => {
    db.docs.set("chiourim/Cours", { name: "already online", published: true });
    const slugs = await Promise.all(
      ["a", "b", "c"].map((from) => store.reserve("Cours", () => ({ from }))),
    );
    expect([...slugs].sort()).toEqual(["Cours-2", "Cours-3", "Cours-4"]);
    expect(db.docs.get("chiourim/Cours")).toMatchObject({ name: "already online" });
    slugs.forEach((slug, i) =>
      expect(db.docs.get(`chiourimDrafts/${slug}`)).toMatchObject({
        slug,
        from: ["a", "b", "c"][i],
        published: false,
      }),
    );
  });
});

describe("a draft", () => {
  it("leaves nothing in the public places until it is published", async () => {
    const slug = await draft();
    expect(publicPaths()).toEqual([]);
    await store.publish(slug);
    expect(publicPaths()).toEqual(["chiourim/Cours", "chiourim/Cours/audio.mp3"]);
    expect(db.docs.has("chiourimDrafts/Cours")).toBe(false);
    expect(bucket.files.has("chiourimDrafts/Cours/audio.mp3")).toBe(false);
    expect(db.docs.get("chiourim/Cours")).toMatchObject({
      name: "Cours",
      published: true,
      audioPath: "chiourim/Cours/audio.mp3",
      fileSize: 42,
      createdAt: "now",
    });
  });

  it("goes back out of reach when taken offline, with a new audio address", async () => {
    const slug = await draft();
    await store.publish(slug);
    const open = db.docs.get("chiourim/Cours")!.mediaUrl as string;
    await store.unpublish(slug);
    expect(publicPaths()).toEqual([]);
    const hidden = db.docs.get("chiourimDrafts/Cours")!;
    expect(hidden.published).toBe(false);
    const token = (url: string) => new URL(url).searchParams.get("token");
    expect(token(hidden.mediaUrl as string)).not.toBe(token(open));
    expect(bucket.files.get("chiourimDrafts/Cours/audio.mp3")?.token).toBe(
      token(hidden.mediaUrl as string),
    );
  });

  it("from before the drafts' own collection is moved, published or left as asked", async () => {
    for (const slug of ["old", "kept"]) {
      bucket.put(`chiourim/${slug}/audio.m4a`);
      db.docs.set(`chiourim/${slug}`, {
        name: slug,
        published: false,
        audioPath: `chiourim/${slug}/audio.m4a`,
        mediaUrl: "https://x/?token=t",
      });
    }
    expect((await store.find("old"))?.legacy).toBe(true);
    await store.unpublish("old");
    expect(db.docs.get("chiourimDrafts/old")).toMatchObject({
      audioPath: "chiourimDrafts/old/audio.m4a",
    });
    await store.publish("kept");
    expect(db.docs.get("chiourim/kept")).toMatchObject({ published: true });
    expect(publicPaths()).toEqual(["chiourim/kept", "chiourim/kept/audio.m4a"]);
  });
});

describe("a move that cannot be done", () => {
  it("never replaces a lesson already online", async () => {
    const slug = await draft();
    db.docs.set("chiourim/Cours", { name: "another", published: true });
    bucket.put("chiourim/Cours/audio.mp3", 7);
    await expect(store.publish(slug)).rejects.toMatchObject({ code: "already-exists" });
    expect(bucket.files.get("chiourim/Cours/audio.mp3")?.size).toBe(7);
    expect(db.docs.get("chiourim/Cours")).toMatchObject({ name: "another" });
    expect(bucket.files.has("chiourimDrafts/Cours/audio.mp3")).toBe(true);
  });

  it("keeps a draft whose audio is gone, but always takes a lesson offline", async () => {
    const slug = await draft();
    bucket.files.clear();
    await expect(store.publish(slug)).rejects.toMatchObject({ code: "audio-missing" });
    expect(db.docs.has("chiourimDrafts/Cours")).toBe(true);

    db.docs.set("chiourim/lost", {
      name: "lost",
      published: true,
      audioPath: "chiourim/lost/audio.mp3",
    });
    await store.unpublish("lost");
    expect(db.docs.has("chiourim/lost")).toBe(false);
  });

  it("copies again when the audio was replaced meanwhile", async () => {
    const slug = await draft();
    const file = bucket.file.bind(bucket);
    let replaced = false;
    bucket.file = (path: string) => {
      const real = file(path);
      return {
        ...real,
        copy: async (target: { path: string }) => {
          await real.copy(target);
          if (replaced) return;
          replaced = true;
          bucket.put(path, 99);
          await db
            .collection("chiourimDrafts")
            .doc(slug)
            .update(await store.audioFields(path));
        },
      };
    };
    await store.publish(slug);
    expect(bucket.files.get("chiourim/Cours/audio.mp3")?.size).toBe(99);
  });

  it("does not hold back the rest of a batch", async () => {
    await draft("un");
    await draft("deux");
    const result = await setPublished(store, ["un", "absent", "deux"], true);
    expect([...result.done].sort()).toEqual(["deux", "un"]);
    expect(result.failed).toEqual([{ slug: "absent", reason: "not-found" }]);
  });
});
