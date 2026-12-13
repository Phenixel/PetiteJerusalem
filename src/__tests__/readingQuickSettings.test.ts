// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";

vi.mock("../services/haptics", () => ({ haptic: vi.fn() }));

import ReadingQuickSettings, { type QuickSetting } from "../components/ReadingQuickSettings.vue";
import { haptic } from "../services/haptics";

/**
 * The quick settings of a reading page: a long press on the round button
 * fans them out, the finger slides to one, and letting go applies it. Let
 * go elsewhere, nothing changes; a short press is still the button's.
 */

const SETTINGS: QuickSetting[] = [
  { id: "scheme", icon: "moon", label: "Fond sombre" },
  { id: "scroll", icon: "play", label: "Défilement automatique" },
  { id: "bigger", glyph: "A+", label: "Texte plus grand", disabled: true },
  { id: "smaller", glyph: "A−", label: "Texte plus petit" },
];

let app: App | null = null;
let button: HTMLButtonElement;
let picked: string[];
let clicks: number;

function mount(disabled = false): void {
  const host = document.createElement("div");
  const wrap = document.createElement("div");
  button = document.createElement("button");
  wrap.appendChild(button);
  document.body.append(wrap, host);
  // The button's center is at (300, 600); the fan opens toward the left.
  button.getBoundingClientRect = () =>
    ({ left: 278, right: 322, top: 578, bottom: 622, width: 44, height: 44 }) as DOMRect;
  clicks = 0;
  button.addEventListener("click", () => clicks++);
  picked = [];
  app = createApp({
    render: () =>
      h(ReadingQuickSettings, {
        anchor: button,
        settings: SETTINGS,
        disabled,
        onPick: (id: string) => picked.push(id),
      }),
  });
  app.mount(host);
}

function pointer(type: string, x: number, y: number): void {
  const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, button: 0 });
  Object.defineProperty(event, "pointerId", { value: 1 });
  button.dispatchEvent(event);
}

const items = () => [...document.querySelectorAll(".quick-item")];

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
});
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.mocked(haptic).mockClear();
});

describe("the quick settings under the finger", () => {
  it("fans out after a long press, one item per setting, with one firm beat", async () => {
    mount();
    await nextTick();
    pointer("pointerdown", 300, 600);
    vi.advanceTimersByTime(300);
    await nextTick();
    expect(items()).toHaveLength(0);
    vi.advanceTimersByTime(100);
    await nextTick();
    expect(items()).toHaveLength(4);
    expect(haptic).toHaveBeenCalledWith("press");
    // The first sits beside the button, the last straight above it.
    const first = items()[0] as HTMLElement;
    const last = items()[3] as HTMLElement;
    expect(first.style.getPropertyValue("--x")).toBe("-92px");
    expect(first.style.getPropertyValue("--y")).toBe("0px");
    expect(last.style.getPropertyValue("--x")).toBe("0px");
    expect(last.style.getPropertyValue("--y")).toBe("-92px");
  });

  it("applies the setting the finger is let go on, and keeps the click from the button", async () => {
    mount();
    await nextTick();
    pointer("pointerdown", 300, 600);
    vi.advanceTimersByTime(400);
    await nextTick();
    pointer("pointermove", 215, 602);
    await nextTick();
    expect(items()[0].classList.contains("is-active")).toBe(true);
    // Its name is on the setting itself, behind the icon, leaning away from
    // the button: a little for the one level with it, more for the one above.
    expect(items()[0].querySelector(".quick-label")?.textContent).toBe("Fond sombre");
    expect(items().map((el) => (el as HTMLElement).style.getPropertyValue("--tilt"))).toEqual([
      "14deg",
      "29deg",
      "43deg",
      "58deg",
    ]);
    expect(haptic).toHaveBeenCalledWith("tick");
    pointer("pointerup", 215, 602);
    button.click();
    expect(picked).toEqual(["scheme"]);
    expect(haptic).toHaveBeenCalledWith("done");
    expect(clicks).toBe(0);
  });

  it("changes nothing when the finger is let go elsewhere", async () => {
    mount();
    await nextTick();
    pointer("pointerdown", 300, 600);
    vi.advanceTimersByTime(400);
    await nextTick();
    pointer("pointermove", 100, 200);
    pointer("pointerup", 100, 200);
    button.click();
    await nextTick();
    expect(picked).toEqual([]);
    expect(clicks).toBe(0);
    vi.advanceTimersByTime(500);
    await nextTick();
    expect(items()).toHaveLength(0);
  });

  it("does not offer a setting that has nothing to do", async () => {
    mount();
    await nextTick();
    pointer("pointerdown", 300, 600);
    vi.advanceTimersByTime(400);
    await nextTick();
    // Right on the third setting (the largest size is reached).
    const third = items()[2] as HTMLElement;
    const x = 300 + parseInt(third.style.getPropertyValue("--x"));
    const y = 600 + parseInt(third.style.getPropertyValue("--y"));
    pointer("pointermove", x, y);
    await nextTick();
    expect(third.classList.contains("is-active")).toBe(false);
    pointer("pointerup", x, y);
    expect(picked).toEqual([]);
  });

  it("leaves a short press to the button", async () => {
    mount();
    await nextTick();
    pointer("pointerdown", 300, 600);
    vi.advanceTimersByTime(120);
    pointer("pointerup", 300, 600);
    button.click();
    vi.advanceTimersByTime(600);
    await nextTick();
    expect(items()).toHaveLength(0);
    expect(clicks).toBe(1);
    expect(picked).toEqual([]);
  });

  it("does not open for a finger that scrolls away, nor while the menu is open", async () => {
    mount();
    await nextTick();
    pointer("pointerdown", 300, 600);
    pointer("pointermove", 300, 570);
    vi.advanceTimersByTime(600);
    await nextTick();
    expect(items()).toHaveLength(0);
    app?.unmount();
    document.body.innerHTML = "";
    mount(true);
    await nextTick();
    pointer("pointerdown", 300, 600);
    vi.advanceTimersByTime(600);
    await nextTick();
    expect(items()).toHaveLength(0);
  });
});
