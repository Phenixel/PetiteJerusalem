import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, reactive } from "vue";
import TabIcon from "../components/icons/tab/TabIcon.vue";

/**
 * The icons of the bottom bar, drawn in pieces: the flourish answers a
 * touch, and nothing else (docs/design.md, "The tab icons are drawn in
 * pieces").
 */
const unmounts: (() => void)[] = [];

function mount() {
  const props = reactive({ name: "home" as const, open: true, beat: 0 });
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
