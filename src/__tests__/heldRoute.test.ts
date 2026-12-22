import { afterEach, describe, expect, it } from "vitest";
import { createApp, defineComponent, h, nextTick, type App } from "vue";
import { createMemoryHistory, createRouter, useRoute } from "vue-router";
import { useHeldRoute } from "../composables/useHeldRoute";

/**
 * A page reads its own address to the end: still on the screen once the
 * address has moved on, it and what it is made of go on with the last one
 * that was theirs.
 */

let app: App | null = null;
afterEach(() => app?.unmount());

async function open(path: string) {
  const blank = { render: () => null };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/book/:id", name: "book", component: blank },
      { path: "/shelf", name: "shelf", component: blank },
    ],
  });
  await router.push(path);
  const Card = defineComponent({
    setup() {
      const route = useRoute();
      return () => h("i", `${String(route.params.id)} ${String(route.query.avance)}`);
    },
  });
  const Page = defineComponent({
    setup() {
      const { route } = useHeldRoute(["book"]);
      return () => h("div", [h("b", `${String(route.params.id)} ${route.path}`), h(Card)]);
    },
  });
  const host = document.createElement("div");
  app = createApp({ render: () => h(Page) });
  app.use(router);
  app.mount(host);
  const go = async (to: string) => {
    await router.push(to);
    await nextTick();
  };
  return {
    go,
    page: () => host.querySelector("b")!.textContent,
    card: () => host.querySelector("i")!.textContent,
  };
}

describe("useHeldRoute", () => {
  it("follows the page's own addresses", async () => {
    const { go, page, card } = await open("/book/4?avance=1");
    expect(page()).toBe("4 /book/4");
    await go("/book/5?avance=2");
    expect(page()).toBe("5 /book/5");
    expect(card()).toBe("5 2");
  });

  it("keeps the last of them when the address is another page's", async () => {
    const { go, page, card } = await open("/book/4?avance=1");
    await go("/book/5?avance=1");
    await go("/shelf?avance=0");
    expect(page()).toBe("5 /book/5");
    // The card of Mon parcours marks the portion the page was opened for.
    expect(card()).toBe("5 1");
  });

  it("picks the address up again when it comes back", async () => {
    const { go, page } = await open("/book/4");
    await go("/shelf");
    await go("/book/6");
    expect(page()).toBe("6 /book/6");
  });
});
