import { firstReaching } from "./firstReaching";

/**
 * A long text laid out a slice at a time (docs/design.md, "A long text is laid
 * out from the top").
 *
 * A chapter of Talmud with its translation is up to nineteen thousand
 * elements: laid out in one go, a phone answers nothing for the better part of
 * a second. Only what is near the screen is laid out at once
 * (`content-visibility: auto`), the rest follows from the top down, a few
 * passages per frame, and nothing is left of it at the end: the page is then
 * the one it always was, for what reads positions in it (the place to resume,
 * the landmarks of the menu, the table, the pinch) and for a browser that
 * would make the text jump as it learns its height (Safari does not anchor
 * the scroll).
 *
 * Whatever is about to move the page, or to measure it, asks for the whole
 * text first: `layTextNow`.
 */

/** A text shorter than this, in passages, is laid out in one go. */
const LONG_TEXT = 80;
/** What a slice may take of a frame, in ms. */
const SLICE_MS = 10;
const FIRST_SLICE = 8;
const LARGEST_SLICE = 80;

/** The text being laid out; one at a time, the last one asked. */
let current: { finish: () => void } | null = null;

/** Someone asked for true positions since the last frame. */
let askedWhole = false;

/**
 * The rest of the text at once, for who needs its true positions. It holds
 * until the next frame: a translation comes in, the page is put back on its
 * line, and the text that starts being laid out right after must not take from
 * it the heights it was put on.
 */
export function layTextNow(): void {
  current?.finish();
  if (askedWhole || typeof requestAnimationFrame === "undefined") return;
  askedWhole = true;
  requestAnimationFrame(() => (askedWhole = false));
}

function rest(unit: HTMLElement, height: number): void {
  unit.style.setProperty("content-visibility", "auto");
  unit.style.setProperty("contain-intrinsic-block-size", `auto ${Math.round(height)}px`);
}

function lay(unit: HTMLElement): void {
  unit.style.removeProperty("content-visibility");
  unit.style.removeProperty("contain-intrinsic-block-size");
}

/**
 * To call once the passages are in the page and before it is drawn (a
 * `flush: "post"` watcher). `heightOf` is a guess of the height of a passage:
 * the closer, the less the scroll bar moves meanwhile. `fromTheTop`: the page
 * stands on its first screen (useScrollFrame knows).
 *
 * Neither this nor `heightOf` may ask the window for its size or its scroll:
 * the whole text would be laid out for the answer.
 *
 * Does nothing when the text is short, when it is already read from its
 * middle (what is above the screen would push it), or in a browser that does
 * not know `content-visibility`.
 */
export function layTextGradually(
  units: readonly HTMLElement[],
  heightOf: (index: number) => number,
  fromTheTop: boolean,
): void {
  current?.finish();
  if (askedWhole || units.length < LONG_TEXT || typeof CSS === "undefined") return;
  if (!CSS.supports?.("content-visibility", "auto")) return;
  if (!fromTheTop) return;

  units.forEach((unit, index) => rest(unit, heightOf(index)));
  let next = 0;
  let slice = FIRST_SLICE;
  let frame = requestAnimationFrame(step);
  const state = { finish };
  current = state;

  function finish(): void {
    cancelAnimationFrame(frame);
    if (current === state) current = null;
    // Gone below passages not laid out yet: they take their height above the
    // screen, and the line under the eyes stays where it is.
    const held = next < units.length && window.scrollY > 0 ? firstReaching(units, 0) : null;
    const top = held?.getBoundingClientRect().top ?? 0;
    for (; next < units.length; next++) lay(units[next]);
    if (!held?.isConnected) return;
    const moved = held.getBoundingClientRect().top - top;
    if (Math.abs(moved) >= 0.5) window.scrollBy(0, moved);
  }

  function step(): void {
    const first = units[next];
    if (!first?.isConnected || first.getBoundingClientRect().bottom < 0) {
      finish();
      return;
    }
    const startedAt = performance.now();
    const end = Math.min(units.length, next + slice);
    for (; next < end; next++) lay(units[next]);
    // Reading a height is what lays the slice out, here rather than later.
    void units[end - 1].offsetHeight;
    const took = Math.max(1, performance.now() - startedAt);
    slice = Math.min(LARGEST_SLICE, Math.max(1, Math.round((slice * SLICE_MS) / took)));
    if (next < units.length) frame = requestAnimationFrame(step);
    else if (current === state) current = null;
  }
}
