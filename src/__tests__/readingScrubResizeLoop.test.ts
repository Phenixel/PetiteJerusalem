import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";

/**
 * The reading progress bar measures the strip it is drawn across, and the
 * strip is observed: the study desk gives its half back after the device has
 * turned, and the bar has to follow.
 *
 * The width draws the line: the line at rest only exists once the width is
 * known, and both SVG are sized by it. Writing it from inside the observer's
 * callback puts that drawing in the very loop the browser is delivering, on
 * an element observed higher up in the tree as well (useScrollFrame on
 * `<html>`, useAutoScroll on `<body>`): the browser then leaves the
 * notifications it can no longer deliver and reports a « ResizeObserver loop
 * limit exceeded » error, unhandled, which reached the Error tracking from
 * the Android app v4.0.0 to v4.2.0, on the reading pages that carry the bar
 * (lecture du jour, chnei mikra, tehilim du jour). Nothing moves wrong on
 * screen. The width is read in the callback, the line drawn on the next
 * frame, as PrayerQuietPanel does for the room it gives the quiet modes
 * (see prayerQuiet.test.ts, and the note in config/ignoredExceptions.ts:
 * this loop is fixed at the observer, never dropped from the reporting).
 */

vi.mock("../services/analyticsService", () => ({
  analyticsService: { capture: vi.fn() },
}));
// The app, where the bar carries the line at rest over the bump of the
// bottom bar: that line is the one sized by the measured width.
vi.mock("../config/platform", () => ({ isNativeApp: true, appPlatform: "android" }));
vi.mock("../composables/useMotion", () => ({
  prefersLessMotion: () => true,
  prefersReducedMotion: () => true,
}));

import fr from "../locales/fr";
import ReadingProgressBar from "../components/ReadingProgressBar.vue";
import { readingSections } from "../composables/useReadingNav";

/** The width the strip reports, which the test moves. */
let stripWidth = 390;

async function frames(): Promise<void> {
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await nextTick();
}

let apps: App[] = [];
/** Every observer put on the page, with what it watches. */
let observers: { callback: ResizeObserverCallback; targets: Element[] }[] = [];

async function mountBar(): Promise<HTMLElement> {
  const i18n = createI18n({ legacy: false, locale: "fr", messages: { fr } });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:chemin(.*)*", component: { render: () => null } }],
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const app = createApp({ render: () => h(ReadingProgressBar) });
  app.use(i18n).use(router);
  app.mount(host);
  apps.push(app);
  await router.isReady();
  await frames();
  return host;
}

/** The line at rest, sized by the measured width. */
function restLineWidth(host: HTMLElement): string | null {
  const svg = host.querySelector("svg[aria-hidden='true']");
  return svg?.getAttribute("width") ?? null;
}

/**
 * The bar's own observer, the one watching its strip. The page carries
 * others, higher up in the tree: `useScrollFrame` watches `<html>` and
 * `useAutoScroll` watches `<body>`, which is just why the bar must not write
 * the layout from inside its callback.
 */
function stripObserver(host: HTMLElement): ResizeObserverCallback {
  const bar = host.firstElementChild;
  const found = observers.filter(({ targets }) => targets.includes(bar as Element));
  expect(found).toHaveLength(1);
  return found[0].callback;
}

/** The observers set on the document itself, above the bar. */
function documentObservers(): number {
  return observers.filter(({ targets }) =>
    targets.some((target) => target === document.documentElement || target === document.body),
  ).length;
}

beforeEach(() => {
  document.body.innerHTML = "";
  stripWidth = 390;
  observers = [];
  // Every element of the bar reports the strip's width: the frame is the one
  // the component measures.
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    get: () => stripWidth,
    configurable: true,
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private entry: { callback: ResizeObserverCallback; targets: Element[] };
      constructor(callback: ResizeObserverCallback) {
        this.entry = { callback, targets: [] };
        observers.push(this.entry);
      }
      observe(target: Element): void {
        this.entry.targets.push(target);
      }
      disconnect(): void {
        this.entry.targets = [];
      }
      unobserve(target: Element): void {
        this.entry.targets = this.entry.targets.filter((one) => one !== target);
      }
    },
  );
});

afterEach(() => {
  apps.forEach((app) => app.unmount());
  apps = [];
  readingSections.value = [];
  vi.unstubAllGlobals();
});

describe("the progress bar follows the strip it is drawn across", () => {
  it("draws the line at the width the strip has on arrival", async () => {
    const host = await mountBar();
    expect(restLineWidth(host)).toBe("390");
  });

  it("redraws on the frame after its own resize, not during the callback", async () => {
    const host = await mountBar();
    const resized = stripObserver(host);
    // The page really does watch the document above the bar: that is what
    // makes a write from inside the callback a loop the browser complains of.
    expect(documentObservers()).toBeGreaterThan(0);
    expect(restLineWidth(host)).toBe("390");

    // The device has turned, or the desk gave its half back: the callback
    // must leave the drawing untouched, the browser is still delivering.
    stripWidth = 780;
    resized([], {} as ResizeObserver);
    await nextTick();
    expect(restLineWidth(host)).toBe("390");

    // The frame after, the line spans the strip it is drawn across.
    await frames();
    expect(restLineWidth(host)).toBe("780");
  });

  it("draws once for a burst of resizes inside the same frame", async () => {
    const host = await mountBar();
    const resized = stripObserver(host);
    stripWidth = 412;
    resized([], {} as ResizeObserver);
    resized([], {} as ResizeObserver);
    resized([], {} as ResizeObserver);
    await nextTick();
    expect(restLineWidth(host)).toBe("390");
    await frames();
    expect(restLineWidth(host)).toBe("412");
  });
});
