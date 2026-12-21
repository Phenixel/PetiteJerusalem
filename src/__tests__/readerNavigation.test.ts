import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  holdFiles,
  installBrowser,
  layVerses,
  makeReservation,
  makeSession,
  mountReader,
  unmountReader,
} from "./mountReader";

/**
 * What the reader carries from one address to the next, and what it does
 * while it is being left.
 */

beforeEach(installBrowser);
afterEach(() => {
  unmountReader();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function withSession() {
  const { sessionService } = await import("../services/sessionService");
  vi.spyOn(sessionService, "resolveSession").mockResolvedValue(
    makeSession({ type: "Mishna" as never }),
  );
}

describe("another chapter", () => {
  it("does not open on the verse one had arrived on, in a chain", async () => {
    await withSession();
    const reader = await mountReader("/lire/41/2?session=ma-chaine&verset=3");
    await reader.click(reader.button("Suivant"));
    const route = reader.router.currentRoute.value;
    expect(route.params.section).toBe("3");
    expect(route.query).toEqual({ session: "ma-chaine" });
  });

  it("does not come back to the list of chapters with the verse", async () => {
    await withSession();
    const reader = await mountReader("/lire/41/2?session=ma-chaine&verset=3");
    await reader.click(reader.button("Tous les passages"));
    expect(reader.router.currentRoute.value.fullPath).toBe("/lire/41?session=ma-chaine");
  });

  it("keeps the objective of Mon parcours, whose card waits at the end", async () => {
    const reader = await mountReader(
      "/bibliotheque/michna/berakhot/2?objectif=obj-1&avance=1&verset=3&utm_source=x",
    );
    await reader.click(reader.button("Suivant"));
    const route = reader.router.currentRoute.value;
    expect(route.path).toBe("/bibliotheque/michna/berakhot/3");
    expect(route.query).toEqual({ objectif: "obj-1", avance: "1" });
  });

  it("keeps the chain and leaves the verse when another text is opened", async () => {
    const { sessionService } = await import("../services/sessionService");
    vi.spyOn(sessionService, "resolveSession").mockResolvedValue(makeSession());
    const reader = await mountReader("/lire/103?session=ma-chaine&verset=2");
    await reader.click(reader.button("Tehilim 2 (ב)"));
    expect(reader.router.currentRoute.value.fullPath).toBe("/lire/104?session=ma-chaine");
  });
});

describe("opening a text", () => {
  it("from a list scrolled down does not lose the place to resume", async () => {
    const { readingProgressService } = await import("../services/readingProgressService");
    const scrollTo = async (y: number) => {
      Object.defineProperty(window, "scrollY", { value: y, configurable: true });
      window.dispatchEvent(new Event("scroll"));
      await new Promise((done) => requestAnimationFrame(done));
      await new Promise((done) => setTimeout(done, 0));
    };
    readingProgressService.savePosition({
      textId: "41",
      section: 2,
      line: 4,
      path: "/bibliotheque/michna/berakhot/2",
      label: "Berakhot",
    });
    const reader = await mountReader("/bibliotheque/michna/berakhot/2");
    await scrollTo(800);
    readingProgressService.savePosition({
      textId: "42",
      section: 1,
      line: 3,
      path: "/bibliotheque/michna/peah/1",
      label: "Peah",
    });
    // The other text, read before: it comes at once, the page goes to its top.
    await reader.router.push("/bibliotheque");
    await reader.router.push("/bibliotheque/michna/peah/1");
    await reader.settle();
    await scrollTo(0);
    await reader.go("/bibliotheque");
    expect(readingProgressService.getPosition("42")).toMatchObject({ line: 3 });
  });
});

describe("the page being left", () => {
  // PostHog, December 21, 2026: "Retour", then a siman touched 440 ms later
  // on the page that was going away.
  it("still knows its text once the address has moved on", async () => {
    await withSession();
    const reader = await mountReader("/lire/41?session=ma-chaine", { keepLeaving: true });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const chapter = [...reader.host.querySelectorAll("button.section-row")][1];
    await reader.go("/bibliotheque/halakha?livre=orah-haim");

    expect(reader.text()).not.toContain("Ce texte est introuvable.");
    expect(chapter.isConnected).toBe(true);
    // Used to throw « Missing required param "textId" ».
    await reader.click(chapter);
    expect(reader.router.currentRoute.value.path).toBe("/lire/41/2");
    expect(warn).not.toHaveBeenCalled();
  });

  it("does not load anything for the page that takes its place", async () => {
    const reader = await mountReader("/bibliotheque/michna/berakhot/2", { keepLeaving: true });
    const { requested } = await import("./mountReader");
    requested.length = 0;
    await reader.go("/bibliotheque/halakha");
    expect(reader.text()).toContain("Chapitre 2");
    expect(requested).toEqual([]);
  });
});

describe("the place one had reached", () => {
  async function readDownTo(line: number) {
    const reader = await mountReader("/bibliotheque/michna/berakhot/2");
    // From the top, then down: the scroll is measured once a frame, shared by
    // the whole page (useScrollFrame), and only a change of it counts.
    for (const y of [0, line * 200]) {
      layVerses(reader.host, 200, y);
      window.dispatchEvent(new Event("scroll"));
      await new Promise((done) => requestAnimationFrame(done));
      await reader.settle();
    }
    return reader;
  }
  const saved = async () => {
    const { readingProgressService } = await import("../services/readingProgressService");
    return readingProgressService.getPosition("41");
  };

  it("is kept when one goes away right after scrolling", async () => {
    const reader = await readDownTo(4);
    expect(await saved()).toBeNull();
    await reader.go("/bibliotheque/halakha");
    expect(await saved()).toMatchObject({ section: 2, line: 4 });
  });

  it("is kept when « Tous les passages » puts the page back at its top", async () => {
    const reader = await readDownTo(4);
    window.scrollTo = vi.fn(() => layVerses(reader.host, 200, 0)) as never;
    await reader.click(reader.button("Tous les passages"));
    expect(await saved()).toMatchObject({ section: 2, line: 4 });
  });
});

describe("the page one has left", () => {
  /** A draw whose reservation is only answered when `land` is called. */
  async function drawInFlight() {
    const { sessionService } = await import("../services/sessionService");
    const { reservationService } = await import("../services/reservationService");
    vi.spyOn(Math, "random").mockReturnValue(0);
    // Tehilim 1 is taken: the draw moves on to Tehilim 2.
    vi.spyOn(sessionService, "resolveSession").mockResolvedValue(
      makeSession({ reservations: [makeReservation({ chosenById: "other" })] }),
    );
    let land: (id: string) => void = () => {};
    const create = vi
      .spyOn(reservationService, "createReservation")
      .mockImplementation(() => new Promise((resolve) => (land = resolve)));
    const remove = vi
      .spyOn(reservationService, "deleteReservation")
      .mockResolvedValue(undefined as never);
    return { create, remove, land: (id: string) => land(id) };
  }

  it.each([false, true])("does not call the reader back (still drawn: %s)", async (keepLeaving) => {
    const { land } = await drawInFlight();
    const reader = await mountReader("/lire/103?session=ma-chaine&tirage=1", { keepLeaving });
    await reader.go("/bibliotheque");
    land("draw-1");
    await reader.settle();
    expect(reader.router.currentRoute.value.path).toBe("/bibliotheque");
  });

  it("reserves nothing for who left before the text arrived", async () => {
    const { create } = await drawInFlight();
    // A text no other test has opened: it comes from the files, held here.
    const release = holdFiles();
    const reader = await mountReader("/lire/47/1?session=ma-chaine&tirage=1", {
      keepLeaving: true,
      settled: false,
    });
    await reader.router.push("/bibliotheque");
    release();
    await reader.settle();
    expect(create).not.toHaveBeenCalled();
  });

  it("does not take the scroll of the next page for a reading", async () => {
    const { readingProgressService } = await import("../services/readingProgressService");
    const reader = await mountReader("/bibliotheque/michna/berakhot/2", { keepLeaving: true });
    readingProgressService.savePosition({
      textId: "41",
      section: 2,
      line: 4,
      path: "/bibliotheque/michna/berakhot/2",
      label: "Berakhot",
    });
    await reader.go("/bibliotheque");
    for (const y of [500, 0]) {
      layVerses(reader.host, 200, y);
      window.dispatchEvent(new Event("scroll"));
      await new Promise((done) => requestAnimationFrame(done));
      await reader.settle();
    }
    unmountReader();
    expect(readingProgressService.getPosition("41")).toMatchObject({ line: 4 });
  });
});
