/**
 * While the text changes size, the line being read stays where it is.
 *
 * A larger text pushes everything under it down: without this, the line one
 * was reading slides away during the change (and jumps away where the size
 * changes at once). The line a third of the way down the screen is taken as
 * the one being read, and the page is scrolled, frame after frame, by what
 * that line moved (docs/design.md, "The text changes size in one move").
 *
 * Some browsers anchor the scroll by themselves and some do not (the iOS web
 * view); this does not ask which: where the browser already held the line,
 * there is nothing left to correct.
 */

/** Where the line being read is looked for, as shares of the screen's height. */
const READING_LINES = [0.33, 0.5, 0.2];

let release: (() => void) | null = null;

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

/**
 * To call just before the size changes. Holds the line for `duration` ms (the
 * time the change takes), or until a finger or the wheel takes the page.
 */
export function holdReadingPlace(duration: number): void {
  if (typeof document === "undefined") return;
  release?.();
  const line = lineBeingRead();
  if (!line) return;
  const scroller = scrollerOf(line);
  // At the very top, the text grows downward from its title: nothing to hold.
  if ((scroller ? scroller.scrollTop : window.scrollY) <= 0) return;
  const top = line.getBoundingClientRect().top;
  const until = performance.now() + duration;
  let frame = 0;

  const stop = (): void => {
    cancelAnimationFrame(frame);
    window.removeEventListener("touchstart", stop);
    window.removeEventListener("wheel", stop);
    if (release === stop) release = null;
  };
  const hold = (): void => {
    if (!line.isConnected) return stop();
    const moved = line.getBoundingClientRect().top - top;
    if (Math.abs(moved) >= 0.5) (scroller ?? window).scrollBy(0, moved);
    if (performance.now() < until) frame = requestAnimationFrame(hold);
    else stop();
  };

  release = stop;
  // The page is the reader's as soon as they take it.
  window.addEventListener("touchstart", stop, { passive: true });
  window.addEventListener("wheel", stop, { passive: true });
  frame = requestAnimationFrame(hold);
}
