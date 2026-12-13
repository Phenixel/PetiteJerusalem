import { shallowRef } from "vue";
import type { RouteLocationNormalized, RouteLocationNormalizedLoaded, Router } from "vue-router";
import { isNativeApp } from "../composables/useNativeApp";
import { isSectionPath } from "../content/seoLocales";

/**
 * Native app: the times (and their calendar) opened from a page other than
 * home come as a window laid over that page, not as a page of their own
 * (docs/design.md, "The times come as a window over the page").
 *
 * The address still changes (the back gesture closes the window, the tabs of
 * the window are routes), but the page underneath is not left: App.vue keeps
 * showing it, alive, through `pageSheetUnder`, and draws the route itself in
 * the window (PageSheet.vue). Nothing is reloaded when the window closes.
 *
 * What is under a window is remembered by history position, so that going
 * back or forward into it finds the same page underneath. Kept in memory
 * only: after a cold start on the times' address, they are a plain page.
 */

/** Pages that open as an overlay: the times and the calendar, in every language. */
export const isOverlayPath = (path: string): boolean =>
  isSectionPath(path, "horaires") || isSectionPath(path, "calendrier");

/** The page a window is laid over; null when there is no window. */
export const pageSheetUnder = shallowRef<RouteLocationNormalizedLoaded | null>(null);

/** History position of the page underneath: where closing goes back to. */
let base = 0;
/** What the last navigation did, for the scroll rules and the transitions. */
let last = { touched: false, keptPage: false };
const remembered = new Map<number, { path: string; base: number }>();
let popping = false;

const position = (router: Router): number => Number(router.options.history.state.position ?? 0);

/** True when going to `to` from `from` lays a window over `from`. */
export function staysUnderPageSheet(
  to: RouteLocationNormalized,
  from: RouteLocationNormalized,
): boolean {
  return (
    isNativeApp &&
    isOverlayPath(to.path) &&
    !isOverlayPath(from.path) &&
    from.matched.length > 0 &&
    from.name !== "home"
  );
}

/** The last navigation opened, moved or closed a window: no page transition. */
export function pageSheetTouched(): boolean {
  return last.touched;
}

/** The last navigation left the page of the main view in place: its scroll too. */
export function pageSheetKeptPage(): boolean {
  return last.keptPage;
}

/** Closes the window: back to the page underneath, whatever was visited in it. */
export function closePageSheet(router: Router): void {
  const steps = base - position(router);
  if (steps < 0) router.go(steps);
  else void router.replace(pageSheetUnder.value?.fullPath ?? "/");
}

export function trackPageSheet(router: Router): void {
  if (!isNativeApp || typeof window === "undefined") return;
  // A back or forward step is told apart from a link by what starts it; the
  // router's hooks do not say. Through the router's own history, and
  // registered before the router listens to it: a listener of `popstate`
  // added here ran after the whole navigation, guards included, and the
  // flag was read before it was set.
  router.options.history.listen(() => {
    popping = true;
  });
  // A navigation that throws (a page whose code could not be loaded) never
  // reaches `afterEach`: the flag must not be left for the next link.
  router.onError(() => {
    popping = false;
  });
  router.afterEach((to, from, failure) => {
    const wasPop = popping;
    popping = false;
    if (failure) return;
    const before = pageSheetUnder.value;
    const shown = before ?? from;
    let under: RouteLocationNormalizedLoaded | null = null;
    if (isOverlayPath(to.path)) {
      const here = position(router);
      if (wasPop) {
        const saved = remembered.get(here);
        if (saved) {
          under =
            shown.fullPath === saved.path
              ? shown
              : (router.resolve(saved.path) as RouteLocationNormalizedLoaded);
          base = saved.base;
        }
      } else if (before) {
        under = before;
      } else if (staysUnderPageSheet(to, from)) {
        under = from;
        base = here - 1;
      }
      if (under) remembered.set(here, { path: under.fullPath, base });
      else remembered.delete(here);
    }
    last = {
      touched: before !== null || under !== null,
      keptPage: under
        ? under.fullPath === shown.fullPath
        : before !== null && before.fullPath === to.fullPath,
    };
    pageSheetUnder.value = under;
  });
}

/** For tests: forgets every window. */
export function resetPageSheet(): void {
  pageSheetUnder.value = null;
  remembered.clear();
  base = 0;
  popping = false;
  last = { touched: false, keptPage: false };
}
