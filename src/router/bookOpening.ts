/**
 * A book of the shelf opens from its cover, and folds back into it.
 *
 * Touching a volume (LibraryShelf) used to swap the page at once. The page
 * now grows out of the cover that was touched, which grows with it and
 * dissolves; going back to the shelf folds the page into the same volume.
 * The gesture says where the page comes from and where it returns, as the
 * circle of the times does from its round button (docs/design.md, "A book
 * opens from its cover").
 *
 * It rests on the browser's view transitions: the page that is left and the
 * page that comes are two pictures the browser holds for the time of the
 * move, so neither page has to stay mounted nor know about the other.
 * Without them (an older WebView), under reduced motion or in lite mode,
 * the page changes at once, as before: nothing is missing but the journey.
 *
 * The link between the two pages is held here rather than in the route: an
 * origin is a detail of display, it has no place in the address, and a page
 * opened any other way (a link, a search) simply shows.
 */
import { nextTick } from "vue";
import { isNavigationFailure, NavigationFailureType, type Router } from "vue-router";
import { FULL_CLIP, SHEET_EASING } from "../components/chiourim/sheetMotion";
import { prefersLessMotion } from "../composables/useMotion";

/**
 * The name the cover carries for the time of the move. It is written in
 * main.css too (`::view-transition-old(book-open)`), as are the two classes
 * set on <html> below, `book-opening` and `book-closing`.
 */
const NAME = "book-open";
/** A page that opens takes its time; the way back is shorter. */
const OPEN_MS = 440;
const CLOSE_MS = 300;
/** A touch older than this is not the one that started the navigation. */
const TOUCH_TTL_MS = 1500;
/** The router never waits longer than this for the browser's picture. */
const CAPTURE_TIMEOUT_MS = 300;
/** Nor the browser for the page that comes. */
const SETTLE_TIMEOUT_MS = 700;

interface Touched {
  el: HTMLElement;
  id: string;
  at: number;
}

/** The book that was opened, for the way back. */
interface Opened {
  id: string;
  /** The page of the shelf, with its query. */
  shelfPath: string;
  /** The page the book opened. */
  pagePath: string;
}

type Transition = { ready: Promise<unknown>; finished: Promise<unknown> };
type StartViewTransition = (update: () => Promise<void> | void) => Transition;

let touched: Touched | null = null;
let opened: Opened | null = null;
let running = false;
/** Lets the browser take the picture of the page that has come. */
let settle: ((failed: boolean) => void) | null = null;

function starter(): StartViewTransition | null {
  const start = (document as unknown as { startViewTransition?: StartViewTransition })
    .startViewTransition;
  return typeof start === "function" ? start.bind(document) : null;
}

/** The volume that was touched (LibraryShelf): the next page opens from it. */
export function bookTouched(el: HTMLElement | null, id: string): void {
  if (!el) return;
  touched = { el, id, at: performance.now() };
}

/** The volume of the shelf that carries this id, once the shelf is drawn. */
function bookElement(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-book="${CSS.escape(id)}"]`);
}

function inset(rect: DOMRect): string {
  const right = Math.max(0, window.innerWidth - rect.right);
  const bottom = Math.max(0, window.innerHeight - rect.bottom);
  return `inset(${Math.max(0, rect.top)}px ${right}px ${bottom}px ${Math.max(0, rect.left)}px round 6px)`;
}

/** Seen at least in part: a volume scrolled away is not folded into. */
function onScreen(rect: DOMRect): boolean {
  return (
    rect.width > 0 &&
    rect.bottom > 0 &&
    rect.top < window.innerHeight &&
    rect.right > 0 &&
    rect.left < window.innerWidth
  );
}

function animatePseudo(pseudoElement: string, keyframes: Keyframe[], duration: number): void {
  document.documentElement.animate(keyframes, {
    duration,
    // The sheets' curve (`--ease-sheet`): a quick start and a long landing.
    easing: SHEET_EASING,
    fill: "both",
    pseudoElement,
  });
}

/** The page grows out of the cover, which grows with it and dissolves. */
function playOpening(rect: DOMRect): void {
  animatePseudo(
    "::view-transition-new(root)",
    [{ clipPath: inset(rect) }, { clipPath: FULL_CLIP }],
    OPEN_MS,
  );
  const dx = window.innerWidth / 2 - (rect.left + rect.width / 2);
  const dy = window.innerHeight / 2 - (rect.top + rect.height / 2);
  const sx = window.innerWidth / rect.width;
  const sy = window.innerHeight / rect.height;
  animatePseudo(
    `::view-transition-old(${NAME})`,
    [
      { transform: "none", opacity: 1 },
      { opacity: 0.85, offset: 0.3 },
      { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0 },
    ],
    OPEN_MS,
  );
}

/** The page folds into its volume and dissolves there. */
function playClosing(rect: DOMRect): void {
  animatePseudo(
    "::view-transition-old(root)",
    [
      { clipPath: FULL_CLIP, opacity: 1 },
      { opacity: 1, offset: 0.7 },
      { clipPath: inset(rect), opacity: 0 },
    ],
    CLOSE_MS,
  );
}

/**
 * Waits for the shelf to be back where it was left: the router restores its
 * scrolling once the page has found its height again, a little after the
 * navigation. Timers only: the browser holds the frames while it waits for
 * the new picture.
 */
function scrollRestored(): Promise<void> {
  const saved = (history.state as { scroll?: { top?: number } } | null)?.scroll?.top;
  if (typeof saved !== "number" || saved <= 0) {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }
  return new Promise((resolve) => {
    const started = performance.now();
    const check = () => {
      if (Math.abs(window.scrollY - saved) < 2 || performance.now() - started > 400) resolve();
      else setTimeout(check, 16);
    };
    setTimeout(check, 0);
  });
}

export function trackBookOpening(router: Router): void {
  if (typeof document === "undefined") return;

  router.beforeResolve((to, from) => {
    const fromTouch =
      touched && performance.now() - touched.at < TOUCH_TTL_MS && touched.el.isConnected
        ? touched
        : null;
    touched = null;
    const start = starter();
    if (!start || running || prefersLessMotion() || to.path === from.path) {
      // The book is opened all the same: its way back may still be played.
      if (fromTouch) opened = { id: fromTouch.id, shelfPath: from.fullPath, pagePath: to.path };
      return;
    }
    const back =
      !fromTouch && opened && to.fullPath === opened.shelfPath && from.path === opened.pagePath
        ? opened
        : null;
    if (!fromTouch && !back) return;

    const origin = fromTouch ? fromTouch.el.getBoundingClientRect() : null;
    if (origin && !onScreen(origin)) return;

    return new Promise<void>((resolve) => {
      running = true;
      const root = document.documentElement;
      const mode = fromTouch ? "book-opening" : "book-closing";
      root.classList.add(mode);
      if (fromTouch) fromTouch.el.style.setProperty("view-transition-name", NAME);

      let failed = false;
      const captured = setTimeout(resolve, CAPTURE_TIMEOUT_MS);
      /** Leaves nothing behind: the next book opens as if this one never had. */
      const release = () => {
        running = false;
        root.classList.remove(mode);
        fromTouch?.el.style.removeProperty("view-transition-name");
      };
      let transition: Transition;
      try {
        transition = start(() => {
          // The page that is left is in the picture: the router may go on.
          clearTimeout(captured);
          resolve();
          return new Promise<void>((done) => {
            const timer = setTimeout(() => {
              settle = null;
              done();
            }, SETTLE_TIMEOUT_MS);
            settle = (navigationFailed) => {
              clearTimeout(timer);
              failed = navigationFailed;
              done();
            };
          });
        });
      } catch {
        // The browser refused the transition: the page changes at once.
        clearTimeout(captured);
        release();
        resolve();
        return;
      }

      void transition.ready
        .then(() => {
          if (failed) {
            root.classList.remove(mode);
            return;
          }
          if (origin) {
            playOpening(origin);
            return;
          }
          const book = back ? bookElement(back.id) : null;
          const rect = book?.getBoundingClientRect();
          // The volume is not on screen (the shelf came back elsewhere), or
          // the books are only landing on the shelf (its monthly arrival):
          // nothing to fold into, the browser's own cross-fade takes over.
          if (rect && onScreen(rect) && !book?.closest(".shelf-intro")) playClosing(rect);
          else root.classList.remove(mode);
        })
        .catch(() => {});
      void transition.finished.catch(() => {}).then(release);

      if (fromTouch) opened = { id: fromTouch.id, shelfPath: from.fullPath, pagePath: to.path };
      else opened = null;
    });
  });

  router.afterEach((_to, _from, failure) => {
    // A touch whose navigation did not go through (refused by a guard, or
    // the page already shown) opens nothing: the cover must not serve the
    // next page reached. A navigation cancelled by a newer one says nothing
    // of the touch, which may be what started the newer one.
    if (failure && !isNavigationFailure(failure, NavigationFailureType.cancelled)) touched = null;
    const done = settle;
    if (!done) return;
    settle = null;
    if (failure) {
      done(true);
      return;
    }
    void nextTick()
      .then(scrollRestored)
      .then(() => done(false));
  });
}

/** For the tests: forgets the book that was touched and the one opened. */
export function resetBookOpening(): void {
  touched = null;
  opened = null;
  running = false;
  settle = null;
}
