import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  capture,
  failFile,
  installBrowser,
  layVerses,
  mountReader,
  requested,
  restoreFiles,
  setOnline,
  unmountReader,
} from "./mountReader";
import { setTranslationShown } from "../composables/useTranslation";
import { readingProgressService } from "../services/readingProgressService";
import { usePageForm } from "../composables/usePageForm";

/**
 * The reader mounted whole on real texts: what it shows for each kind of
 * text, and what it says of itself (title, address, events). Written before
 * the page was cut into pieces, and kept as it was through the cut.
 */

beforeEach(() => {
  installBrowser();
  setTranslationShown(false);
  usePageForm().set(false);
});
afterEach(() => {
  unmountReader();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const lines = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLElement>("[data-line]")].map((el) => Number(el.dataset.line));
const metaRobots = () => document.querySelector('meta[name="robots"]')?.getAttribute("content");
const canonical = () => document.querySelector('link[rel="canonical"]')?.getAttribute("href");
const opened = () => capture.mock.calls.filter(([event]) => event === "text_opened");

describe("a chapter of Mishna", () => {
  it("shows its mishnayot, numbered, and the way to its neighbors", async () => {
    const { host, text, button, router, click } = await mountReader(
      "/bibliotheque/michna/berakhot/2",
    );
    expect(text()).toContain("Chapitre 2");
    expect(lines(host)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(host.querySelector(".verse-num")?.textContent?.trim()).toBe("1");
    // Each mishna is a landmark of the reading menu.
    expect(host.querySelectorAll("[data-block-anchor]")).toHaveLength(8);

    await click(button("Suivant"));
    expect(router.currentRoute.value.path).toBe("/bibliotheque/michna/berakhot/3");
    expect(text()).toContain("Chapitre 3");
  });

  it("has nothing before the first chapter nor after the last", async () => {
    const first = await mountReader("/bibliotheque/michna/berakhot/1");
    expect(first.buttons("Précédent")).toHaveLength(0);
    expect(first.buttons("Suivant")).toHaveLength(2);
    unmountReader();
    const last = await mountReader("/bibliotheque/michna/berakhot/9");
    expect(last.buttons("Suivant")).toHaveLength(0);
    expect(last.buttons("Précédent")).toHaveLength(2);
  });

  it("lists its chapters when none is named", async () => {
    const { host, text, router, click } = await mountReader("/bibliotheque/michna/berakhot");
    expect(text()).toContain("9 passages");
    const rows = host.querySelectorAll("button.section-row");
    expect(rows).toHaveLength(9);
    await click(rows[4]);
    expect(router.currentRoute.value.path).toBe("/bibliotheque/michna/berakhot/5");
  });

  it("says who it is to the search engines, and counts its opening once", async () => {
    const { go } = await mountReader("/bibliotheque/michna/berakhot/2");
    expect(document.title).toMatch(/Berakhot/);
    expect(metaRobots()).toBe("index, follow");
    expect(canonical()).toBe("https://petite-jerusalem.fr/bibliotheque/michna/berakhot/2");
    expect(opened()).toEqual([
      [
        "text_opened",
        expect.objectContaining({
          text_id: 41,
          corpus: "Mishna",
          source: "library",
          session_slug: null,
        }),
      ],
    ]);
    await go("/bibliotheque/michna/berakhot/3");
    expect(canonical()).toBe("https://petite-jerusalem.fr/bibliotheque/michna/berakhot/3");
    // Another chapter of the same text is not another opening.
    expect(opened()).toHaveLength(1);
  });
});

describe("a chapter of Talmud", () => {
  it("runs on from daf to daf, each with its marker", async () => {
    const { host, text } = await mountReader("/bibliotheque/talmud/berakhot/1");
    expect(text()).toContain("Daf 2a");
    const markers = [...host.querySelectorAll("[data-block-anchor]")].map((el) =>
      el.textContent?.replace(/\s+/g, " ").trim(),
    );
    expect(markers.slice(0, 3)).toEqual(["Daf 2a", "Daf 2b", "Daf 3a"]);
  });

  it("opens on the daf of the day", async () => {
    await mountReader("/bibliotheque/talmud/berakhot/1");
    unmountReader();
    vi.mocked(Element.prototype.scrollIntoView).mockClear();
    vi.mocked(window.scrollTo).mockClear();
    const { host } = await mountReader("/bibliotheque/talmud/berakhot/1?daf=3a");
    await vi.waitFor(() => {
      const moved =
        vi.mocked(Element.prototype.scrollIntoView).mock.calls.length +
        vi.mocked(window.scrollTo).mock.calls.length;
      expect(moved).toBeGreaterThan(0);
    });
    expect(host.querySelector("[data-block-anchor]")).not.toBeNull();
  });

  it("takes the form of the printed page, and asks for its commentaries then only", async () => {
    const reader = await mountReader("/bibliotheque/talmud/berakhot/1");
    expect(requested.some((path) => path.includes("talmud-meforshim"))).toBe(false);
    await reader.click(reader.button("PageBêta"));
    expect(requested.some((path) => path.includes("talmud-meforshim"))).toBe(true);
    expect(capture).toHaveBeenCalledWith("page_form_toggled", {
      enabled: true,
      form: "daf",
      text_id: 1,
    });
  });
});

describe("a psalm", () => {
  it("is one text, without verse numbers, between its two neighbors", async () => {
    const { host, router, button, click, text } = await mountReader("/bibliotheque/tehilim/23");
    expect(lines(host).length).toBeGreaterThan(4);
    expect(host.querySelector(".verse-num")).toBeNull();
    await click(button("Tehilim 24 (כ״ד)"));
    expect(router.currentRoute.value.path).toBe("/bibliotheque/tehilim/24");
    expect(text()).toContain("Tehilim 24");
    expect(opened()).toHaveLength(2);
  });

  it("reads in phonetics", async () => {
    const { host, button, click } = await mountReader("/bibliotheque/tehilim/23");
    expect(host.querySelector(".reading-tl")).toBeNull();
    await click(button("AaPhonétique"));
    expect(host.querySelector(".reading-he")).toBeNull();
    expect(host.querySelector(".reading-tl")?.textContent?.trim()).toMatch(/[a-z]/i);
    expect(capture).toHaveBeenCalledWith("phonetic_toggled", { enabled: true });
  });

  it("offers to go on where one had stopped, and goes", async () => {
    readingProgressService.savePosition({
      textId: "221",
      section: null,
      line: 40,
      path: "/bibliotheque/tehilim/119",
      label: "Tehilim 119",
    });
    const { host, text, button, click } = await mountReader("/bibliotheque/tehilim/119");
    expect(text()).toContain("Reprendre votre lecture");
    await click(button("Reprendre"));
    expect(text()).not.toContain("Reprendre votre lecture");
    expect(capture).toHaveBeenCalledWith("reading_resumed", { text_id: 221, source: "banner" });
    await vi.waitFor(() =>
      expect(host.querySelector('[data-line="40"]')?.className).toContain("bg-primary/10"),
    );
  });

  it("remembers the first verse still in sight", async () => {
    const reader = await mountReader("/bibliotheque/tehilim/119");
    for (const y of [0, 12 * 400 + 10]) {
      layVerses(reader.host, 400, y);
      window.dispatchEvent(new Event("scroll"));
      await new Promise((done) => requestAnimationFrame(done));
      await reader.settle();
    }
    await vi.waitFor(
      () => expect(readingProgressService.getPosition("221")).toMatchObject({ line: 12 }),
      { timeout: 2000 },
    );
  });
});

describe("an office of the Sidour", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));

  it("follows the calendar", async () => {
    // A plain Wednesday of Tevet, then the second day of Hanukkah.
    vi.setSystemTime(new Date("2026-12-16T10:00:00+01:00"));
    const plain = await mountReader("/bibliotheque/sidour/chaharit");
    const without = plain.text().length;
    expect(plain.host.querySelectorAll(".verse-num")).toHaveLength(0);
    unmountReader();
    vi.setSystemTime(new Date("2026-12-07T10:00:00+01:00"));
    const hanukkah = await mountReader("/bibliotheque/sidour/chaharit");
    expect(hanukkah.text()).toMatch(/עַל הַנִּסִּים|וְעַל הַנִּסִּים/);
    expect(plain.text()).not.toBe(hanukkah.text());
    expect(without).toBeGreaterThan(5000);
  });

  it("brings the Torah reading of the week on a Thursday", async () => {
    vi.setSystemTime(new Date("2026-12-17T10:00:00+01:00"));
    await mountReader("/bibliotheque/sidour/chaharit");
    expect(requested.some((path) => path.startsWith("/texts/tanakh/"))).toBe(true);
  });

  it("offers neither bookmark nor resume, and leads from Min'ha to Arvit", async () => {
    vi.setSystemTime(new Date("2026-12-16T16:00:00+01:00"));
    const { host, text } = await mountReader("/bibliotheque/sidour/minha");
    expect(text()).not.toContain("Reprendre votre lecture");
    expect([...host.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toContain(
      "/bibliotheque/sidour/arvit",
    );
  });
});

describe("the translation", () => {
  it("comes under each verse, with its source, and goes", async () => {
    const reader = await mountReader("/bibliotheque/michna/berakhot/2");
    expect(requested.some((path) => path.includes("/traductions/fr/"))).toBe(false);
    await reader.click(reader.button("Traduction"));
    expect(reader.host.querySelectorAll(".reading-tr")).toHaveLength(8);
    expect(reader.text()).toContain("Traduction :");
    await reader.click(reader.button("Traduction"));
    expect(reader.host.querySelectorAll(".reading-tr")).toHaveLength(0);
  });

  it("says so when it could not be loaded, the Hebrew stays", async () => {
    setTranslationShown(true);
    failFile("/texts/traductions/fr/", "offline");
    const { host, text } = await mountReader("/bibliotheque/michna/shabbat/2");
    expect(text()).toContain("La traduction n'a pas pu être chargée");
    expect(lines(host).length).toBeGreaterThan(0);
  });
});

describe("without the network", () => {
  it("says so, and opens the text by itself once the network is back", async () => {
    setOnline(false);
    failFile("/texts/mishna/", "offline");
    const { host, text, settle } = await mountReader("/bibliotheque/michna/kilayim/1");
    expect(text()).toContain("Vous êtes hors connexion, et ce texte n'est pas sur cet appareil.");
    expect(lines(host)).toHaveLength(0);
    restoreFiles();
    setOnline(true);
    await settle();
    expect(text()).not.toContain("hors connexion");
    expect(lines(host).length).toBeGreaterThan(0);
  });

  it("says the text could not be loaded, and « Réessayer » brings it", async () => {
    failFile("/texts/mishna/", "offline");
    const { host, text, button, click } = await mountReader("/bibliotheque/michna/peah/1");
    expect(text()).toContain("Le texte n'a pas pu être chargé.");
    expect(lines(host)).toHaveLength(0);
    restoreFiles();
    await click(button("Réessayer"));
    expect(text()).not.toContain("Le texte n'a pas pu être chargé.");
    expect(lines(host).length).toBeGreaterThan(0);
  });

  it("says that a file is missing, which trying again would not bring", async () => {
    failFile("/texts/mishna/", 404);
    const { text, buttons } = await mountReader("/bibliotheque/michna/demai/1");
    expect(text()).toContain("Source non disponible");
    expect(buttons("Réessayer")).toHaveLength(0);
  });
});

describe("an address of no text", () => {
  it("says so", async () => {
    const { host, text } = await mountReader("/bibliotheque/michna/inconnu/1");
    expect(text()).toContain("Ce texte est introuvable.");
    expect(host.querySelector("main a.btn")?.getAttribute("href")).toBe("/bibliotheque");
    expect(opened()).toHaveLength(0);
  });
});
