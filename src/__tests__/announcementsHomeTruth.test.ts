import { createApp, defineComponent, h, nextTick } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Announcement, AnnouncementKind } from "../services/announcements";

/**
 * In the app, what the home page remembers of the announcements is drawn
 * before anything has answered. It must not show what does not concern the
 * version installed, then take it away; nor leave on screen, without a word,
 * what stopped being true.
 */

const DAY = 86_400_000;
const { getHome, getInfo } = vi.hoisted(() => ({ getHome: vi.fn(), getInfo: vi.fn() }));
vi.mock("../config/platform", () => ({ isNativeApp: true, appPlatform: "ios" }));
vi.mock("@capacitor/app", () => ({ App: { getInfo } }));
vi.mock("../services/announcementService", () => ({ announcementService: { getHome } }));

const announcement = (
  id: string,
  kind: AnnouncementKind = "news",
  more: Partial<Announcement> = {},
): Announcement => ({
  id,
  kind,
  title: { fr: `Titre ${id}` },
  body: { fr: `Texte ${id}` },
  published: true,
  publishedAt: new Date(Date.now() - DAY),
  updatedAt: null,
  link: null,
  version: null,
  fixedIn: null,
  resolved: false,
  poll: null,
  notify: false,
  notifiedAt: null,
  ...more,
});
const poll = (closed: boolean) => ({
  options: ["a", "b"].map((id) => ({ id, label: { fr: id }, image: null })),
  multiple: false,
  closed,
});

const never = () => new Promise<never>(() => {});

async function launch() {
  vi.resetModules();
  const { useAnnouncements } = await import("../composables/useAnnouncements");
  const store = useAnnouncements();
  return { ...store, shown: () => store.highlights.value.map((x) => x.announcement.id) };
}

function remember(...items: Announcement[]): void {
  localStorage.setItem("pj_announcements_home", JSON.stringify(items));
}

beforeEach(() => {
  localStorage.clear();
  getHome.mockReset().mockImplementation(never);
  getInfo.mockReset().mockResolvedValue({ version: "4.2.0" });
});

describe("the version installed", () => {
  const next = announcement("next", "release", { version: "4.3.0" });
  const fixed = announcement("fixed", "incident", { fixedIn: "4.2.0" });

  it("is asked before the first display, and settles what is shown", async () => {
    remember(next, fixed, announcement("mine", "release", { version: "4.2.0" }));
    const app = await launch();
    expect(app.shown()).toEqual([]);
    await app.prepareHome();
    expect(app.shown()).toEqual(["mine"]);
  });

  it("is the one of today, not the one of the launch before", async () => {
    remember(next, announcement("fixed", "incident", { fixedIn: "4.3.0" }));
    const before = await launch();
    await before.prepareHome();
    expect(before.shown()).toEqual(["fixed"]);
    getInfo.mockResolvedValue({ version: "4.3.0" });
    const updated = await launch();
    expect(updated.shown()).toEqual([]);
    await updated.prepareHome();
    expect(updated.shown()).toEqual(["next"]);
  });

  it("holds nothing back that does not depend on it", async () => {
    remember(next, announcement("down", "incident"));
    expect((await launch()).shown()).toEqual(["down"]);
  });

  it("does not hold the launch back when the phone is slow, and moves nothing after", async () => {
    vi.useFakeTimers();
    try {
      let answer!: (info: { version: string }) => void;
      getInfo.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      remember(announcement("mine", "release", { version: "4.2.0" }));
      const app = await launch();
      let drawn = false;
      void app.prepareHome().then(() => (drawn = true));
      await vi.advanceTimersByTimeAsync(400);
      expect(drawn).toBe(true);
      app.setHomeOnScreen(true);
      answer({ version: "4.2.0" });
      await vi.advanceTimersByTimeAsync(0);
      expect(app.shown()).toEqual([]);
      app.setHomeOnScreen(false);
      expect(app.shown()).toEqual(["mine"]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("what stopped being true while it is on screen", () => {
  async function onScreen(shown: Announcement, answer: Announcement[]) {
    remember(shown);
    getHome.mockResolvedValue(answer);
    const app = await launch();
    app.setHomeOnScreen(true);
    await app.loadHome();
    return app;
  }

  it.each([
    [
      "resolved",
      announcement("x", "incident"),
      [announcement("x", "incident", { resolved: true })],
    ],
    [
      "resolved",
      announcement("x", "incident"),
      [announcement("x", "incident", { fixedIn: "4.1.0" })],
    ],
    [
      "closed",
      announcement("x", "question", { poll: poll(false) }),
      [announcement("x", "question", { poll: poll(true) })],
    ],
    ["withdrawn", announcement("x"), []],
  ] as const)("keeps its place and says it is %s", async (outcome, shown, answer) => {
    const app = await onScreen(shown, [...answer]);
    expect(app.shown()).toEqual(["x"]);
    expect(app.homeOutcomes.value.get("x")).toBe(outcome);
    app.setHomeOnScreen(false);
    expect(app.homeOutcomes.value.size).toBe(0);
  });

  it("says nothing of one that only leaves because its month is over", async () => {
    const old = announcement("x", "news", {
      publishedAt: new Date(Date.now() - 30 * DAY + 60_000),
    });
    expect((await onScreen(old, [])).homeOutcomes.value.size).toBe(0);
  });

  it("does not take an empty cache, offline, for a withdrawal", async () => {
    remember(announcement("x"));
    const app = await launch();
    const memory = await import("../services/announcementsMemory");
    const list: Announcement[] = [];
    memory.markUnconfirmed(list);
    getHome.mockResolvedValue(list);
    app.setHomeOnScreen(true);
    await app.loadHome();
    expect(app.homeOutcomes.value.size).toBe(0);
    app.setHomeOnScreen(false);
    expect(app.shown()).toEqual(["x"]);
    expect(memory.readHomeMemory()?.map((a) => a.id)).toEqual(["x"]);
  });

  it("shows an incident open again", async () => {
    const app = await onScreen(announcement("x", "incident", { resolved: true }), [
      announcement("x", "incident"),
    ]);
    expect(app.shown()).toEqual(["x"]);
  });
});

describe("the card", () => {
  async function card(
    outcome?: "resolved" | "closed" | "withdrawn",
    kind: AnnouncementKind = "news",
  ) {
    vi.resetModules();
    const [{ i18n }, { default: Card }] = await Promise.all([
      import("../i18n"),
      import("../components/announcements/AnnouncementHomeCard.vue"),
    ]);
    const host = document.createElement("div");
    const app = createApp({
      render: () => h(Card, { announcement: announcement("x", kind), mode: "preview", outcome }),
    });
    app.use(i18n);
    app.component(
      "RouterLink",
      defineComponent({
        props: { to: { type: String, required: true } },
        setup:
          (props, { slots }) =>
          () =>
            h("a", { href: props.to }, slots.default?.()),
      }),
    );
    app.mount(host);
    await nextTick();
    return host;
  }

  it("keeps what it said underneath, unseen, so that its size holds", async () => {
    const host = await card("resolved", "incident");
    expect(host.querySelector(".invisible")?.textContent).toContain("Texte x");
    const over = host.querySelector("[data-outcome]")?.textContent;
    expect(over).toMatch(/Résolu|Resolved/);
    expect(over).toContain("Titre x");
    expect(over).not.toContain("Texte x");
  });

  it("leads to the list, and no longer says anything of it, once withdrawn", async () => {
    const host = await card("withdrawn");
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/informations");
    expect(host.querySelector("[data-outcome]")?.textContent).not.toContain("Titre x");
  });

  it("is unchanged otherwise", async () => {
    const host = await card();
    expect(host.querySelector(".invisible, [data-outcome]")).toBeNull();
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/informations/x");
  });
});
