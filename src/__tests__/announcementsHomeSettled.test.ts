import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Announcement, AnnouncementKind } from "../services/announcements";

/**
 * What the home page shows of the announcements is settled when it is drawn:
 * a card that came from the network afterwards pushed the whole page down.
 * The device remembers the last ones; newer ones wait for the next display,
 * an ongoing incident aside.
 */

const { getHome } = vi.hoisted(() => ({ getHome: vi.fn() }));
vi.mock("../services/announcementService", () => ({ announcementService: { getHome } }));

const announcement = (id: string, kind: AnnouncementKind = "news"): Announcement => ({
  id,
  kind,
  title: { fr: id },
  body: { fr: "" },
  published: true,
  publishedAt: new Date(Date.now() - 86_400_000),
  updatedAt: null,
  link: null,
  version: null,
  fixedIn: null,
  resolved: false,
  poll: null,
  notify: false,
  notifiedAt: null,
});

async function open() {
  vi.resetModules();
  const { useAnnouncements } = await import("../composables/useAnnouncements");
  const store = useAnnouncements();
  return { ...store, shown: () => store.highlights.value.map((h) => h.announcement.id) };
}

function hide(hidden: boolean): void {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("the announcements of the home page, once drawn", () => {
  beforeEach(() => {
    localStorage.clear();
    getHome.mockReset();
    hide(false);
  });

  it("are remembered: the next opening shows them before the network answers", async () => {
    getHome.mockResolvedValue([announcement("news")]);
    await (await open()).loadHome();
    getHome.mockReturnValue(new Promise(() => {}));
    const next = await open();
    expect(next.shown()).toEqual(["news"]);
    // The dates come back as dates: the ages are counted from them.
    expect(next.highlights.value[0].announcement.publishedAt).toBeInstanceOf(Date);
  });

  it("come in while the page is not on screen yet", async () => {
    getHome.mockResolvedValue([announcement("news")]);
    const store = await open();
    await store.prepareHome();
    expect(store.shown()).toEqual(["news"]);
  });

  it("wait for the next display when they arrive after it", async () => {
    getHome.mockResolvedValue([announcement("news")]);
    const store = await open();
    store.setHomeOnScreen(true);
    await store.loadHome();
    expect(store.shown()).toEqual([]);
    store.setHomeOnScreen(false);
    expect(store.shown()).toEqual(["news"]);
  });

  it("come in when the app is put aside, for its return", async () => {
    getHome.mockResolvedValue([announcement("news")]);
    const store = await open();
    store.setHomeOnScreen(true);
    await store.loadHome();
    hide(true);
    expect(store.shown()).toEqual(["news"]);
    store.setHomeOnScreen(false);
  });

  it("show an ongoing incident at once: it may explain what does not work", async () => {
    getHome.mockResolvedValue([announcement("down", "incident")]);
    const store = await open();
    store.setHomeOnScreen(true);
    await store.loadHome();
    expect(store.shown()).toEqual(["down"]);
    store.setHomeOnScreen(false);
  });

  it("do not hold the first display back when the network does not answer", async () => {
    vi.useFakeTimers();
    try {
      getHome.mockReturnValue(new Promise(() => {}));
      const store = await open();
      let drawn = false;
      void store.prepareHome().then(() => (drawn = true));
      await vi.advanceTimersByTimeAsync(900);
      expect(drawn).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignore a damaged memory", async () => {
    localStorage.setItem(
      "pj_announcements_home",
      JSON.stringify([{ id: "x" }, null, 3, { ...announcement("ok"), kind: "other" }]),
    );
    expect((await open()).shown()).toEqual([]);
    localStorage.setItem("pj_announcements_home", "{");
    expect((await open()).shown()).toEqual([]);
  });
});
