import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick } from "vue";

/**
 * The home page is drawn once, whole: its parts are chunks of their own, and
 * each one that arrived after the first frame pushed down what was under it
 * (a layout shift of 0.28 to 0.66 on a phone). The route loads them first.
 */

const state = vi.hoisted(() => ({
  native: false,
  resolved: false,
  user: null as { uid: string } | null,
  holiday: null as { id: string } | null,
  prepareHome: vi.fn(async () => {}),
}));

vi.mock("../composables/useNativeApp", () => ({
  get isNativeApp() {
    return state.native;
  },
  appPlatform: "web",
}));
vi.mock("../firebase/core", () => ({
  auth: {
    get currentUser() {
      return state.user;
    },
  },
}));
vi.mock("../services/authService", () => ({
  authService: { isAuthResolved: () => state.resolved },
}));
vi.mock("../composables/useHolidayTheme", () => ({
  activeHolidayTheme: {
    get value() {
      return state.holiday;
    },
  },
}));
vi.mock("../composables/useAnnouncements", () => ({
  useAnnouncements: () => ({ prepareHome: state.prepareHome }),
}));

const { stub } = vi.hoisted(() => ({
  stub: (name: string) => () => ({ __esModule: true, default: { name, render: () => name } }),
}));
vi.mock("../components/ZmanimCard.vue", stub("ZmanimCard"));
vi.mock("../components/HomeOngoing.vue", stub("HomeOngoing"));
vi.mock("../components/OccasionsBanner.vue", stub("OccasionsBanner"));
vi.mock("../components/SidourNowCard.vue", stub("SidourNowCard"));
vi.mock("../components/home/HomeMomentCard.vue", stub("HomeMomentCard"));
vi.mock("../components/home/HomeShowcase.vue", stub("HomeShowcase"));
vi.mock("../components/announcements/AnnouncementsBanner.vue", stub("AnnouncementsBanner"));
vi.mock("../components/parcours/home/ParcoursHub.vue", stub("ParcoursHub"));
vi.mock("../components/parcours/home/HomeLamp.vue", stub("HomeLamp"));
vi.mock("../components/parcours/home/HomeShelf.vue", stub("HomeShelf"));
vi.mock("../components/parcours/home/HomeHebrewDate.vue", stub("HomeHebrewDate"));
vi.mock("../components/HomePinnedBooks.vue", stub("HomePinnedBooks"));
vi.mock("../components/chiourim/HomeListeningResume.vue", stub("HomeListeningResume"));
vi.mock("../components/holiday/HanoukkiaLive.vue", stub("HanoukkiaLive"));

const VISITOR = [
  "AnnouncementsBanner",
  "HomeMomentCard",
  "HomeOngoing",
  "HomeShowcase",
  "OccasionsBanner",
  "ZmanimCard",
];
const DASHBOARD = [
  "AnnouncementsBanner",
  "HomeHebrewDate",
  "HomeLamp",
  "HomeOngoing",
  "HomeShelf",
  "OccasionsBanner",
  "ParcoursHub",
  "SidourNowCard",
  "ZmanimCard",
];

describe("the parts of the home page", () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    Object.assign(state, { native: false, resolved: false, user: null, holiday: null });
    state.prepareHome.mockReset().mockResolvedValue(undefined);
  });

  it("are drawn in the same frame as the page, once loaded", async () => {
    const { loadHomePage, ZmanimCard } = await import("../components/home/homeParts");
    await loadHomePage();
    const root = document.createElement("div");
    const app = createApp({ render: () => h(ZmanimCard) });
    app.mount(root);
    // No tick awaited: the part is there in the very first render.
    expect(root.textContent).toBe("ZmanimCard");
    app.unmount();
  });

  it("would come a frame late without the route's guard", async () => {
    const { ZmanimCard } = await import("../components/home/homeParts");
    const root = document.createElement("div");
    const app = createApp({ render: () => h(ZmanimCard) });
    app.mount(root);
    expect(root.textContent).toBe("");
    await nextTick();
    app.unmount();
  });

  /** The parts the page waits for, by name. */
  async function awaited(): Promise<string[]> {
    vi.resetModules();
    const { accountExpected, neededParts } = await import("../components/home/homeParts");
    return neededParts(state.native || accountExpected())
      .map(({ name }) => name)
      .sort();
  }

  it("are the visitor's on the site without an account", async () => {
    expect(await awaited()).toEqual(VISITOR);
  });

  it("are the dashboard's in the app, and for the account the device remembers", async () => {
    state.native = true;
    expect(await awaited()).toEqual(DASHBOARD);
    state.native = false;
    localStorage.setItem("pj-last-user", JSON.stringify({ id: "u", name: "Test" }));
    expect(await awaited()).toEqual(DASHBOARD);
  });

  it("follow Firebase's verdict once it is in, not the remembered account", async () => {
    localStorage.setItem("pj-last-user", JSON.stringify({ id: "u", name: "Test" }));
    state.resolved = true;
    const { accountExpected } = await import("../components/home/homeParts");
    expect(accountExpected()).toBe(false);
    state.user = { uid: "u" };
    expect(accountExpected()).toBe(true);
  });

  it("leave out the hidden blocks, and add the 'hanoukkia at 'Hanouka", async () => {
    state.native = true;
    state.holiday = { id: "hanouka" };
    localStorage.setItem(
      "pj_home_layout",
      JSON.stringify({ order: ["horaires", "livres"], hidden: ["volumes", "portes", "dates"] }),
    );
    const names = await awaited();
    expect(names).toContain("HanoukkiaLive");
    expect(names).toContain("HomePinnedBooks");
    expect(names).not.toContain("HomeShelf");
    expect(names).not.toContain("OccasionsBanner");
  });

  // The first page has its prerendered copy to read; from another page,
  // nothing moves after the tap.
  it.each([
    { from: "nowhere", fromAPage: false, wait: 3_000 },
    { from: "another page", fromAPage: true, wait: 500 },
  ])("do not hold the page back for ever, coming from $from", async ({ fromAPage, wait }) => {
    vi.useFakeTimers();
    try {
      state.prepareHome.mockReturnValue(new Promise<void>(() => {}));
      const { loadHomePage } = await import("../components/home/homeParts");
      let done = false;
      void loadHomePage(fromAPage).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(wait - 100);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("know whether the reader comes from another page", async () => {
    vi.useFakeTimers();
    try {
      const { default: routes } = await import("../router/routes");
      state.prepareHome.mockReturnValue(new Promise<void>(() => {}));
      for (const name of ["home", "home-en", "home-he"]) {
        const enter = routes.find((route) => route.name === name)!.beforeEnter as unknown as (
          to: object,
          from: object,
        ) => Promise<void>;
        const opened: string[] = [];
        void enter({}, { matched: [] }).then(() => opened.push("first"));
        void enter({}, { matched: [{}] }).then(() => opened.push("tap"));
        await vi.advanceTimersByTimeAsync(600);
        expect(opened).toEqual(["tap"]);
        await vi.advanceTimersByTimeAsync(3_000);
        expect(opened).toEqual(["tap", "first"]);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("come in ahead of the tap, not for those who save data, and can fail quietly", async () => {
    const { neededParts, warmHomePage } = await import("../components/home/homeParts");
    const { isWarming } = await import("../components/pageParts");
    const asked = neededParts(false).map((part) =>
      vi.spyOn(part, "warm").mockRejectedValue(new Error("offline")),
    );
    const connection = { saveData: true };
    vi.stubGlobal("navigator", { ...navigator, connection });
    try {
      warmHomePage();
      expect(asked.some((warm) => warm.mock.calls.length > 0)).toBe(false);
      connection.saveData = false;
      warmHomePage();
      // Meanwhile, a failure does not reload the page being read (main.ts).
      expect(isWarming()).toBe(true);
      expect(asked.every((warm) => warm.mock.calls.length === 1)).toBe(true);
      await vi.waitFor(() => expect(isWarming()).toBe(false));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
