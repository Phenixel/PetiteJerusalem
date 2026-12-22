import { layTextNow } from "./gradualLayout";

/**
 * What the reading text needs while it changes size (docs/design.md, "The
 * text changes size in one move").
 *
 * The line being read stays where it is. A larger text pushes everything
 * under it down: without this, the line one was reading slides away during
 * the change (and jumps away where the size changes at once). The line a
 * third of the way down the screen is taken as the one being read, by the top
 * of its box. Where that top is above the screen (a long paragraph, or a point
 * between two passages, which finds the whole text), holding it let the line
 * go: a character of the line is held instead. The page is scrolled, frame
 * after frame, by what that line moved. Some browsers anchor the scroll by
 * themselves and some do not (the iOS web view); this does not ask which:
 * where the browser already held the line, there is nothing left to correct.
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
  layTextNow();

  const line = lineBeingRead();
  const spot = line && spotIn(line);
  const scroller = line ? scrollerOf(line) : null;
  // At the very top, the text grows downward from its title: nothing to hold.
  const held = spot && (scroller ? scroller.scrollTop : window.scrollY) > 0 ? spot : null;
  const top = held ? topOf(held) : null;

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
    const now = held && topOf(held);
    if (now === null || top === null) return;
    const moved = now - top;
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

/*
 * The screen changes width: a foldable opened or closed, a phone turned, a
 * window resized. The lines of the text are wrapped again at the new width,
 * so the text above the place being read gets shorter (wider lines) or
 * longer (narrower ones), while the page keeps the same scroll offset in
 * pixels: the reader landed pages further or pages back. Browsers that
 * anchor the scroll by themselves (Chrome, the Android web view) hold an
 * element, not a word: in a prayer, one paragraph can run over several
 * screens, and its top stays where it was while its lines move under the
 * eyes. The iOS web view anchors nothing.
 *
 * So the place being read is noted as the page moves and when it rests, as a
 * character of the text and its height on the screen, and when the width
 * changes, the page is scrolled until that character is back at the same
 * share of the screen's height. It is a word, not a box: it stays right inside a long
 * paragraph. The layout can keep moving for a moment after a fold (the side
 * rail, the column of commentaries, a page form measured for the width), so
 * the place is held for a short while, until a finger, the wheel or a key
 * takes the page.
 */

/** A place in the text: a character, or a box where no character was found. */
type Spot = { node: Text; offset: number } | { node: Element; offset: null };

/** Where the reader was: the spot, its height as a share of the screen, the width. */
interface ReadingMark {
  spot: Spot;
  share: number;
  width: number;
}

/** How long after the last change of width the place is still held, in ms. */
const RESIZE_HOLD_MS = 800;
/**
 * The place is noted at most this often, in ms, while the page moves: during
 * a long scroll too (the auto-scroll never stops), so that a fold in the
 * middle of it does not bring back a place left long ago.
 */
const NOTE_EVERY_MS = 150;
/** Across the column, where a character is looked for, as shares of its width. */
const READING_ACROSS = [0.5, 0.25, 0.75];

/** The character under a point, where the browser can tell (all current ones). */
function characterAt(x: number, y: number): { node: Node; offset: number } | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  if (typeof doc.caretPositionFromPoint === "function") {
    const position = doc.caretPositionFromPoint(x, y);
    return position ? { node: position.offsetNode, offset: position.offset } : null;
  }
  if (typeof doc.caretRangeFromPoint === "function") {
    const range = doc.caretRangeFromPoint(x, y);
    return range ? { node: range.startContainer, offset: range.startOffset } : null;
  }
  return null;
}

/**
 * The place being read now, in the sized text: the character at the reading
 * line, or the piece of text there (lineBeingRead) where no character is
 * found; null when no sized text is on screen.
 */
function spotBeingRead(): Spot | null {
  const texts = [...document.querySelectorAll(".reading-scaled")];
  if (!texts.length) return null;
  for (const share of READING_LINES) {
    const y = window.innerHeight * share;
    for (const text of texts) {
      const box = text.getBoundingClientRect();
      if (box.top > y || box.bottom < y || box.width < 1) continue;
      for (const across of READING_ACROSS) {
        const found = characterAt(box.left + box.width * across, y);
        // The caret can fall between two verses, on the box that holds them:
        // only a character of this text counts.
        if (found?.node instanceof Text && text.contains(found.node) && found.node.length) {
          return { node: found.node, offset: Math.min(found.offset, found.node.length - 1) };
        }
      }
    }
  }
  const line = lineBeingRead();
  return line ? { node: line, offset: null } : null;
}

/**
 * What to hold in the box found at the reading line: the box itself when its
 * top is on the screen (a word goes from one line to the next as the text
 * grows, a top does not), or else the piece of text there, or its character.
 */
function spotIn(line: Element): Spot {
  const box = line.getBoundingClientRect();
  if (box.top >= 0) return { node: line, offset: null };
  for (const share of READING_LINES) {
    const y = window.innerHeight * share;
    if (box.top > y || box.bottom < y) continue;
    for (const across of READING_ACROSS) {
      const found = characterAt(box.left + box.width * across, y);
      if (found?.node instanceof Text && line.contains(found.node) && found.node.length) {
        const piece = found.node.parentElement;
        if (piece && piece.getBoundingClientRect().top >= 0) return { node: piece, offset: null };
        return { node: found.node, offset: Math.min(found.offset, found.node.length - 1) };
      }
    }
  }
  return { node: line, offset: null };
}

/** Where a spot stands on the screen now; null when it has left the page. */
function topOf(spot: Spot): number | null {
  if (!spot.node.isConnected) return null;
  if (spot.offset === null) return spot.node.getBoundingClientRect().top;
  const range = document.createRange();
  const end = Math.min(spot.offset + 1, spot.node.length);
  range.setStart(spot.node, Math.max(0, end - 1));
  range.setEnd(spot.node, end);
  // One character, so one box: a collapsed range has none in some browsers.
  const box = range.getClientRects()[0] ?? range.getBoundingClientRect();
  return box.height || box.width ? box.top : null;
}

let mark: ReadingMark | null = null;
/** The hold under way after a change of width. */
let holding: { until: number; frame: number } | null = null;
let noteTimer = 0;

/** Notes where the reader is, from the page as it is now. */
function noteReadingMark(): void {
  noteTimer = 0;
  if (holding) return;
  // At the very top of a text there is nothing to hold: it stays at its top.
  const spot = window.scrollY > 0 ? spotBeingRead() : null;
  const top = spot ? topOf(spot) : null;
  mark =
    spot && top !== null
      ? { spot, share: top / window.innerHeight, width: window.innerWidth }
      : null;
}

function noteSoon(): void {
  if (holding || noteTimer) return;
  noteTimer = window.setTimeout(noteReadingMark, NOTE_EVERY_MS);
}

/** Brings the noted spot back to its share of the screen; false once it is gone. */
function putBack(held: ReadingMark): boolean {
  const top = topOf(held.spot);
  if (top === null) return false;
  const moved = top - held.share * window.innerHeight;
  if (Math.abs(moved) >= 0.5) window.scrollBy(0, moved);
  return true;
}

function release(): void {
  if (!holding) return;
  cancelAnimationFrame(holding.frame);
  holding = null;
  window.removeEventListener("touchstart", release);
  window.removeEventListener("wheel", release);
  window.removeEventListener("keydown", release);
  noteReadingMark();
}

function onWindowResize(): void {
  const held = mark;
  // A change of height alone (the address bar, the keyboard) does not wrap
  // the lines again: nothing moves, the place is only noted afresh.
  if (!held || held.width === window.innerWidth) {
    noteSoon();
    return;
  }
  clearTimeout(noteTimer);
  noteTimer = 0;
  if (!putBack(held)) {
    // The text read is no longer on the page (another chapter): nothing to hold.
    if (holding) release();
    else noteSoon();
    return;
  }
  if (holding) {
    holding.until = performance.now() + RESIZE_HOLD_MS;
    return;
  }
  holding = { until: performance.now() + RESIZE_HOLD_MS, frame: 0 };
  const hold = (): void => {
    if (!holding) return;
    if (!putBack(held) || performance.now() >= holding.until) release();
    else holding.frame = requestAnimationFrame(hold);
  };
  holding.frame = requestAnimationFrame(hold);
  // The page is the reader's as soon as they take it.
  window.addEventListener("touchstart", release, { passive: true });
  window.addEventListener("wheel", release, { passive: true });
  window.addEventListener("keydown", release);
}

let stopWatching: (() => void) | null = null;

/**
 * Keeps the place being read when the screen changes width. Once for the
 * whole app: it only acts on a page that shows sized reading text
 * (`.reading-scaled`, the same text A− / A+ holds in place). Returns what
 * stops it.
 */
export function keepReadingPlaceAcrossWidths(): () => void {
  if (stopWatching) return stopWatching;
  if (typeof window === "undefined") return () => {};
  window.addEventListener("scroll", noteSoon, { passive: true });
  window.addEventListener("resize", onWindowResize, { passive: true });
  // A text that arrives or unfolds moves the place without a scroll.
  const sizes =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => {
          if (!mark || mark.width === window.innerWidth) noteSoon();
        })
      : null;
  sizes?.observe(document.body);
  stopWatching = () => {
    window.removeEventListener("scroll", noteSoon);
    window.removeEventListener("resize", onWindowResize);
    sizes?.disconnect();
    release();
    clearTimeout(noteTimer);
    noteTimer = 0;
    mark = null;
    stopWatching = null;
  };
  return stopWatching;
}
