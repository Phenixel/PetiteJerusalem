import { onBeforeUnmount, watch, type Ref } from "vue";

/**
 * The one lock of the page's scrolling.
 *
 * The page scrolls on `<html>`. A window, a sheet, a tip or the what's new
 * video keeps it still behind them with `overflow: hidden`. Each of them used
 * to write that style on its own, some saving what they found to put it back
 * at the end. Opened one over another and closed in the other order, the
 * last one put back the `hidden` the first had left: no window open, and the
 * whole app no longer scrolled until it was killed. A tip ending while the
 * calendar it had opened was still on screen did exactly that (see
 * docs/design.md, "One lock for the page's scrolling").
 *
 * So every holder goes through this counter: the page is held while at least
 * one lock is taken, and free as soon as the last one is released, whatever
 * the order. Nothing is saved and put back.
 */

let holders = 0;

function apply(): void {
  if (typeof document === "undefined") return;
  document.documentElement.style.overflow = holders > 0 ? "hidden" : "";
}

/**
 * Holds the page still; returns the release. Releasing twice releases once:
 * a holder that closes then unmounts does not free someone else's lock.
 */
export function lockPageScroll(): () => void {
  holders++;
  apply();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders = Math.max(0, holders - 1);
    apply();
  };
}

/** Holds the page still for as long as a window is open, and while it is there. */
export function usePageScrollLock(open: Ref<boolean>): void {
  let release: (() => void) | null = null;
  const letGo = () => {
    release?.();
    release = null;
  };
  watch(open, (isOpen) => (isOpen ? (release ??= lockPageScroll()) : letGo()), { immediate: true });
  onBeforeUnmount(letGo);
}

/** How many locks are taken: for tests. */
export function pageScrollLocks(): number {
  return holders;
}

/** For tests: drops every lock and frees the page. */
export function resetPageScrollLock(): void {
  holders = 0;
  apply();
}
