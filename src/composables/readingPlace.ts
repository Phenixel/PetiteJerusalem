/**
 * What the reading text needs while it changes size (docs/design.md, "The
 * text changes size in one move").
 *
 * The line being read stays where it is. A larger text pushes everything
 * under it down: without this, the line one was reading slides away during
 * the change (and jumps away where the size changes at once). The line a
 * third of the way down the screen is taken as the one being read, and the
 * page is scrolled, frame after frame, by what that line moved. Some
 * browsers anchor the scroll by themselves and some do not (the iOS web
 * view); this does not ask which: where the browser already held the line,
 * there is nothing left to correct.
 *
 * The text far from the screen rests. An animated size lays the text out
 * again at every frame, and a long text (a whole parasha with its Targum)
 * takes several frames' worth of time to lay out once. So for the time of
 * the change, the blocks more than half a screen away keep the height
 * they have and are left out of the layout (`content-visibility`); only what
 * is on screen follows the move. They are laid out once, at the end, at the
 * new size, as a change without animation would have done. A browser that
 * cannot rest them changes the size of a long text at once instead
 * (`reading-size-instant`, main.css).
 *
 * The move never drags. What is on screen may be one long paragraph, which
 * cannot rest: a device that takes more than a twentieth of a second per
 * frame to follow gets the new size at once, as in lite mode.
 */

/** Where the line being read is looked for, as shares of the screen's height. */
const READING_LINES = [0.33, 0.5, 0.2];
/**
 * Text further than this from the screen rests, in screens. Little is
 * enough: a finger that takes the page wakes the text at once.
 */
const NEAR_SCREENS = 0.5;
/** A box taller than this, in screens, is opened: its far parts rest one by one. */
const TALL_SCREENS = 4;
/** A text longer than this, in screens, is not animated where it cannot rest. */
const LONG_TEXT_SCREENS = 12;
/** How deep a tall box is opened. */
const MAX_DEPTH = 6;
/** A frame longer than this, in ms, is one the device could not keep up with. */
const SLOW_FRAME_MS = 50;
/** That many of them, and the size is finished at once. */
const SLOW_FRAMES = 2;
/** On <html> while a text changes size without animation. */
const INSTANT_CLASS = "reading-size-instant";

/** The change in progress: one at a time, a second press only makes it last. */
let current: { until: number; stop: () => void } | null = null;

/** The scrolling box an element lives in; null for the page itself. */
function scrollerOf(element: Element): HTMLElement | null {
  for (
    let node = element.parentElement;
    node && node !== document.body;
    node = node.parentElement
  ) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && node.scrollHeight > node.clientHeight) {
      return node;
    }
  }
  return null;
}

/** The piece of sized text at the reading line, the deepest one drawn there. */
function lineBeingRead(): Element | null {
  if (typeof document.elementsFromPoint !== "function") return null;
  for (const share of READING_LINES) {
    const stack = document.elementsFromPoint(window.innerWidth / 2, window.innerHeight * share);
    const line = stack.find((element) => element.closest(".reading-scaled"));
    if (line) return line;
  }
  return null;
}

const canRest = (): boolean =>
  typeof CSS !== "undefined" && !!CSS.supports?.("content-visibility", "hidden");

/** A box can rest; a piece of a line (a verse inside its paragraph) cannot. */
function isBox(element: Element): boolean {
  const display = getComputedStyle(element).display;
  return display !== "inline" && display !== "contents";
}

/** Leaves the blocks far from the screen out of the layout; returns them. */
function restFarText(roots: Element[]): HTMLElement[] {
  const rested: HTMLElement[] = [];
  const near = window.innerHeight * NEAR_SCREENS;
  const tall = window.innerHeight * TALL_SCREENS;
  const visit = (parent: Element, depth: number): void => {
    for (const child of parent.children) {
      if (!(child instanceof HTMLElement)) continue;
      const box = child.getBoundingClientRect();
      if (box.height < 1 || !isBox(child)) continue;
      if (box.bottom < -near || box.top > window.innerHeight + near) {
        rested.push(child);
      } else if (depth < MAX_DEPTH && box.height > tall && child.childElementCount > 0) {
        visit(child, depth + 1);
      }
    }
  };
  for (const root of roots) visit(root, 0);
  // Read first, write after: one layout for the lot.
  const heights = rested.map((block) => block.getBoundingClientRect().height);
  rested.forEach((block, index) => {
    block.style.setProperty("contain-intrinsic-block-size", `${heights[index]}px`);
    block.style.setProperty("content-visibility", "hidden");
  });
  return rested;
}

function wake(rested: HTMLElement[]): void {
  for (const block of rested) {
    block.style.removeProperty("content-visibility");
    block.style.removeProperty("contain-intrinsic-block-size");
  }
}

/**
 * To call just before the size changes. Lasts `duration` ms (the time the
 * change takes); a finger or the wheel taking the page ends it at once.
 */
export function holdReadingPlace(duration: number): void {
  if (typeof document === "undefined") return;
  if (current) {
    // A second press during the move: the same line, the same text at rest.
    current.until = performance.now() + duration;
    return;
  }
  const roots = [...document.querySelectorAll(".reading-scaled")];
  if (!roots.length) return;

  const line = lineBeingRead();
  const scroller = line ? scrollerOf(line) : null;
  // At the very top, the text grows downward from its title: nothing to hold.
  const held = line && (scroller ? scroller.scrollTop : window.scrollY) > 0 ? line : null;
  const top = held ? held.getBoundingClientRect().top : 0;

  let rested: HTMLElement[] = [];
  let instant = false;
  if (canRest()) rested = restFarText(roots);
  else {
    const length = roots.reduce((sum, root) => sum + root.getBoundingClientRect().height, 0);
    instant = length > window.innerHeight * LONG_TEXT_SCREENS;
    if (instant) document.documentElement.classList.add(INSTANT_CLASS);
  }

  const state = { until: performance.now() + duration, stop };
  let frame = 0;
  let lastFrame = 0;
  let slowFrames = 0;

  /** Puts the line back where it was; reading its place lays the text out. */
  function settle(): void {
    if (!held?.isConnected) return;
    const moved = held.getBoundingClientRect().top - top;
    if (Math.abs(moved) >= 0.5) (scroller ?? window).scrollBy(0, moved);
  }
  function stop(): void {
    cancelAnimationFrame(frame);
    window.removeEventListener("touchstart", stop);
    window.removeEventListener("wheel", stop);
    if (current === state) current = null;
    if (instant) document.documentElement.classList.remove(INSTANT_CLASS);
    if (rested.length) {
      // The text at rest takes its new size, and the line is put back in the
      // same breath: nothing of it is seen.
      wake(rested);
      settle();
    }
  }
  function hold(): void {
    const now = performance.now();
    // The first frame carries the press itself: it is not counted.
    if (lastFrame && now - lastFrame > SLOW_FRAME_MS && ++slowFrames === SLOW_FRAMES) {
      instant = true;
      document.documentElement.classList.add(INSTANT_CLASS);
    }
    lastFrame = now;
    settle();
    if (now < state.until) frame = requestAnimationFrame(hold);
    else stop();
  }

  current = state;
  // The page is the reader's as soon as they take it.
  window.addEventListener("touchstart", stop, { passive: true });
  window.addEventListener("wheel", stop, { passive: true });
  frame = requestAnimationFrame(hold);
}
