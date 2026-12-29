import { beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import textStudiesJson from "../datas/textStudies.json";
import type { TextStudiesJson } from "../models/models";

/**
 * The translation in the library reaches the commentaries: with the setting
 * on, the commentaries that have a translation (Rashi on the Tanakh, the
 * Bartenura, some of those of the Shulchan Arukh) carry it in the study
 * panel, in the language the reader would take; the others stay in Hebrew
 * without failing. And every page that reads
 * texts one after the other (DailyReadingItem, which follows the setting)
 * offers the « Translation » command in its reading menu: otherwise a
 * translation turned on elsewhere shows there without a way to turn it off.
 */

const PUBLIC = resolve(__dirname, "../../public");
const SRC = resolve(__dirname, "..");

const { fetchTextResponse } = vi.hoisted(() => ({ fetchTextResponse: vi.fn() }));
vi.mock("../services/offlineTextStore", () => ({
  fetchTextResponse,
  fetchCompanionResponse: fetchTextResponse,
  readableNow: () => true,
}));

/** Serves the repository's text files, as the site would. */
async function serve(path: string): Promise<Response> {
  const file = resolve(PUBLIC, `.${path}`);
  if (!existsSync(file)) return new Response("", { status: 404 });
  return new Response(readFileSync(file, "utf8"));
}

const entries = (textStudiesJson as TextStudiesJson).textStudies;
const berechit = entries.find((e) => e.id === 264)!;
const josue = entries.find((e) => e.type === "Tanakh" && e.livre === "Nevi'im (Prophets)")!;

const prefer = (lang: string) => (available: readonly string[]) =>
  available.includes(lang) ? lang : null;

describe("Rashi in the study panel, translation on", () => {
  beforeEach(() => {
    vi.resetModules();
    fetchTextResponse.mockReset();
    fetchTextResponse.mockImplementation(serve);
  });

  it("carries the French translation under each comment of Bereshit, with its AI source", async () => {
    const { loadTanakhRashi } = await import("../services/textService");
    const { groups, sources } = await loadTanakhRashi(berechit, prefer("fr"));
    const first = groups.flat(2)[0];
    expect(first.lead).toMatch(/^בראשית/);
    expect(first.tr).toMatch(/^<b>Au commencement\.<\/b>/);
    expect(sources.some((source) => source.ai)).toBe(true);
  });

  it("takes English when it is the language picked", async () => {
    const { loadTanakhRashi } = await import("../services/textService");
    const { groups, sources } = await loadTanakhRashi(berechit, prefer("en"));
    expect(groups.flat(2)[0].tr).toBeTruthy();
    expect(sources.some((source) => source.ai)).toBe(false);
  });

  it("stays in Hebrew when the translation is off", async () => {
    const { loadTanakhRashi } = await import("../services/textService");
    const { groups, sources } = await loadTanakhRashi(berechit, null);
    expect(groups.flat(2).some((comment) => comment.tr)).toBe(false);
    expect(sources).toEqual([]);
  });

  it("translates Rashi on the Nach, a psalm read alone included", async () => {
    const { loadTanakhRashi } = await import("../services/textService");
    for (const lang of ["en", "fr"]) {
      const { groups, sources } = await loadTanakhRashi(josue, prefer(lang));
      expect(groups.flat(2)[0].tr, `${lang}`).toBeTruthy();
      expect(
        sources.some((source) => source.ai),
        `${lang}`,
      ).toBe(lang === "fr");
    }
    const psalm = entries.find((e) => e.type === "Tehilim" && e.link.endsWith("Psalms.23"))!;
    const { groups } = await loadTanakhRashi(psalm, prefer("en"));
    expect(groups.flat(2).map((c) => c.tr ?? "")).toEqual(
      expect.arrayContaining([expect.stringMatching(/A song of David/i)]),
    );
  });

  it("translates the Bartenura, and leaves the Tosafot Yom Tov in Hebrew", async () => {
    const { loadMishnaMeforshim } = await import("../services/textService");
    const berakhot = entries.find((e) => e.link.endsWith("Mishnah_Berakhot"))!;
    const { meforshim, sources } = await loadMishnaMeforshim(berakhot, prefer("en"));
    expect(meforshim.bartenura[0][0][0].tr).toBeTruthy();
    expect(meforshim.tosafotYomTov.flat(2).some((comment) => comment.tr)).toBe(false);
    expect(sources.map((source) => source.by)).toEqual(["Robert Alpert"]);
    // Off, nothing is asked for.
    const off = await loadMishnaMeforshim(berakhot, null);
    expect(off.meforshim.bartenura.flat(2).some((comment) => comment.tr)).toBe(false);
    expect(off.sources).toEqual([]);
  });

  it("puts each translated comment of the Shulchan Arukh under its own siman", async () => {
    const { loadHalakhaMeforshim } = await import("../services/textService");
    const hanhaga = entries.find((e) => e.type === "Halakha" && e.id === 500)!;
    const { meforshim, sources } = await loadHalakhaMeforshim(hanhaga, 1, prefer("en"));
    const [first] = meforshim.mishnaBerura[0];
    expect(first.n).toBe(1);
    expect(first.tr).toMatch(/^In order to serve his Creator/);
    expect(sources.map((source) => source.by)).toEqual(["Sefaria Community"]);
  });
});

describe("the « Translation » command on the pages that read texts one after the other", () => {
  /** The .vue files of src/views, recursively. */
  const views = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
      d.isDirectory()
        ? views(resolve(dir, d.name))
        : d.name.endsWith(".vue")
          ? [resolve(dir, d.name)]
          : [],
    );

  const pages = views(resolve(SRC, "views")).filter((file) => {
    const source = readFileSync(file, "utf8");
    return source.includes("<DailyReadingItem") && source.includes("<ReadingMenu");
  });

  it("finds the pages concerned", () => {
    expect(pages.map((file) => file.split("/").pop())).toEqual(
      expect.arrayContaining(["ChneiMikraPage.vue", "TehilimDayPage.vue"]),
    );
  });

  it.each(pages.map((file) => [file.split("/src/")[1], file]))(
    "%s gives its reading menu the translation languages",
    (_name, file) => {
      const menu = readFileSync(file, "utf8").match(/<ReadingMenu\b[^>]*>/)?.[0] ?? "";
      expect(menu).toContain(':translation-langs="');
      expect(menu).toContain(':translation-lang="');
    },
  );
});
