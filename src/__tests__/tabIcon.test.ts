import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, reactive } from "vue";
import TabIcon, { type TabIconName } from "../components/icons/tab/TabIcon.vue";

/**
 * The icons of the bottom bar, drawn in pieces: the flourish answers a
 * touch, and nothing else (docs/design.md, "The tab icons are drawn in
 * pieces").
 */
const unmounts: (() => void)[] = [];

function mount(name: TabIconName = "home") {
  const props = reactive({ name, open: true, beat: 0 });
  const host = document.createElement("div");
  const app = createApp({ render: () => h(TabIcon, props) });
  app.mount(host);
  unmounts.push(() => app.unmount());
  const svg = host.querySelector("svg")!;
  const settle = async () => {
    for (let i = 0; i < 4; i++) await nextTick();
  };
  return { props, svg, settle, playing: () => svg.classList.contains("is-playing") };
}

describe("TabIcon", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    unmounts.splice(0).forEach((unmount) => unmount());
    document.documentElement.classList.remove("perf-lite");
    vi.useRealTimers();
  });

  it("does not move when it is first drawn, even open", async () => {
    const icon = mount();
    await icon.settle();
    expect(icon.svg.classList.contains("is-open")).toBe(true);
    expect(icon.playing()).toBe(false);
  });

  it("plays at each touch, then rests", async () => {
    const icon = mount();
    for (let touch = 1; touch <= 2; touch++) {
      icon.props.beat = touch;
      await icon.settle();
      expect(icon.playing()).toBe(true);
      vi.advanceTimersByTime(1400);
      await icon.settle();
      expect(icon.playing()).toBe(false);
    }
  });

  it("lets the gears of the profile turn for a couple of seconds", async () => {
    const icon = mount("profile");
    icon.props.beat = 1;
    await icon.settle();
    vi.advanceTimersByTime(1400);
    await icon.settle();
    expect(icon.playing()).toBe(true);
    vi.advanceTimersByTime(1300);
    await icon.settle();
    expect(icon.playing()).toBe(false);
  });

  it("lets the scroll of Study open from rolled up, rising and bending", async () => {
    const icon = mount("study");
    // The flat parchment and the arched one that stands in for it at the top.
    expect(
      icon.svg.querySelectorAll(".scroll .parchment.flat, .scroll .parchment.arch"),
    ).toHaveLength(2);
    icon.props.beat = 1;
    await icon.settle();
    expect(icon.playing()).toBe(true);
    const source = readFileSync("src/components/icons/tab/TabIcon.vue", "utf8");
    // Nearly rolled up at first, a narrow strip of parchment between the
    // rollers, and the closed tab shows that same pose: both read it from one
    // place, so the flourish starts from the icon seen before the touch.
    expect(source).toMatch(/--rolled-up-shift: 2\.2px;/);
    expect(source).toMatch(/\.roller-left \{\s*transform: translateX\(var\(--rolled-up-shift\)\);/);
    expect(source).toMatch(
      /@keyframes roller-left-opens \{\s*0%,\s*12% \{\s*transform: translateX\(var\(--rolled-up-shift\)\)/,
    );
    expect(source).toMatch(/\.parchment \{\s*transform: scaleX\(var\(--rolled-up-width\)\);/);
    vi.advanceTimersByTime(1400);
    await icon.settle();
    expect(icon.playing()).toBe(false);
  });

  it("binds the Sidour on the right: it opens to the right", async () => {
    const icon = mount("sidour");
    icon.props.open = false;
    await icon.settle();
    // The cover lies left of the spine (x = 12) and the book moves right to
    // put its spine on the right while closed.
    const cover = icon.svg.querySelector(".cover-board")!.getAttribute("d")!;
    const xs = [...cover.matchAll(/[MH](-?[\d.]+)/g)].map((match) => Number(match[1]));
    expect(Math.max(...xs)).toBeLessThanOrEqual(12);
    const source = readFileSync("src/components/icons/tab/TabIcon.vue", "utf8");
    expect(source).toMatch(/\.book \{\s*transform: translateX\(6px\);/);
    // Closed, the right page is folded away under the cover.
    expect(source).toMatch(/\.page-right \{\s*transform: scaleX\(0\);/);
  });

  it("stops its flourish when the tab is left", async () => {
    const icon = mount();
    icon.props.beat = 1;
    await icon.settle();
    icon.props.open = false;
    await icon.settle();
    expect(icon.playing()).toBe(false);
  });

  it("opens without travelling on a small machine or with less motion asked for", async () => {
    document.documentElement.classList.add("perf-lite");
    const icon = mount();
    icon.props.beat = 1;
    await icon.settle();
    expect(icon.playing()).toBe(false);

    // The rule that cuts the transitions must outweigh those of `.is-open`:
    // written with one class, it lost to them and the icons still moved.
    const source = readFileSync("src/components/icons/tab/TabIcon.vue", "utf8");
    expect(source).toMatch(
      /prefers-reduced-motion: reduce\) \{\s*\.tab-drawing\.tab-drawing \* \{\s*transition: none;\s*animation: none;/,
    );
  });
});
