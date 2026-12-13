// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h } from "vue";
import {
  createRouter,
  createWebHistory,
  useRoute,
  type RouteLocationNormalized,
  type Router,
} from "vue-router";

vi.mock("../composables/useNativeApp", () => ({ isNativeApp: true }));

import RouteScope from "../components/RouteScope";
import {
  closePageSheet,
  pageSheetKeptPage,
  pageSheetTouched,
  pageSheetUnder,
  resetPageSheet,
  staysUnderPageSheet,
  trackPageSheet,
} from "../router/pageSheet";

/**
 * Native app: the times opened from a page other than home come as a window
 * over that page. The page is not left: it is what the main view keeps
 * drawing, and where closing goes back to, whatever was visited in the
 * window.
 */

const Page = defineComponent({ render: () => h("div") });

function makeRouter(): Router {
  const router = createRouter({
    history: createWebHistory(),
    routes: [
      { path: "/", name: "home", component: Page },
      { path: "/bibliotheque", name: "library", component: Page },
      { path: "/sidour", name: "sidour", component: Page },
      { path: "/horaires", name: "zmanim", component: Page },
      { path: "/calendrier", name: "calendar", component: Page },
    ],
  });
  trackPageSheet(router);
  return router;
}

/** A back or forward step, awaited until the router has followed it. */
async function step(router: Router, delta: number): Promise<void> {
  const done = new Promise<void>((resolve) => {
    const stop = router.afterEach(() => {
      stop();
      resolve();
    });
  });
  router.go(delta);
  await done;
}

// One router for the whole file, as in the app: each one listens to the
// window's history, and several of them would answer the same step back.
let router: Router;
beforeAll(() => {
  window.history.replaceState(null, "", "/");
  router = makeRouter();
});
beforeEach(async () => {
  await router.push("/sidour");
  await router.push("/");
  resetPageSheet();
});

describe("the times as a window over the page", () => {
  it("stays a page of its own when opened from home", async () => {
    await router.push("/horaires");
    expect(pageSheetUnder.value).toBeNull();
    expect(pageSheetTouched()).toBe(false);
    expect(pageSheetKeptPage()).toBe(false);
  });

  it("is laid over the page it is opened from, which keeps its scroll", async () => {
    await router.push("/bibliotheque");
    await router.push("/horaires");
    expect(pageSheetUnder.value?.fullPath).toBe("/bibliotheque");
    expect(pageSheetTouched()).toBe(true);
    expect(pageSheetKeptPage()).toBe(true);
  });

  it("keeps the same page underneath from the times to the calendar", async () => {
    await router.push("/bibliotheque");
    await router.push("/horaires");
    const under = pageSheetUnder.value;
    await router.push("/calendrier");
    expect(pageSheetUnder.value).toBe(under);
    expect(pageSheetKeptPage()).toBe(true);
  });

  it("closes back onto the page underneath, whatever was visited in it", async () => {
    await router.push("/bibliotheque");
    await router.push("/horaires");
    await router.push("/calendrier");
    const done = new Promise<void>((resolve) => {
      const stop = router.afterEach(() => {
        stop();
        resolve();
      });
    });
    closePageSheet(router);
    await done;
    expect(router.currentRoute.value.fullPath).toBe("/bibliotheque");
    expect(pageSheetUnder.value).toBeNull();
    // The page was there all along: nothing scrolls, nothing is animated.
    expect(pageSheetKeptPage()).toBe(true);
    expect(pageSheetTouched()).toBe(true);
  });

  it("goes with the page when another one is opened from the window", async () => {
    await router.push("/bibliotheque");
    await router.push("/horaires");
    await router.push("/sidour");
    expect(pageSheetUnder.value).toBeNull();
    expect(pageSheetTouched()).toBe(true);
    // A new page: it starts at its top.
    expect(pageSheetKeptPage()).toBe(false);
  });

  it("finds its page again when one steps back into it", async () => {
    await router.push("/bibliotheque");
    await router.push("/horaires");
    await router.push("/sidour");
    await step(router, -1);
    expect(router.currentRoute.value.fullPath).toBe("/horaires");
    expect(pageSheetUnder.value?.fullPath).toBe("/bibliotheque");
    // The main view goes from the sidour back to the library: a page change.
    expect(pageSheetKeptPage()).toBe(false);
    await step(router, -1);
    expect(router.currentRoute.value.fullPath).toBe("/bibliotheque");
    expect(pageSheetUnder.value).toBeNull();
  });

  it("is a plain page again after a step back onto times opened from home", async () => {
    await router.push("/horaires");
    await router.push("/sidour");
    await step(router, -1);
    expect(pageSheetUnder.value).toBeNull();
  });

  it("tells a page whether it stays under the window", async () => {
    const at = (path: string) => router.resolve(path) as RouteLocationNormalized;
    const library = at("/bibliotheque");
    const home = at("/");
    expect(staysUnderPageSheet(at("/horaires"), library)).toBe(true);
    expect(staysUnderPageSheet(at("/calendrier"), library)).toBe(true);
    expect(staysUnderPageSheet(at("/horaires"), home)).toBe(false);
    expect(staysUnderPageSheet(at("/sidour"), library)).toBe(false);
    expect(staysUnderPageSheet(at("/calendrier"), at("/horaires"))).toBe(false);
  });
});

describe("the route a kept page reads", () => {
  it("is the one it is given, not the address bar's", async () => {
    await router.push("/bibliotheque");
    const under = router.currentRoute.value;
    await router.push("/horaires");
    let seen = "";
    const Reader = defineComponent({
      setup() {
        const route = useRoute();
        return () => {
          seen = route.fullPath;
          return h("span", route.fullPath);
        };
      },
    });
    const host = document.createElement("div");
    const app = createApp({ render: () => h(RouteScope, { route: under }, () => h(Reader)) });
    app.use(router);
    app.mount(host);
    expect(router.currentRoute.value.fullPath).toBe("/horaires");
    expect(seen).toBe("/bibliotheque");
    app.unmount();
  });
});
