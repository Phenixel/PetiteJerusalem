/**
 * The side rail: the tabs stand along one side of the screen on a foldable
 * iPhone, where the system keeps a column, and on a large screen held in
 * landscape (docs/design.md "The side rail"). What is held here: what the
 * page keeps of the native answer, the wiring of the bridge on both sides,
 * the poses in which the app stands its own rail, and the two rules that keep
 * the rest of the app out of the column and off a bottom bar that is not
 * there.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applySideRail, sideRailFrom, useSideRail } from "../composables/useSideRail";

const root = join(import.meta.dirname, "../..");
const read = (path: string): string => readFileSync(join(root, path), "utf8");

function sources(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = `${dir}/${name}`;
    if (name === "__tests__") return [];
    if (statSync(join(root, path)).isDirectory()) return sources(path);
    return /\.(vue|ts|css)$/.test(name) ? [path] : [];
  });
}

afterEach(() => applySideRail("none"));

describe("what the page keeps of the native answer", () => {
  it("keeps a side, and nothing else", () => {
    expect(sideRailFrom("left")).toBe("left");
    expect(sideRailFrom("right")).toBe("right");
    for (const other of ["none", "leading", "", undefined, null, 3]) {
      expect(sideRailFrom(other)).toBeNull();
    }
  });

  it("publishes the side on the document, and takes it back", () => {
    const { sideRail } = useSideRail();
    applySideRail("right");
    expect(sideRail.value).toBe("right");
    expect(document.documentElement.dataset.sideRail).toBe("right");
    applySideRail("left");
    expect(document.documentElement.dataset.sideRail).toBe("left");
    applySideRail("none");
    expect(sideRail.value).toBeNull();
    expect("sideRail" in document.documentElement.dataset).toBe(false);
  });
});

describe("the bridge that says which side holds the system's bar", () => {
  const plugin = read("native/ios/App/PjLayoutPlugin.swift");
  const controller = read("native/ios/App/PjViewController.swift");
  const setup = read("scripts/setup-ios.mjs");
  const page = read("src/composables/useSideRail.ts");

  it("is copied into the Xcode project and registered, under the name the page asks for", () => {
    expect(setup).toContain('"PjLayoutPlugin.swift"');
    expect(controller).toContain("registerPluginInstance(PjLayoutPlugin())");
    expect(plugin).toContain('jsName = "PjLayout"');
    expect(page).toContain('registerPlugin<PjLayoutBridge>("PjLayout")');
  });

  it("speaks the same method and the same event on both sides", () => {
    expect(plugin).toContain('CAPPluginMethod(name: "getVerticalBarEdge"');
    expect(page).toContain(".getVerticalBarEdge()");
    expect(plugin).toContain('changeEvent = "verticalBarEdgeChange"');
    expect(page).toContain('addListener("verticalBarEdgeChange"');
  });

  it("follows the changes of the edge, not only its first value", () => {
    // A read outside a layout pass goes stale: the phone is opened, closed,
    // turned while the app runs.
    expect(plugin).toContain("registerForTraitChanges(");
    expect(plugin).toContain("UITraitCollection.systemTraitsAffectingVerticalBarEdge");
  });

  it("is asked on iOS only: no inset turns into a rail by itself", () => {
    expect(page).toContain('appPlatform !== "ios"');
  });
});

describe("the rail of the app itself, on a screen held in landscape", () => {
  /** A device in a pose: its screen, its window, the way it is held. */
  interface Pose {
    screen: [number, number];
    window?: [number, number];
    held: "landscape" | "portrait";
    /** Turned the other way round: the camera at the right end. */
    over?: boolean;
  }
  let pose: Pose;
  const listeners = new Set<() => void>();
  const windowSize = (): [number, number] => pose.window ?? pose.screen;

  async function open(
    first: Pose,
    { platform = "android", locale = "fr", edge }: Record<string, string | undefined> = {},
  ) {
    pose = first;
    listeners.clear();
    vi.resetModules();
    vi.doMock("@/config/platform", () => ({
      isNativeApp: platform !== "web",
      appPlatform: platform,
    }));
    vi.doMock("@capacitor/core", () => ({
      registerPlugin: () => ({
        addListener: () => Promise.resolve({}),
        getVerticalBarEdge: () =>
          edge ? Promise.resolve({ edge }) : Promise.reject(new Error("no bridge")),
      }),
    }));
    vi.doMock("@/i18n", () => ({ i18n: { global: { locale: { value: locale } } } }));
    window.matchMedia = ((query: string) => ({
      get matches() {
        return query.includes("min-width") ? windowSize()[0] >= 640 : pose.held === "portrait";
      },
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    vi.spyOn(screen, "width", "get").mockImplementation(() => pose.screen[0]);
    vi.spyOn(screen, "height", "get").mockImplementation(() => pose.screen[1]);
    vi.spyOn(window, "innerWidth", "get").mockImplementation(() => windowSize()[0]);
    vi.spyOn(window, "innerHeight", "get").mockImplementation(() => windowSize()[1]);
    Object.defineProperty(screen, "orientation", {
      configurable: true,
      get: () => ({
        type: `${pose.held}-${pose.over ? "secondary" : "primary"}`,
        addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      }),
    });
    const module = await import("../composables/useSideRail");
    module.startSideRail();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const { largeLandscape, lowLandscape } = module;
    return { ...module.useSideRail(), largeLandscape, lowLandscape };
  }
  function become(next: Pose): void {
    pose = next;
    for (const listener of listeners) listener();
    window.dispatchEvent(new Event("resize"));
  }

  afterEach(() => {
    vi.doUnmock("@/config/platform");
    vi.doUnmock("@capacitor/core");
    vi.doUnmock("@/i18n");
    vi.restoreAllMocks();
    vi.resetModules();
    delete document.documentElement.dataset.sideRail;
  });

  // Sizes read on the phones of readers (Galaxy Fold 6 and 8).
  const OPEN_LANDSCAPE: Pose = { screen: [932, 704], held: "landscape" };
  const OPEN_PORTRAIT: Pose = { screen: [704, 932], held: "portrait" };

  it("stands on the left, and goes back to the bottom in portrait", async () => {
    const { sideRail, onSystemBar } = await open(OPEN_LANDSCAPE);
    expect(sideRail.value).toBe("left");
    expect(onSystemBar.value).toBe(false);
    expect(document.documentElement.dataset.sideRail).toBe("left");
    become(OPEN_PORTRAIT);
    expect(sideRail.value).toBeNull();
    expect("sideRail" in document.documentElement.dataset).toBe(false);
    become({ screen: [829, 690], held: "landscape" });
    expect(sideRail.value).toBe("left");
  });

  it("stands on the right in Hebrew, where the lines start", async () => {
    expect((await open(OPEN_LANDSCAPE, { locale: "he" })).sideRail.value).toBe("right");
  });

  it("stands away from the camera on a phone turned on its side, a closed foldable too", async () => {
    const phone: Pose = { screen: [915, 412], held: "landscape" };
    const { sideRail, lowLandscape, largeLandscape } = await open(phone);
    expect(sideRail.value).toBe("right");
    expect([lowLandscape.value, largeLandscape.value]).toEqual([true, false]);
    // Turned over: the window keeps its size, only the orientation tells.
    pose = { ...phone, over: true };
    for (const listener of listeners) listener();
    expect(sideRail.value).toBe("left");
    become({ screen: [751, 475], held: "landscape" });
    expect(sideRail.value).toBe("right");
    become({ screen: [412, 915], held: "portrait" });
    expect(sideRail.value).toBeNull();
    expect(lowLandscape.value).toBe(false);
  });

  it("follows the camera, not the language, on a phone", async () => {
    const phone: Pose = { screen: [874, 402], held: "landscape", over: true };
    expect((await open(phone, { locale: "he" })).sideRail.value).toBe("left");
  });

  it("follows the language, not the camera, on a large screen", async () => {
    expect((await open({ ...OPEN_LANDSCAPE, over: true })).sideRail.value).toBe("left");
  });

  it("stays at the bottom on half of a shared screen", async () => {
    const { sideRail } = await open({ ...OPEN_LANDSCAPE, window: [466, 704] });
    expect(sideRail.value).toBeNull();
  });

  it("does not leave the side while the keyboard shrinks the window", async () => {
    const { sideRail } = await open(OPEN_LANDSCAPE);
    become({ ...OPEN_LANDSCAPE, window: [932, 330] });
    expect(sideRail.value).toBe("left");
  });

  it("gives way to the bar of the system, whatever the pose", async () => {
    const { sideRail, onSystemBar } = await open(
      { screen: [951, 669], held: "landscape" },
      { platform: "ios", edge: "right" },
    );
    expect(sideRail.value).toBe("right");
    expect(onSystemBar.value).toBe(true);
  });

  it("knows an open iPhone Duo for a large screen, which gives its outer one", async () => {
    // Read in the simulator (iOS 27.2): `screen` stays at 466 x 678, open or not.
    const outer: [number, number] = [466, 678];
    const opened: Pose = { screen: outer, window: [951, 669], held: "landscape" };
    const { largeLandscape } = await open(opened, { platform: "ios", edge: "right" });
    expect(largeLandscape.value).toBe(true);
    // The keyboard rises: the same screen.
    become({ ...opened, window: [951, 360] });
    expect(largeLandscape.value).toBe(true);
    // Closed and held on its side: a phone again.
    become({ screen: outer, window: [678, 466], held: "landscape" });
    expect(largeLandscape.value).toBe(false);
  });

  it("stands on a tablet of Apple, which keeps no bar of its own", async () => {
    const ipad: Pose = { screen: [1180, 820], held: "landscape" };
    expect((await open(ipad, { platform: "ios", edge: "none" })).sideRail.value).toBe("left");
    expect((await open(ipad, { platform: "ios" })).sideRail.value).toBe("left");
  });

  it("never on the site", async () => {
    expect((await open(OPEN_LANDSCAPE, { platform: "web" })).sideRail.value).toBeNull();
    const phone = await open({ screen: [915, 412], held: "landscape" }, { platform: "web" });
    expect([phone.sideRail.value, phone.lowLandscape.value]).toEqual([null, false]);
  });
});

describe("the measures everything else reads", () => {
  const css = read("src/assets/main.css");

  it("gives the bottom bar a height in the app, and none with the rail", () => {
    expect(css).toMatch(/:root\s*\{[^}]*--tab-bar-height:\s*0px;/s);
    expect(css).toMatch(/:root\.native-app\s*\{\s*--tab-bar-height:\s*3\.5rem;/);
    expect(css).toMatch(/:root\.native-app\[data-side-rail\]\s*\{\s*--tab-bar-height:\s*0px;/);
  });

  it("widens the side that holds the rail, and keeps the other clear of the camera", () => {
    expect(css).toMatch(
      /\[data-side-rail="left"\]\s*\{\s*--rail-left:\s*max\(var\(--safe-left\), 4\.5rem\);\s*--edge-right:\s*var\(--safe-right\);\s*\}/,
    );
    expect(css).toMatch(
      /\[data-side-rail="right"\]\s*\{\s*--rail-right:\s*max\(var\(--safe-right\), 4\.5rem\);\s*--edge-left:\s*var\(--safe-left\);\s*\}/,
    );
  });

  it("keeps the rail from the page, and the half of the study volet when it is open", () => {
    expect(css).toMatch(
      /--edge-left:\s*var\(--rail-left\);\s*--edge-right:\s*var\(--rail-right\);/,
    );
    expect(css).toMatch(
      /\[data-study-volet="left"\]\s*\{\s*--edge-left:\s*calc\(var\(--rail-left\) \+ var\(--desk-width\)\);\s*\}/,
    );
    expect(css).toMatch(
      /\[data-study-volet="right"\]\s*\{\s*--edge-right:\s*calc\(var\(--rail-right\) \+ var\(--desk-width\)\);\s*\}/,
    );
  });

  it("lets what covers the page cover the study volet too, clear of the rail alone", () => {
    expect(css).toMatch(/@utility edge-pad\s*\{\s*border-left:\s*var\(--rail-left\)/);
    for (const name of ["modal", "sheet"]) {
      const overlay = css.slice(css.indexOf(`.${name}-overlay {`));
      expect(overlay.slice(0, overlay.indexOf("}"))).toContain("border-left: var(--rail-left)");
    }
    expect(read("src/components/PageSheet.vue")).not.toContain("--edge-");
    // The round buttons of the reader stay under it: pinned to the text, they
    // would otherwise lie in the middle of the window.
    for (const name of ["ReadingMenu", "AutoScrollPill", "ScrollToTop"]) {
      expect(read(`src/components/${name}.vue`)).toContain("z-[46]");
    }
  });

  it("no file adds the bar's height as a number to the gesture area", () => {
    const offenders = sources("src").filter((path) =>
      /3\.5rem\s*\+\s*var\(--safe-bottom|"3\.5rem",\s*"var\(--safe-bottom\)"/.test(read(path)),
    );
    expect(offenders).toEqual([]);
  });

  it("no bar is pinned from one side of the glass to the other in the app's chrome", () => {
    // The bars and sheets of the app stop at what the sides keep (`edge-x`).
    // A veil or a full screen page may go on to the glass (`inset-0`).
    const chrome = [
      "src/components/BottomTabBar.vue",
      "src/components/GlobalAudioPlayer.vue",
      "src/components/ReadingProgressBar.vue",
      "src/components/ToastContainer.vue",
      "src/components/ConsentBanner.vue",
      "src/components/BatchSelectionBar.vue",
      "src/components/readingTable/ReadingTableBar.vue",
    ];
    const offenders = chrome.filter((path) =>
      /class="[^"]*\bfixed\b[^"]*\b(inset-x-0|left-0 right-0)\b/.test(read(path)),
    );
    expect(offenders).toEqual([]);
  });

  it("the page that takes the whole screen keeps what it holds out of the column", () => {
    // The bookmarks' dark room covers the tabs; its content stops at the rail.
    const page = read("src/views/Library/BookmarksPage.vue");
    expect(page).toContain("padding-left: var(--edge-left);");
    expect(page).toContain("padding-right: var(--edge-right);");
  });
});
