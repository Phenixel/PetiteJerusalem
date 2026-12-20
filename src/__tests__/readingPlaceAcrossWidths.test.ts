// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepReadingPlaceAcrossWidths } from "../composables/readingPlace";

/**
 * Opening or closing a foldable, or turning the phone, wraps the reading text
 * again at the new width: the character being read comes back to the same
 * share of the screen (readingPlace.ts, docs/design.md, "The place being read
 * survives a change of width").
 */

describe("the place being read, when the screen changes width", () => {
  let stop: () => void;
  /** Where the character being read stands on the screen. */
  let charTop = 264;
  let scrolled: number[] = [];
  let frames: FrameRequestCallback[] = [];
  let now = 0;
  let text: Text;

  function screen(width: number, height: number): void {
    Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: height, configurable: true });
  }

  /** Runs the frame that was asked for, `ms` later. */
  function frame(ms = 16): void {
    now += ms;
    const run = frames;
    frames = [];
    for (const callback of run) callback(now);
  }

  /** The reader scrolls, and the page is noted a moment later. */
  function scrollAndRest(): void {
    window.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(200);
  }

  function resize(width: number, height: number): void {
    screen(width, height);
    window.dispatchEvent(new Event("resize"));
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    document.body.innerHTML = `<div class="reading-scaled"><p id="prayer"></p></div>`;
    text = document.createTextNode("Un long paragraphe de prière, sur plusieurs écrans.");
    document.getElementById("prayer")!.append(text);
    const sized = document.querySelector(".reading-scaled")!;
    sized.getBoundingClientRect = () =>
      ({ top: -5000, bottom: 5000, left: 20, width: 380 }) as DOMRect;
    charTop = 264;
    scrolled = [];
    frames = [];
    now = 0;
    screen(412, 800);
    Object.defineProperty(window, "scrollY", { value: 1200, configurable: true });
    (document as unknown as { caretRangeFromPoint: unknown }).caretRangeFromPoint = () => {
      const range = document.createRange();
      range.setStart(text, 12);
      return range;
    };
    Range.prototype.getClientRects = function () {
      return (this.startContainer === text
        ? [{ top: charTop, height: 20, width: 8 }]
        : []) as unknown as DOMRectList;
    };
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => (frames = []));
    window.scrollBy = ((_x: number, y: number) => {
      scrolled.push(y);
      charTop -= y;
    }) as typeof window.scrollBy;
    stop = keepReadingPlaceAcrossWidths();
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("brings the character being read back to its share of the screen", () => {
    scrollAndRest();
    // Unfolded: wider lines, the text above is shorter, the character rose
    // high above the screen. The screen is also a little taller.
    charTop = -900;
    resize(840, 900);
    // 264 px of 800 is 0.33 of the screen: 297 px of 900.
    expect(scrolled).toHaveLength(1);
    expect(scrolled[0]).toBeCloseTo(-900 - 297);
    expect(charTop).toBeCloseTo(297);
  });

  it("works the same way back, when the phone is folded", () => {
    scrollAndRest();
    resize(840, 800);
    frame(1000);
    charTop = 2100;
    resize(412, 800);
    expect(charTop).toBeCloseTo(264);
  });

  it("follows the text that still moves for a moment, then lets go", () => {
    scrollAndRest();
    charTop = 600;
    resize(840, 800);
    expect(charTop).toBeCloseTo(264);
    // The column of commentaries settles a frame later and wraps the text again.
    charTop += 40;
    frame();
    expect(charTop).toBeCloseTo(264);
    // Long after, the page is the reader's again.
    frame(1000);
    const count = scrolled.length;
    charTop += 70;
    frame();
    expect(scrolled).toHaveLength(count);
  });

  it("gives the page back as soon as a finger takes it", () => {
    scrollAndRest();
    charTop = 600;
    resize(840, 800);
    window.dispatchEvent(new Event("touchstart"));
    charTop += 50;
    frame();
    expect(scrolled).toHaveLength(1);
  });

  it("moves nothing when only the height changes (address bar, keyboard)", () => {
    scrollAndRest();
    charTop = 230;
    resize(412, 700);
    frame();
    expect(scrolled).toEqual([]);
  });

  it("leaves the top of a text at its top", () => {
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
    scrollAndRest();
    charTop = 600;
    resize(840, 800);
    frame();
    expect(scrolled).toEqual([]);
  });

  it("does nothing on a page without sized reading text", () => {
    document.body.innerHTML = `<p>Les horaires</p>`;
    scrollAndRest();
    resize(840, 800);
    frame();
    expect(scrolled).toEqual([]);
  });

  it("does nothing once the text read has left the page", () => {
    scrollAndRest();
    document.body.innerHTML = `<div class="reading-scaled"><p>Un autre chapitre</p></div>`;
    resize(840, 800);
    frame();
    expect(scrolled).toEqual([]);
  });

  it("is watched for the whole app, from its start", () => {
    expect(readFileSync("src/main.ts", "utf8")).toMatch(/^keepReadingPlaceAcrossWidths\(\);$/m);
  });
});
