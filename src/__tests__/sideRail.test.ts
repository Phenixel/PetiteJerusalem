/**
 * The side rail: on a foldable iPhone the system keeps a column along one
 * side of the screen, and the tabs stand in it (docs/design.md "The side
 * rail"). What is held here: what the page keeps of the native answer, the
 * wiring of the bridge on both sides, and the two rules that keep the rest of
 * the app out of the column and off a bottom bar that is not there.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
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

describe("the measures everything else reads", () => {
  const css = read("src/assets/main.css");

  it("gives the bottom bar a height in the app, and none with the rail", () => {
    expect(css).toMatch(/:root\s*\{[^}]*--tab-bar-height:\s*0px;/s);
    expect(css).toMatch(/:root\.native-app\s*\{\s*--tab-bar-height:\s*3\.5rem;/);
    expect(css).toMatch(/:root\.native-app\[data-side-rail\]\s*\{\s*--tab-bar-height:\s*0px;/);
  });

  it("widens the side that holds the rail, and only that one", () => {
    expect(css).toMatch(
      /\[data-side-rail="left"\]\s*\{\s*--edge-left:\s*max\(var\(--safe-left\), 4\.5rem\);\s*\}/,
    );
    expect(css).toMatch(
      /\[data-side-rail="right"\]\s*\{\s*--edge-right:\s*max\(var\(--safe-right\), 4\.5rem\);\s*\}/,
    );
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
