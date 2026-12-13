// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { holdReadingPlace } from "../composables/readingPlace";

/**
 * A change of text size is one continuous move, and the line being read does
 * not leave its place (docs/design.md, "The text changes size in one move").
 */

const source = (path: string): string => readFileSync(path, "utf8");

describe("the size of the reading text, as something that moves", () => {
  const css = source("src/assets/main.css");

  it("is a number the browser can animate", () => {
    expect(css).toMatch(
      /@property --reading-scale \{\s*syntax: "<number>";\s*inherits: true;\s*initial-value: 1;\s*\}/,
    );
    expect(css).toMatch(
      /\.reading-scaled \{\s*transition: --reading-scale var\(--motion-slow\) ease;/,
    );
  });

  it("changes at once in lite mode and with reduced motion", () => {
    expect(css).toMatch(/:root\.perf-lite \.reading-scaled \{\s*transition: none;/);
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.reading-scaled \{\s*transition: none;/,
    );
  });

  // Every element that sets the text's size carries the class that animates
  // it; the forms of the page (their lines are measured for one size) do not.
  it.each([
    "src/views/TextReading/TextReadingPage.vue",
    "src/views/Library/DailyReadingItem.vue",
    "src/components/ReadingEncadrement.vue",
  ])("is animated wherever %s sets it", (path) => {
    const tags = source(path).match(/<[A-Za-z][^<>]*'--reading-scale'[^<>]*>/g) ?? [];
    const text = tags.filter((tag) => tag.includes("readingSize.scale.value"));
    const pageForm = tags.filter((tag) => tag.includes("pageFormSize.scale.value"));
    expect(text.length).toBeGreaterThan(0);
    expect(text.length + pageForm.length).toBe(tags.length);
    for (const tag of text) expect(tag).toContain("reading-scaled");
    for (const tag of pageForm) expect(tag).not.toContain("reading-scaled");
  });

  it("holds the line for as long as the transition, and a little more", async () => {
    const { READING_SIZE_CHANGE_MS } = await import("../composables/useReadingSize");
    expect(css).toMatch(/--motion-slow: 360ms/);
    expect(READING_SIZE_CHANGE_MS).toBeGreaterThanOrEqual(360);
    expect(READING_SIZE_CHANGE_MS).toBeLessThan(500);
  });
});

describe("the line being read, while the size changes", () => {
  let line: HTMLElement;
  let top = 300;
  let scrolled: number[] = [];
  let frames: FrameRequestCallback[] = [];
  let now = 0;

  /** Runs the frame that was asked for, `ms` later. */
  function frame(ms = 16): void {
    now += ms;
    const run = frames;
    frames = [];
    for (const callback of run) callback(now);
  }

  beforeEach(() => {
    document.body.innerHTML = `<div class="reading-scaled"><p id="line">Line</p></div><p id="menu">Menu</p>`;
    line = document.getElementById("line")!;
    top = 300;
    scrolled = [];
    frames = [];
    now = 0;
    line.getBoundingClientRect = () => ({ top }) as DOMRect;
    document.elementsFromPoint = () => [document.getElementById("menu")!, line];
    Object.defineProperty(window, "scrollY", { value: 1200, configurable: true });
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => (frames = []));
    window.scrollBy = ((_x: number, y: number) => {
      scrolled.push(y);
      top -= y;
    }) as typeof window.scrollBy;
  });
  afterEach(() => {
    // Lets go of the line held by the last test.
    window.dispatchEvent(new Event("wheel"));
    vi.restoreAllMocks();
  });

  it("scrolls the page by what the line moved, frame after frame, then lets go", () => {
    holdReadingPlace(100);
    top = 340;
    frame();
    expect(scrolled).toEqual([40]);
    top += 25;
    frame();
    expect(scrolled).toEqual([40, 25]);
    // Nothing moved: nothing to correct.
    frame();
    expect(scrolled).toEqual([40, 25]);
    // Past the time of the change, the page is left alone.
    frame(100);
    top += 60;
    frame();
    expect(scrolled).toEqual([40, 25]);
    expect(frames).toHaveLength(0);
  });

  it("takes the sized text under the reading line, not what floats over it", () => {
    const seen: number[] = [];
    document.elementsFromPoint = (_x, y) => {
      seen.push(y);
      return [document.getElementById("menu")!, line];
    };
    holdReadingPlace(100);
    expect(seen).toEqual([window.innerHeight * 0.33]);
    top = 310;
    frame();
    expect(scrolled).toEqual([10]);
  });

  it("gives the page back as soon as a finger takes it", () => {
    holdReadingPlace(400);
    top = 320;
    frame();
    window.dispatchEvent(new Event("touchstart"));
    top += 50;
    frame();
    expect(scrolled).toEqual([20]);
  });

  it("holds nothing at the very top of a text, nor where no sized text is on screen", () => {
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
    holdReadingPlace(400);
    expect(frames).toHaveLength(0);

    Object.defineProperty(window, "scrollY", { value: 1200, configurable: true });
    document.elementsFromPoint = () => [document.getElementById("menu")!];
    holdReadingPlace(400);
    expect(frames).toHaveLength(0);
  });

  it("scrolls the box the text lives in, when it has its own", () => {
    const panel = line.parentElement!;
    panel.style.overflowY = "auto";
    Object.defineProperty(panel, "scrollHeight", { value: 2000 });
    Object.defineProperty(panel, "clientHeight", { value: 500 });
    panel.scrollTop = 300;
    const inPanel: number[] = [];
    panel.scrollBy = ((_x: number, y: number) => {
      inPanel.push(y);
    }) as typeof panel.scrollBy;
    holdReadingPlace(100);
    top = 330;
    frame();
    expect(inPanel).toEqual([30]);
    expect(scrolled).toEqual([]);
  });
});
