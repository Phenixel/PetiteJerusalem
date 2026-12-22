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
    expect(css).toMatch(
      /:root\.perf-lite \.reading-scaled,\s*:root\.reading-size-instant \.reading-scaled \{\s*transition: none;/,
    );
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

  it("holds the passage, not the whole text, from a point between two passages", () => {
    // The point falls in the gap: what is found there is the text, whose top
    // is far above the screen and does not move when the passages grow.
    const whole = document.querySelector<HTMLElement>(".reading-scaled")!;
    whole.getBoundingClientRect = () =>
      ({ top: -7000, bottom: 9000, left: 0, width: 300 }) as DOMRect;
    document.elementsFromPoint = () => [whole];
    const doc = document as unknown as { caretPositionFromPoint?: unknown };
    doc.caretPositionFromPoint = () => ({ offsetNode: line.firstChild, offset: 2 });
    try {
      holdReadingPlace(100);
      top = 345;
      frame();
      expect(scrolled).toEqual([45]);
    } finally {
      delete doc.caretPositionFromPoint;
    }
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

  it("holds nothing at the very top of a text, nor where no sized text is under the line", () => {
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
    holdReadingPlace(100);
    top = 340;
    frame();
    frame(200);
    expect(scrolled).toEqual([]);

    Object.defineProperty(window, "scrollY", { value: 1200, configurable: true });
    document.elementsFromPoint = () => [document.getElementById("menu")!];
    holdReadingPlace(100);
    top = 380;
    frame();
    frame(200);
    expect(scrolled).toEqual([]);
  });

  it("does nothing on a page with no sized text", () => {
    document.body.innerHTML = `<p>Elsewhere</p>`;
    holdReadingPlace(100);
    expect(frames).toHaveLength(0);
  });

  it("keeps the same line when the size is pressed again during the move", () => {
    holdReadingPlace(100);
    top = 320;
    frame(80);
    expect(scrolled).toEqual([20]);
    // A second press: the line is not taken again (it would be the same),
    // the hold only lasts longer.
    const looked = vi.fn(() => [line]);
    document.elementsFromPoint = looked;
    holdReadingPlace(100);
    expect(looked).not.toHaveBeenCalled();
    top += 15;
    frame(80);
    expect(scrolled).toEqual([20, 15]);
    top += 5;
    frame(80);
    expect(scrolled).toEqual([20, 15, 5]);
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

describe("the text far from the screen, while the size changes", () => {
  let frames: FrameRequestCallback[] = [];
  let now = 0;
  const supports = vi.fn(() => true);

  function frame(ms = 16): void {
    now += ms;
    const run = frames;
    frames = [];
    for (const callback of run) callback(now);
  }
  /** A block of text at a place of the page (the screen is 768 px high in jsdom). */
  function block(id: string, top: number, height: number, parent: Element): HTMLElement {
    const element = document.createElement("p");
    element.id = id;
    element.getBoundingClientRect = () => ({ top, height, bottom: top + height }) as DOMRect;
    parent.appendChild(element);
    return element;
  }
  const rests = (id: string): boolean =>
    document.getElementById(id)!.style.getPropertyValue("content-visibility") === "hidden";

  beforeEach(() => {
    frames = [];
    now = 0;
    supports.mockReturnValue(true);
    vi.stubGlobal("CSS", { supports });
    document.documentElement.className = "";
    document.body.innerHTML = `<div class="reading-scaled" id="text"></div>`;
    document.elementsFromPoint = () => [];
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => (frames = []));
  });
  afterEach(() => {
    window.dispatchEvent(new Event("wheel"));
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("rests at the height it has, and wakes when the change is over", () => {
    const text = document.getElementById("text")!;
    text.getBoundingClientRect = () => ({ top: -6000, height: 14000, bottom: 8000 }) as DOMRect;
    block("above", -6000, 4000, text);
    block("just-above", -900, 600, text);
    block("on-screen", 0, 700, text);
    block("just-below", 1100, 1100, text);
    block("below", 3000, 5000, text);

    holdReadingPlace(100);
    expect(rests("above")).toBe(true);
    expect(rests("below")).toBe(true);
    expect(["just-above", "on-screen", "just-below"].map(rests)).toEqual([false, false, false]);
    expect(
      document.getElementById("above")!.style.getPropertyValue("contain-intrinsic-block-size"),
    ).toBe("4000px");

    frame();
    expect(rests("above")).toBe(true);
    frame(200);
    expect(rests("above")).toBe(false);
    expect(rests("below")).toBe(false);
    expect(document.getElementById("above")!.getAttribute("style")).toBe("");
  });

  it("opens a box much taller than the screen and rests its far parts one by one", () => {
    const text = document.getElementById("text")!;
    const wrapper = block("wrapper", -9000, 20000, text);
    block("far-part", -9000, 7000, wrapper);
    block("read-part", -2000, 4000, wrapper);
    block("next-part", 2000, 9000, wrapper);

    holdReadingPlace(100);
    expect(rests("wrapper")).toBe(false);
    expect(["far-part", "read-part", "next-part"].map(rests)).toEqual([true, false, true]);
  });

  it("leaves the pieces of a line alone: only a box can rest", () => {
    const text = document.getElementById("text")!;
    const verse = block("verse", 5000, 40, text);
    verse.style.display = "inline";
    block("far", 6000, 400, text);
    holdReadingPlace(420);
    expect(rests("verse")).toBe(false);
    expect(rests("far")).toBe(true);
  });

  it("finishes the size at once on a device that cannot follow the move", () => {
    block("near", 0, 400, document.getElementById("text")!);
    const instant = () => document.documentElement.classList.contains("reading-size-instant");
    holdReadingPlace(420);
    // The frame of the press may be long, and one slow frame is an accident.
    frame(90);
    frame(70);
    expect(instant()).toBe(false);
    frame(16);
    frame(70);
    expect(instant()).toBe(true);
    frame(300);
    expect(instant()).toBe(false);
  });

  it("lets a device that follows play the whole move", () => {
    block("near", 0, 400, document.getElementById("text")!);
    holdReadingPlace(420);
    for (let i = 0; i < 12; i++) {
      frame(33);
      expect(document.documentElement.classList.contains("reading-size-instant")).toBe(false);
    }
  });

  it("wakes the text at once when a finger takes the page", () => {
    const text = document.getElementById("text")!;
    block("above", -6000, 4000, text);
    holdReadingPlace(400);
    expect(rests("above")).toBe(true);
    window.dispatchEvent(new Event("touchstart"));
    expect(rests("above")).toBe(false);
  });

  it("changes a long text at once where the browser cannot rest it", () => {
    supports.mockReturnValue(false);
    const text = document.getElementById("text")!;
    text.getBoundingClientRect = () => ({ top: -6000, height: 30000, bottom: 24000 }) as DOMRect;
    block("above", -6000, 4000, text);

    holdReadingPlace(100);
    expect(rests("above")).toBe(false);
    expect(document.documentElement.classList.contains("reading-size-instant")).toBe(true);
    frame();
    frame(200);
    expect(document.documentElement.classList.contains("reading-size-instant")).toBe(false);
  });

  it("still animates a short text there", () => {
    supports.mockReturnValue(false);
    const text = document.getElementById("text")!;
    text.getBoundingClientRect = () => ({ top: -500, height: 3000, bottom: 2500 }) as DOMRect;
    holdReadingPlace(100);
    expect(document.documentElement.classList.contains("reading-size-instant")).toBe(false);
  });
});
