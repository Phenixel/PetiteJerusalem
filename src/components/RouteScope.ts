import { defineComponent, provide, shallowReactive, type PropType } from "vue";
import { START_LOCATION, routeLocationKey, type RouteLocationNormalizedLoaded } from "vue-router";

/**
 * Gives what it wraps another route than the address bar's: `useRoute()`
 * answers `route` in there.
 *
 * It is for the page kept under the window of the times (router/pageSheet.ts):
 * the address is the times', but that page is still the one it was, and must
 * keep reading its own parameters. Without this, a reader would see its text
 * id vanish and try to load nothing.
 */
export default defineComponent({
  name: "RouteScope",
  props: {
    route: { type: Object as PropType<RouteLocationNormalizedLoaded>, required: true },
  },
  setup(props, { slots }) {
    // The same shape as the router's own: one getter per field, read live.
    const scoped = {} as Record<string, unknown>;
    for (const key of Object.keys(START_LOCATION)) {
      Object.defineProperty(scoped, key, {
        get: () => props.route[key as keyof RouteLocationNormalizedLoaded],
        enumerable: true,
      });
    }
    provide(routeLocationKey, shallowReactive(scoped) as unknown as RouteLocationNormalizedLoaded);
    return () => slots.default?.();
  },
});
