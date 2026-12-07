import { afterEach, describe, expect, it } from "vitest";
import { createApp, h, nextTick, ref } from "vue";
import AppModal from "../components/AppModal.vue";
import {
  lockPageScroll,
  pageScrollLocks,
  resetPageScrollLock,
} from "../composables/usePageScrollLock";
import { resetOverlayStack } from "../composables/useOverlayStack";

/**
 * The page's scrolling has one lock (usePageScrollLock), shared by the
 * windows, the sheets, the tips, the introduction and the what's new video.
 *
 * Before it, each of them wrote `overflow` on <html> on its own, and the
 * windows saved what they found to put it back. A tip spotlighting the date
 * of the prayer times opened the calendar through the spotlight; the
 * calendar saved the tip's `hidden`, the tip ended and freed the page, and
 * closing the calendar put `hidden` back: no window open, and the whole app
 * no longer scrolled until it was killed.
 */

const overflow = () => document.documentElement.style.overflow;

afterEach(() => {
  resetPageScrollLock();
  resetOverlayStack();
  document.body.innerHTML = "";
});

describe("le verrou du défilement de la page", () => {
  it("tient la page tant qu'un verrou est pris, dans n'importe quel ordre", () => {
    const tip = lockPageScroll();
    const calendar = lockPageScroll();
    expect(overflow()).toBe("hidden");

    // The tip ends first: the calendar still holds the page.
    tip();
    expect(overflow()).toBe("hidden");

    // The calendar closes: the page is free.
    calendar();
    expect(overflow()).toBe("");
    expect(pageScrollLocks()).toBe(0);
  });

  it("ne relâche qu'une fois un verrou relâché deux fois", () => {
    const sheet = lockPageScroll();
    const modal = lockPageScroll();
    sheet();
    sheet();
    expect(overflow()).toBe("hidden");
    modal();
    expect(overflow()).toBe("");
  });

  it("rend la page après une fenêtre ouverte pendant une astuce qui finit avant elle", async () => {
    const open = ref(false);
    const app = createApp({
      render: () => h(AppModal, { open: open.value, label: "Calendrier" }, () => h("p", "…")),
    });
    app.mount(document.createElement("div"));

    // The tip is on screen, then the command touched through its spotlight
    // opens the window.
    const tip = lockPageScroll();
    open.value = true;
    await nextTick();
    // The tip goes to its end while the window stays open.
    tip();
    expect(overflow()).toBe("hidden");

    open.value = false;
    await nextTick();
    expect(overflow()).toBe("");
    app.unmount();
  });

  it("rend la page quand une fenêtre ouverte est démontée", async () => {
    const shown = ref(true);
    const app = createApp({
      render: () =>
        shown.value ? h(AppModal, { open: true, label: "Boussole" }, () => h("p", "…")) : null,
    });
    app.mount(document.createElement("div"));
    await nextTick();
    expect(overflow()).toBe("hidden");

    shown.value = false;
    await nextTick();
    expect(overflow()).toBe("");
    app.unmount();
  });
});
