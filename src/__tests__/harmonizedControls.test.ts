import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createApp, h, nextTick, ref, type App } from "vue";
import { createI18n } from "vue-i18n";
import fr from "../locales/fr";

const { haptic } = vi.hoisted(() => ({ haptic: vi.fn() }));
vi.mock("../services/haptics", () => ({ haptic }));

import SegmentedControl from "../components/SegmentedControl.vue";
import CheckRing from "../components/CheckRing.vue";
import SwipeRow from "../components/SwipeRow.vue";
import ToggleSwitch from "../components/ToggleSwitch.vue";
import CatalogSearchField from "../components/CatalogSearchField.vue";
import FoldChevron from "../components/icons/FoldChevron.vue";

/**
 * One gesture, one drawing (docs/design.md, from "One drawing for short
 * choices" to "One search field"): the short choice, the yes or no, the
 * chevron of what unfolds, the wait and the search field each have one
 * shared piece, and the pages that had drawn their own stay on it.
 */

let app: App | null = null;
beforeEach(() => haptic.mockClear());
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("dir");
});

function mount(render: () => ReturnType<typeof h>): HTMLElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  app = createApp({ render });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.mount(host);
  return host;
}

const source = (path: string): string => readFileSync(path, "utf8");

/** Every .vue file under `dir`, the back office and the mock screens aside. */
function vueFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return /\/(Admin|Studio|admin|mock)$/.test(path) ? [] : vueFiles(path);
    }
    return path.endsWith(".vue") ? [path] : [];
  });
}

const OPTIONS = [
  { id: "book", label: "Livres" },
  { id: "month", label: "Mois" },
  { id: "week", label: "Semaine" },
];

describe("SegmentedControl, the one drawing of a short choice", () => {
  function mountControl(props: Record<string, unknown> = {}) {
    const value = ref("book");
    const host = mount(() =>
      h(SegmentedControl, {
        options: OPTIONS,
        modelValue: value.value,
        label: "Découpage",
        "onUpdate:modelValue": (id: string) => (value.value = id),
        ...props,
      }),
    );
    const buttons = [...host.querySelectorAll<HTMLButtonElement>("button")];
    return { host, value, buttons };
  }

  it("is a named group of pressed buttons, and tells the choice touched", async () => {
    const { host, value, buttons } = mountControl();
    const group = host.querySelector("[role=group]")!;
    expect(group.getAttribute("aria-label")).toBe("Découpage");
    expect(buttons.map((button) => button.getAttribute("aria-pressed"))).toEqual([
      "true",
      "false",
      "false",
    ]);
    buttons[2].click();
    await nextTick();
    expect(value.value).toBe("week");
    expect(buttons[2].getAttribute("aria-pressed")).toBe("true");
  });

  it("answers a change with one light beat, and stays quiet on the choice already taken", () => {
    const { buttons } = mountControl();
    buttons[0].click();
    expect(haptic).not.toHaveBeenCalled();
    buttons[1].click();
    expect(haptic).toHaveBeenCalledTimes(1);
    expect(haptic).toHaveBeenCalledWith("tick");
  });

  it("has two tones: quiet by default, the theme's color on demand", () => {
    expect(mountControl().host.querySelector(".segmented-control.is-quiet")).not.toBeNull();
    app?.unmount();
    expect(
      mountControl({ tone: "brand" }).host.querySelector(".segmented-control.is-brand"),
    ).not.toBeNull();
  });

  it("moves the focus with the arrows, in the reading direction", () => {
    const { buttons } = mountControl();
    buttons[0].focus();
    buttons[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(document.activeElement).toBe(buttons[1]);
    buttons[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(document.activeElement).toBe(buttons[0]);
  });

  it("turns the arrows around in Hebrew", () => {
    const { host, buttons } = mountControl();
    host.querySelector<HTMLElement>("[role=group]")!.style.direction = "rtl";
    buttons[0].focus();
    buttons[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(document.activeElement).toBe(buttons[1]);
  });

  it("slides its pill with the bounce token, and not at all with less motion", () => {
    const css = source("src/components/SegmentedControl.vue");
    expect(css).toMatch(/transform var\(--motion-slow\) var\(--ease-bounce\)/);
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
    expect(css).toMatch(/:root\.perf-lite \.segmented-pill\.is-sliding\s*{\s*transition: none/);
    expect(css).toContain("prefersLessMotion()");
    expect(source("src/assets/main.css")).toMatch(/--ease-bounce: cubic-bezier\(/);
  });

  it("still slides when the choice taken changes the width of the control", async () => {
    // On a phone the reading mode spells out only the choice taken: the
    // shell is resized in the very frames the slide starts. Placing the
    // pill then put it at its end before it had moved.
    let resized: () => void = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    try {
      const { host, buttons } = mountControl();
      await nextTick();
      // jsdom lays nothing out: the measures are given by hand.
      const shell = host.querySelector<HTMLElement>(".segmented-control")!;
      let width = 200;
      Object.defineProperty(shell, "offsetWidth", { get: () => width });
      const box = (button: HTMLElement, left: number, w: number) => {
        Object.defineProperty(button, "offsetLeft", { configurable: true, get: () => left });
        Object.defineProperty(button, "offsetWidth", { configurable: true, get: () => w });
      };
      box(buttons[0], 0, 50);
      box(buttons[1], 50, 80);
      const pill = () => host.querySelector<HTMLElement>(".segmented-pill")!;

      buttons[1].click();
      await nextTick();
      width = 230;
      resized();
      await nextTick();
      expect(pill().style.transform).toBe("translateX(0px)");

      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      await nextTick();
      expect(pill().classList.contains("is-sliding")).toBe(true);
      expect(pill().style.transform).toBe("translateX(50px)");

      // At rest, a resize places the pill again, without a move.
      box(buttons[1], 60, 80);
      width = 260;
      resized();
      await nextTick();
      expect(pill().classList.contains("is-sliding")).toBe(false);
      expect(pill().style.transform).toBe("translateX(60px)");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("fills the pill through the theme's tokens only", () => {
    const css = source("src/components/SegmentedControl.vue");
    expect(css).toContain("background-color: var(--color-brand)");
    expect(css).toContain("color: var(--color-on-brand)");
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it("draws the tabs of the main pages in the theme's tone", () => {
    const tabs = source("src/components/PageTabs.vue");
    expect(tabs).toContain("<SegmentedControl");
    expect(tabs).toContain('tone="brand"');
    // Each tab is a page: the pill of the new bar starts from the tab left.
    expect(tabs).toContain(':slide-from-index="slideFromIndex"');
    expect(tabs).toContain("analyticsService.capture(props.event, { tab: tab.id })");
  });

  it("is what the library's Tehilim division uses, in the quiet tone", () => {
    const page = source("src/views/StudyPage.vue");
    expect(page).toContain("<SegmentedControl");
    expect(page).not.toMatch(/rounded-segment/);
  });
});

describe("ToggleSwitch, the one control of a yes or a no", () => {
  it("answers a flip with one light beat", () => {
    const on = ref(false);
    const host = mount(() =>
      h(ToggleSwitch, {
        modelValue: on.value,
        "onUpdate:modelValue": (value: boolean) => (on.value = value),
      }),
    );
    const input = host.querySelector<HTMLInputElement>("input[type=checkbox]")!;
    input.checked = true;
    input.dispatchEvent(new Event("change"));
    expect(on.value).toBe(true);
    expect(haptic).toHaveBeenCalledTimes(1);
    expect(haptic).toHaveBeenCalledWith("tick");
  });

  it("is the only caller of the beat: a page that uses it does not add its own", () => {
    for (const path of vueFiles("src")) {
      const code = source(path);
      if (!code.includes("<ToggleSwitch")) continue;
      // A handler bound to the switch that also beats would beat twice.
      const handlers = [...code.matchAll(/<ToggleSwitch[^>]*@update:model-value="(\w+)/g)].map(
        (match) => match[1],
      );
      for (const handler of handlers) {
        const body = code.match(new RegExp(`function ${handler}\\b[^{]*{([\\s\\S]*?)\\n}`))?.[1];
        expect(body ?? "").not.toContain('haptic("tick")');
      }
    }
  });

  it("replaces the hand-made switch and the bare checkbox of the session pages", () => {
    const detail = source("src/views/ShareReading/DetailSession.vue");
    expect(detail).toContain('<ToggleSwitch v-model="showOnlyAvailable"');
    expect(detail).not.toContain("peer-checked:");
    const creation = source("src/views/ShareReading/NewSession.vue");
    expect(creation).toContain('<ToggleSwitch v-model="sessionData.guestEmailRequired"');
    // The list of books stays a list of checkboxes: several may be taken.
    expect(creation).toContain('v-model="selectedBooks"');
  });
});

describe("CheckRing, the one round button of what is read", () => {
  it("is a named checkbox that answers the touch and tells the page", () => {
    const read = ref(false);
    const host = mount(() =>
      h(CheckRing, {
        checked: read.value,
        label: "Marquer comme lu",
        onToggle: (next: boolean) => (read.value = next),
      }),
    );
    const ring = host.querySelector<HTMLElement>('[role="checkbox"]')!;
    expect(ring.getAttribute("aria-label")).toBe("Marquer comme lu");
    expect(ring.getAttribute("aria-checked")).toBe("false");
    ring.click();
    expect(read.value).toBe(true);
    expect(haptic).toHaveBeenCalledTimes(1);
    expect(haptic).toHaveBeenCalledWith("done");
  });

  it("beats once inside a swiped row too", async () => {
    const seen: boolean[] = [];
    const host = mount(() =>
      h(SwipeRow, { done: true, label: "Lu", onToggle: (next: boolean) => seen.push(next) }, () =>
        h("span", "Rishon"),
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    host.querySelector<HTMLElement>('[role="checkbox"]')!.click();
    expect(seen).toEqual([false]);
    expect(haptic).toHaveBeenCalledTimes(1);
    expect(haptic).toHaveBeenCalledWith("undo");
  });

  it("is the only one: no page draws its own round check button", () => {
    const handMade = /<button[^>]*role="checkbox"[^>]*>\s*<CheckMark[^>]*\/>\s*<\/button>/;
    const pages = vueFiles("src").filter(
      (path) => !path.endsWith("CheckRing.vue") && handMade.test(source(path)),
    );
    expect(pages).toEqual([]);
  });

  it("leaves the beat to the control: the page that writes does not beat again", () => {
    /** The body of a function or of an arrow kept in a constant, up to its closing brace. */
    const bodyOf = (code: string, name: string): string =>
      code.match(
        new RegExp(`(?:function\\s+${name}|const\\s+${name}\\s*=)[\\s\\S]*?\\n\\}`),
      )?.[0] ?? "";
    const control = /<(?:CheckRing|SwipeRow|ReadSlider|AliyaCheck)\b[^>]*?@toggle="([^"]*)"/g;
    for (const path of vueFiles("src")) {
      const code = source(path);
      for (const [, expression] of code.matchAll(control)) {
        for (const [, name] of expression.matchAll(/(\w+)\(/g)) {
          // Handed on to the parent: its own handler is looked at there.
          if (name === "emit" || name === "$emit") continue;
          expect(bodyOf(code, name), `${name} in ${path}`).not.toContain("haptic(");
        }
      }
    }
    // The two handlers of the reading chains, reached through a component.
    for (const [path, name] of [
      ["src/views/ShareReading/DetailSession.vue", "toggleReservationCompletion"],
      ["src/composables/useSessionReservation.ts", "toggleRead"],
    ]) {
      const body = bodyOf(source(path), name);
      expect(body).not.toBe("");
      expect(body).not.toContain("haptic(");
    }
  });
});

describe("FoldChevron, the one chevron of what unfolds", () => {
  it("points down when closed and is turned when open", async () => {
    const open = ref(false);
    const host = mount(() => h(FoldChevron, { open: open.value }));
    const chevron = host.querySelector(".fold-chevron")!;
    expect(chevron.classList.contains("is-open")).toBe(false);
    open.value = true;
    await nextTick();
    expect(chevron.classList.contains("is-open")).toBe(true);
  });

  it("turns on the motion tokens, and not at all with less motion", () => {
    const css = source("src/components/icons/FoldChevron.vue");
    expect(css).toContain("transition: transform var(--motion-mid) var(--ease-enter)");
    expect(css).toContain("rotate(180deg)");
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
    expect(css).toMatch(/:root\.perf-lite \.fold-chevron/);
  });

  // The pages whose fold already moved onto it; a page added here stays.
  const FOLDS = [
    "src/components/TehilimDivisionList.vue",
    "src/components/ReadingEncadrement.vue",
    "src/components/AppSelect.vue",
    "src/components/LanguageSelector.vue",
    "src/views/StudyPage.vue",
    "src/views/TextReading/LiturgyText.vue",
    "src/views/ShareReading/MyCreatedSessions.vue",
    "src/views/ShareReading/detailSession/PrayerNamesCard.vue",
  ];
  it.each(FOLDS)("%s folds with it, not with a swapped or hand-turned chevron", (path) => {
    const code = source(path);
    expect(code).toContain("<FoldChevron");
    expect(code).not.toMatch(/'chevron-up' : 'chevron-down'/);
    expect(code).not.toMatch(/chevron-(down|right)"[^>]*rotate-(90|180)/s);
  });
});

describe("Waiting, shown the same way", () => {
  // No ring that turns with a sentence under it: gray shapes instead.
  const PAGES = [
    "src/views/ProfilePage.vue",
    "src/views/profilePage/native/NativeProfileHome.vue",
    "src/views/profilePage/native/NativeProfileSection.vue",
    "src/views/ShareReading/ShareHomePage.vue",
    "src/views/ShareReading/DetailSession.vue",
  ];
  it.each(PAGES)("%s waits with skeleton shapes, not with a ring", (path) => {
    const code = source(path);
    expect(code).not.toMatch(/border-t-primary[^"]*animate-spin|animate-spin[^"]*border-t-primary/);
    expect(code).toMatch(/class="skeleton\b/);
    expect(code).toContain("aria-busy");
  });

  it("keeps the wait readable by a screen reader", () => {
    for (const path of PAGES.filter((page) => !page.endsWith("NativeProfileSection.vue"))) {
      expect(source(path)).toMatch(/role="status"/);
    }
  });

  // A button that works shows it with BusyIcon or SwapIcon, which turn the
  // spinner themselves: no hand-placed spinner next to a `v-else` icon.
  const BUTTONS = [
    "src/views/StudyPage.vue",
    "src/views/ShareReading/NewSession.vue",
    "src/views/profilePage/SecuritySettings.vue",
    "src/components/announcements/AnnouncementPoll.vue",
  ];
  it.each(BUTTONS)("%s has no hand-placed spinner in a button", (path) => {
    expect(source(path)).not.toMatch(/name="spinner"/);
  });
});

describe("CatalogSearchField, the one search field", () => {
  function mountField(props: Record<string, unknown> = {}) {
    const term = ref("");
    const host = mount(() =>
      h(CatalogSearchField, {
        term: term.value,
        "onUpdate:term": (value: string) => (term.value = value),
        placeholder: "Rechercher un cours",
        ...props,
      }),
    );
    return { host, term, input: host.querySelector<HTMLInputElement>("input")! };
  }

  it("is a named search box whose keyboard shows the search key", () => {
    const { input } = mountField();
    expect(input.getAttribute("role")).toBe("searchbox");
    expect(input.getAttribute("enterkeyhint")).toBe("search");
    expect(input.getAttribute("aria-label")).toBe("Rechercher un cours");
    expect(mountField({ label: "Chercher" }).input.getAttribute("aria-label")).toBe("Chercher");
    expect(input.hasAttribute("data-autofocus")).toBe(false);
    expect(mountField({ autofocus: true }).input.hasAttribute("data-autofocus")).toBe(true);
  });

  it("follows the typing and shows a cross that clears it", async () => {
    const onClear = vi.fn();
    const { host, term, input } = mountField({ onClear });
    expect(host.querySelector("button")).toBeNull();
    input.value = "chabbat";
    input.dispatchEvent(new Event("input"));
    await nextTick();
    expect(term.value).toBe("chabbat");
    const cross = host.querySelector<HTMLButtonElement>("button")!;
    expect(cross.getAttribute("type")).toBe("button");
    expect(cross.getAttribute("aria-label")).toBe(fr.common.clearSearch);
    cross.click();
    await nextTick();
    expect(term.value).toBe("");
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("places the magnifier and the cross with logical insets, for Hebrew", () => {
    const code = source("src/components/CatalogSearchField.vue");
    expect(code).toContain("absolute start-4");
    expect(code).toMatch(/absolute end-/);
    expect(code).toContain("!ps-11");
    expect(code).not.toMatch(/\b(left|right)-\d|!p[lr]-\d/);
  });

  // The pages that had drawn their own field.
  const PAGES = [
    "src/views/Chiourim/ChiourimPage.vue",
    "src/views/Chiourim/AuteurChiourimPage.vue",
    "src/views/ShareReading/ShareHomePage.vue",
    "src/views/ShareReading/DetailSession.vue",
  ];
  it.each(PAGES)("%s searches with it", (path) => {
    const code = source(path);
    expect(code).toContain("<CatalogSearchField");
    // No field of its own left: no input padded for a magnifier, read by hand.
    expect(code).not.toMatch(/class="field !p[sl]-11/);
    expect(code).not.toContain("liveValue(");
  });
});
