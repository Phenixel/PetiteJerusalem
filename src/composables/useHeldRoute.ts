import { computed, provide, shallowReactive } from "vue";
import {
  START_LOCATION,
  routeLocationKey,
  useRoute,
  type RouteLocationNormalizedLoaded,
} from "vue-router";

/** The fields of a route, read off the router's own empty one. */
const FIELDS = Object.keys(START_LOCATION) as (keyof RouteLocationNormalizedLoaded)[];

function snapshot(route: RouteLocationNormalizedLoaded): RouteLocationNormalizedLoaded {
  return Object.fromEntries(
    FIELDS.map((field) => [field, route[field]]),
  ) as unknown as RouteLocationNormalizedLoaded;
}

/**
 * `useRoute()` for a page that must keep its own address to the end.
 *
 * The route changes before the page it leaves is gone: that page stays
 * mounted while the next one loads, and as long as a transition plays (a book
 * folding back into its volume holds the frames for up to 700 ms). In that
 * time its own parameters have vanished: the reader took its text for a text
 * that does not exist, showed « not found » and, touched, asked the router
 * for a chapter of no text (« Missing required param "textId" », PostHog,
 * December 21, 2026: « Retour », then a chapter 440 ms later).
 *
 * Here the route is followed as long as it is one of the page's own (`own`),
 * and the last of them is kept once it is not. What is done on a page being
 * left is then done on what it still shows. What the page is made of
 * (`useRoute()` in its components) is given the same one: the card of Mon
 * parcours at the end of a text marks the portion the page was opened for.
 */
export function useHeldRoute(own: readonly string[]): RouteLocationNormalizedLoaded {
  const live = useRoute();
  let last = snapshot(live);
  const held = computed(() => {
    if (own.includes(String(live.name))) last = snapshot(live);
    return last;
  });
  const route = {} as Record<string, unknown>;
  for (const field of FIELDS) {
    Object.defineProperty(route, field, { get: () => held.value[field], enumerable: true });
  }
  const kept = shallowReactive(route) as unknown as RouteLocationNormalizedLoaded;
  provide(routeLocationKey, kept);
  return kept;
}
