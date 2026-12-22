import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, ref, type App, type Component } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";

/**
 * Escape closes one thing: what is on top. A window (AppModal) marks the key
 * as handled; what lies under it on the reading page listens to the whole
 * window, and used to close with it.
 */

vi.mock("../services/analyticsService", () => ({ analyticsService: { capture: vi.fn() } }));
vi.mock("../config/platform", () => ({ isNativeApp: false, appPlatform: "web" }));

import fr from "../locales/fr";
import AppModal from "../components/AppModal.vue";
import AutoScrollPill from "../components/AutoScrollPill.vue";
import CommentaryPanel from "../components/CommentaryPanel.vue";
import ReadingMenu from "../components/ReadingMenu.vue";
import ReadingSelectionMenu from "../components/ReadingSelectionMenu.vue";
import { stopAutoScroll, useAutoScroll } from "../composables/useAutoScroll";
import { clearPassage, readingPassage, selectPassage } from "../composables/useReadingSelection";

let app: App | null = null;
afterEach(() => {
  stopAutoScroll("user");
  app?.unmount();
  app = null;
  clearPassage();
  document.body.innerHTML = "";
});

/** What is under test, and a window that can be opened over it. */
async function mount(...under: [Component, Record<string, unknown>?][]) {
  const windowOpen = ref(false);
  const host = document.createElement("div");
  document.body.appendChild(host);
  app = createApp(
    defineComponent({
      setup() {
        useAutoScroll();
        return () => [
          h("p", "text"),
          ...under.map(([component, props]) => h(component, props)),
          h(
            AppModal,
            { open: windowOpen.value, label: "Above", onClose: () => (windowOpen.value = false) },
            () => h("button", "inside"),
          ),
        ];
      },
    }),
  );
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:path(.*)*", component: { render: () => null } }],
  });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } })).use(router);
  app.mount(host);
  await router.isReady();
  await nextTick();
  return { host, windowOpen };
}

async function escape() {
  await nextTick();
  document.body.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
  );
  await nextTick();
}

function choosePassage() {
  const el = document.createElement("p");
  document.body.appendChild(el);
  selectPassage({
    key: "1#0#3",
    el,
    hebrew: "בָּרָא",
    place: "Tehilim 23",
    url: "https://petite-jerusalem.fr/",
    bookmarked: null,
  });
}

/** Open under a window, after a first Escape (the window's), after a second. */
async function underTwoEscapes(windowOpen: { value: boolean }, isOpen: () => boolean) {
  windowOpen.value = true;
  await nextTick();
  const seen = [[windowOpen.value, isOpen()]];
  for (let press = 0; press < 2; press++) {
    await escape();
    seen.push([windowOpen.value, isOpen()]);
  }
  return seen;
}
/** [the window, what is under it] */
const ONE_BY_ONE = [
  [true, true],
  [false, true],
  [false, false],
];

describe("Escape under a window", () => {
  it("leaves the reading menu open", async () => {
    const { host, windowOpen } = await mount([
      ReadingMenu,
      { sections: [{ anchor: "b0", offset: 0, label: "Bénédictions" }] },
    ]);
    const button = host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
    button.click();
    await nextTick();
    const seen = await underTwoEscapes(
      windowOpen,
      () => button.getAttribute("aria-expanded") === "true",
    );
    expect(seen).toEqual(ONE_BY_ONE);
  });

  it("leaves the passage chosen", async () => {
    const { windowOpen } = await mount([ReadingSelectionMenu]);
    choosePassage();
    const seen = await underTwoEscapes(windowOpen, () => readingPassage.value !== null);
    expect(seen).toEqual(ONE_BY_ONE);
  });

  it("leaves the commentaries open", async () => {
    const onClose = vi.fn();
    const { windowOpen } = await mount([
      CommentaryPanel,
      { place: "Chapitre 1", groups: [], state: "ready", onClose },
    ]);
    const seen = await underTwoEscapes(windowOpen, () => onClose.mock.calls.length === 0);
    expect(seen).toEqual(ONE_BY_ONE);
  });

  it("leaves the speed of the scroll open", async () => {
    window.scrollBy = (() => {}) as typeof window.scrollBy;
    Object.defineProperty(document.documentElement, "scrollHeight", {
      value: 5000,
      configurable: true,
    });
    const { host, windowOpen } = await mount([AutoScrollPill]);
    host.querySelector("p")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await nextTick();
    const pill = host.querySelector<HTMLButtonElement>('[role="status"] button')!;
    pill.click();
    await nextTick();
    const seen = await underTwoEscapes(
      windowOpen,
      () => pill.getAttribute("aria-expanded") === "true",
    );
    expect(seen).toEqual(ONE_BY_ONE);
  });
});
