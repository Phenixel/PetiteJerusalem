import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * When the text and its commentaries sit side by side (useSideBySide): only
 * on a screen at least 640 px wide held in landscape. An open foldable or a
 * tablet in portrait reads like a phone, with the bottom sheets.
 *
 * The module reads the screen when it is loaded, so each case sets the
 * screen up, then imports a fresh copy.
 */

type Listener = () => void;

interface FakeScreen {
  width: number;
  /** `screen.orientation.type`, or null for a browser without it (old iOS). */
  orientation: string | null;
  /** The window's orientation, used only without `screen.orientation`. */
  windowPortrait: boolean;
}

const listeners: Listener[] = [];
let current: FakeScreen;

function setUp(initial: FakeScreen): void {
  current = { ...initial };
  listeners.length = 0;
  window.matchMedia = ((query: string) => ({
    get matches() {
      if (query.includes("min-width")) return current.width >= 640;
      if (query.includes("portrait")) return current.windowPortrait;
      return false;
    },
    media: query,
    addEventListener: (_: string, listener: Listener) => listeners.push(listener),
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(screen, "orientation", {
    configurable: true,
    get: () =>
      current.orientation === null
        ? undefined
        : {
            type: current.orientation,
            addEventListener: (_: string, listener: Listener) => listeners.push(listener),
          },
  });
}

/** The device changes (unfolded, folded, turned): every listener is told. */
function change(next: Partial<FakeScreen>): void {
  Object.assign(current, next);
  for (const listener of listeners) listener();
}

async function load() {
  vi.resetModules();
  return (await import("../composables/useSideBySide")).sideBySide;
}

afterEach(() => {
  document.documentElement.classList.remove("side-by-side");
});

describe("reading side by side", () => {
  it("splits the screen of a wide device held in landscape", async () => {
    setUp({ width: 1180, orientation: "landscape-primary", windowPortrait: false });
    const sideBySide = await load();
    expect(sideBySide.value).toBe(true);
    expect(document.documentElement.classList.contains("side-by-side")).toBe(true);
  });

  it("keeps the phone layout on an open foldable held in portrait", async () => {
    setUp({ width: 800, orientation: "portrait-primary", windowPortrait: true });
    const sideBySide = await load();
    expect(sideBySide.value).toBe(false);
    expect(document.documentElement.classList.contains("side-by-side")).toBe(false);
  });

  it("keeps the phone layout on a phone, whatever its orientation", async () => {
    setUp({ width: 390, orientation: "landscape-primary", windowPortrait: false });
    expect((await load()).value).toBe(false);
  });

  it("follows the device when it is turned", async () => {
    setUp({ width: 800, orientation: "portrait-primary", windowPortrait: true });
    const sideBySide = await load();
    change({ width: 1100, orientation: "landscape-primary", windowPortrait: false });
    expect(sideBySide.value).toBe(true);
    expect(document.documentElement.classList.contains("side-by-side")).toBe(true);
    change({ width: 800, orientation: "portrait-primary", windowPortrait: true });
    expect(sideBySide.value).toBe(false);
    expect(document.documentElement.classList.contains("side-by-side")).toBe(false);
  });

  it("does not split when the keyboard makes the window wider than tall", async () => {
    // The keyboard shrinks the web view of an open foldable held in
    // portrait: the window turns landscape, the screen does not.
    setUp({ width: 800, orientation: "portrait-primary", windowPortrait: false });
    expect((await load()).value).toBe(false);
  });

  it("falls back on the window's orientation without screen.orientation", async () => {
    setUp({ width: 820, orientation: null, windowPortrait: true });
    const sideBySide = await load();
    expect(sideBySide.value).toBe(false);
    change({ width: 1180, windowPortrait: false });
    expect(sideBySide.value).toBe(true);
  });
});
