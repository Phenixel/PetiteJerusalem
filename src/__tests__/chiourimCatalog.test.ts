import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildDescriptions, buildIndex } from "../../functions/src/chiourimIndex";
import type { Catalog } from "../../functions/src/chiourimSeo";

/**
 * Which source each page reads. The whole `chiourim` collection (2,104
 * documents, 4.6 MB) went to every list, every lesson and the home page.
 */

const fake = vi.hoisted(() => ({
  repository: {
    fetchAll: vi.fn(),
    fetchBySlug: vi.fn(),
    fetchBySlugs: vi.fn(),
    fetchBySerie: vi.fn(),
    fetchByAuteur: vi.fn(),
    fetchByTexte: vi.fn(),
  },
  getDocs: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  saved: new Map<string, unknown>(),
}));

vi.mock("../firebase/firestore", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, name: string) => name,
  doc: (_db: unknown, ...path: string[]) => path.join("/"),
  increment: (by: number) => ({ increment: by }),
  getDocs: fake.getDocs,
  getDoc: fake.getDoc,
  setDoc: fake.setDoc,
  updateDoc: fake.updateDoc,
}));
vi.mock("../repositories/chiourFirestoreRepository", () => ({
  chiourFirestoreRepository: fake.repository,
}));
vi.mock("../services/savedFile", () => ({
  saveFile: async (name: string, value: unknown) => void fake.saved.set(name, value),
  readSavedFile: async (name: string) => fake.saved.get(name) ?? null,
}));

const lesson = (slug: string, over = {}) => ({
  slug,
  name: slug,
  description: `Sur ${slug}`,
  auteur: "Rav Lévy",
  auteurId: "Rav-Lévy",
  serieId: null as string | null,
  episode: null as number | null,
  categories: [],
  niveau: null,
  mediaUrl: null,
  duration: null,
  fileSize: null,
  texteId: null,
  texteChapitre: null,
  createdAt: null,
  updatedAt: null,
  ...over,
});
const catalog: Catalog = {
  chiourim: [
    lesson("deux", { serieId: "s", episode: 2 }),
    lesson("un", { serieId: "s", episode: 1 }),
    lesson("seul", { auteur: "Rav Autre", auteurId: "Rav-Autre" }),
  ],
  series: new Map([["s", { id: "s", name: "Série", description: "", updatedAt: null }]]),
  auteurs: new Map(),
};
/** The same lesson as Firestore gives it. */
const read = (slug: string) => ({
  ...catalog.chiourim.find((c) => c.slug === slug)!,
  mediaUrl: "",
  addedAt: null,
});

let site: "light" | "old" | "down";
let online: boolean;
const asked = vi.fn();

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  sessionStorage.clear();
  fake.saved.clear();
  site = "light";
  online = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  vi.stubGlobal("fetch", async (address: string) => {
    asked(address);
    if (!online || site === "down") throw new TypeError("Failed to fetch");
    if (site === "old") {
      return new Response("<!doctype html>", { headers: { "content-type": "text/html" } });
    }
    const body = address.includes("descriptions")
      ? buildDescriptions(catalog, 1)
      : buildIndex(catalog, 1);
    return new Response(JSON.stringify(body), {
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  });
});

const services = async () => ({
  ...(await import("../services/chiourService")),
  ...(await import("../services/serieService")),
});
const slugs = (list: { slug: string }[] | undefined) => list?.map((c) => c.slug);

describe("with the light file", () => {
  it("no list reads Firestore, and the file is asked for once", async () => {
    const { chiourService, serieService } = await services();
    const [all, series, episodes, author, begun] = await Promise.all([
      chiourService.getAllChiourim(),
      serieService.getAllSeries(),
      chiourService.getChiourimOfSerie("s"),
      chiourService.getChiourimOfAuteur("Rav-Autre"),
      chiourService.getChiourimToResume(["un"]),
    ]);
    expect(slugs(all)).toEqual(["deux", "seul", "un"]);
    expect(series.map((s) => s.name)).toEqual(["Série"]);
    expect(slugs(episodes)).toEqual(["un", "deux"]);
    expect(author).toMatchObject({ auteur: "Rav Autre", chiourim: [{ slug: "seul" }] });
    expect(begun).toHaveLength(3);
    expect(asked).toHaveBeenCalledTimes(1);
    for (const read of Object.values(fake.repository)) expect(read).not.toHaveBeenCalled();
    expect(fake.getDocs).not.toHaveBeenCalled();
  });

  it("one lesson costs one document, for its description", async () => {
    const { chiourService } = await services();
    await chiourService.getAllChiourim();
    fake.repository.fetchBySlug.mockResolvedValue(read("un"));
    expect((await chiourService.getChiourBySlug("un"))?.description).toBe("Sur un");
    expect((await chiourService.getChiourBySlug("un"))?.description).toBe("Sur un");
    expect(fake.repository.fetchBySlug).toHaveBeenCalledTimes(1);
  });

  it("a search reads the descriptions once asked to", async () => {
    const { chiourService } = await services();
    const all = await chiourService.getAllChiourim();
    expect(chiourService.filterBySearch(all, "sur seul", [])).toEqual([]);
    expect(await chiourService.completeDescriptions(all)).toBe(true);
    expect(slugs(chiourService.filterBySearch(all, "sur seul", []))).toEqual(["seul"]);
    expect(await chiourService.completeDescriptions(all)).toBe(false);
  });

  it("a lesson the descriptions do not know yet keeps its page's reading", async () => {
    const { chiourService } = await services();
    const all = await chiourService.getAllChiourim();
    const recent = { ...all[0]!, slug: "récent" };
    expect(await chiourService.completeDescriptions([recent])).toBe(true);
    expect(recent.description).toBeNull();
    // Looked up once, not at every letter.
    expect(await chiourService.completeDescriptions([recent])).toBe(false);
  });

  it("a lesson read while the catalog arrives is not in it twice", async () => {
    const { chiourService } = await services();
    let answer!: (lesson: ReturnType<typeof read>) => void;
    fake.repository.fetchBySlug.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const single = chiourService.getChiourBySlug("un");
    const all = await chiourService.getAllChiourim();
    answer(read("un"));
    await single;
    expect(slugs(all)?.filter((slug) => slug === "un")).toHaveLength(1);
  });

  it("whoever just changed a lesson reads Firestore, not the file", async () => {
    const { chiourService } = await services();
    await chiourService.getAllChiourim();
    chiourService.invalidateCache();
    fake.repository.fetchAll.mockResolvedValue([read("un")]);
    expect(slugs(await chiourService.getAllChiourim())).toEqual(["un"]);
  });
});

describe.each(["old", "down"] as const)("without it (server %s)", (state) => {
  beforeEach(() => {
    site = state;
  });

  it("each page reads only what it shows", async () => {
    const { chiourService } = await services();
    fake.repository.fetchBySerie.mockResolvedValue([read("deux"), read("un")]);
    fake.repository.fetchByAuteur.mockResolvedValue([read("seul")]);
    fake.repository.fetchBySlugs.mockResolvedValue([read("un")]);
    expect(slugs(await chiourService.getChiourimOfSerie("s"))).toEqual(["un", "deux"]);
    expect((await chiourService.getChiourimOfAuteur("Rav-Autre"))?.auteur).toBe("Rav Autre");
    // With its series: the player goes on in it.
    expect(slugs(await chiourService.getChiourimToResume(["un"]))).toEqual(["un", "deux"]);
    expect(fake.repository.fetchAll).not.toHaveBeenCalled();
  });

  it("the catalog still opens, from Firestore", async () => {
    const { chiourService } = await services();
    fake.repository.fetchAll.mockResolvedValue([read("un")]);
    expect(slugs(await chiourService.getAllChiourim())).toEqual(["un"]);
  });

  it("an author renamed since is found in the whole catalog", async () => {
    const { chiourService } = await services();
    fake.repository.fetchByAuteur.mockResolvedValue([]);
    fake.repository.fetchAll.mockResolvedValue([read("seul")]);
    expect((await chiourService.getChiourimOfAuteur("Rav-Autre"))?.auteur).toBe("Rav Autre");
    expect(await chiourService.getChiourimOfAuteur("Personne")).toBeNull();
  });
});

describe("offline", () => {
  it("opens the last catalog read, and takes the new one once back", async () => {
    await (await services()).chiourService.getAllChiourim();
    vi.resetModules();
    online = false;
    const { chiourService, serieService } = await services();
    expect(await chiourService.getAllChiourim()).toHaveLength(3);
    expect(await serieService.getAllSeries()).toHaveLength(1);
    asked.mockClear();
    online = true;
    expect(chiourService.isCacheStale()).toBe(true);
    await chiourService.getAllChiourim();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(chiourService.isCacheStale()).toBe(false);
  });

  it("says so when nothing was ever read, instead of an empty catalog", async () => {
    online = false;
    const { chiourService } = await services();
    fake.repository.fetchAll.mockRejectedValue(new Error("offline"));
    await expect(chiourService.getAllChiourim()).rejects.toThrow("offline");
  });
});

describe("a network that answers nothing", () => {
  const nothing = { docs: [], metadata: { fromCache: true } };

  it("keeps the series of the device's copy, with their episodes", async () => {
    await (await services()).chiourService.getAllChiourim();
    vi.resetModules();
    site = "down";
    fake.getDocs.mockResolvedValue(nothing);
    const { serieService } = await services();
    expect(await serieService.getAllSeries()).toHaveLength(1);
  });

  it("is an error for the series, not an absence of series", async () => {
    site = "down";
    fake.getDocs.mockResolvedValue(nothing);
    const { serieService } = await services();
    await expect(serieService.getAllSeries()).rejects.toThrow("offline");
  });
});

describe("a view", () => {
  it("is counted apart from the lesson, once per visit", async () => {
    const { chiourService } = await services();
    fake.setDoc.mockResolvedValue(undefined);
    chiourService.registerView("un");
    chiourService.registerView("un");
    await Promise.resolve();
    expect(fake.setDoc.mock.calls).toEqual([
      ["chiourViews/un", { views: { increment: 1 } }, { merge: true }],
    ]);
    expect(fake.updateDoc).not.toHaveBeenCalled();
  });

  it("goes on the lesson while the rules do not know its place", async () => {
    const { chiourService } = await services();
    fake.setDoc.mockRejectedValue({ code: "permission-denied" });
    fake.updateDoc.mockResolvedValue(undefined);
    chiourService.registerView("un");
    await vi.waitFor(() =>
      expect(fake.updateDoc).toHaveBeenCalledWith("chiourim/un", { views: { increment: 1 } }),
    );
  });
});
