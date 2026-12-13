// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRouter, createWebHistory, type Router } from "vue-router";
import { bookTouched, resetBookOpening, trackBookOpening } from "../router/bookOpening";

/**
 * A book of the shelf opens from its cover and folds back into it
 * (docs/design.md, "A book opens from its cover"). jsdom draws nothing: the
 * browser's view transition is a stub here, which tells when one is asked
 * for and in which direction.
 */

let router: Router;
const started: string[] = [];

function stubViewTransitions(): void {
  (document as unknown as Record<string, unknown>).startViewTransition = (
    update: () => Promise<void> | void,
  ) => {
    started.push(
      [...document.documentElement.classList].filter((c) => c.startsWith("book-")).join("+"),
    );
    const done = Promise.resolve().then(update);
    // `ready` never settles: jsdom has no pseudo-element to animate.
    return { ready: new Promise(() => {}), finished: done };
  };
}

function book(id: string, top = 100): HTMLElement {
  const el = document.createElement("a");
  el.dataset.book = id;
  el.getBoundingClientRect = () =>
    ({ top, left: 20, right: 120, bottom: top + 150, width: 100, height: 150 }) as DOMRect;
  document.body.appendChild(el);
  return el;
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 30));

beforeAll(async () => {
  const page = { render: () => null };
  router = createRouter({
    history: createWebHistory(),
    routes: [
      { path: "/", component: page },
      { path: "/bibliotheque", component: page },
      { path: "/bibliotheque/:corpus", component: page },
      { path: "/sidour", component: page },
      { path: "/ferme", component: page, beforeEnter: () => false },
    ],
  });
  trackBookOpening(router);
  await router.push("/bibliotheque");
});

beforeEach(async () => {
  resetBookOpening();
  started.length = 0;
  document.body.innerHTML = "";
  document.documentElement.className = "";
  stubViewTransitions();
  window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as never;
  await router.push("/bibliotheque");
  await settled();
  started.length = 0;
});

afterEach(() => {
  delete (document as unknown as Record<string, unknown>).startViewTransition;
});

describe("a book of the shelf", () => {
  it("opens from the cover that was touched", async () => {
    const el = book("michna");
    bookTouched(el, "michna");
    await router.push("/bibliotheque/michna");
    expect(started).toEqual(["book-opening"]);
    await settled();
    // Nothing is left on the page once the move is over.
    expect(document.documentElement.classList.contains("book-opening")).toBe(false);
    expect(el.style.getPropertyValue("view-transition-name")).toBe("");
  });

  it("folds back into it when one returns to the shelf from its page", async () => {
    bookTouched(book("michna"), "michna");
    await router.push("/bibliotheque/michna");
    await settled();
    started.length = 0;
    await router.push("/bibliotheque");
    expect(started).toEqual(["book-closing"]);
  });

  it("does not fold when the shelf is reached from another page", async () => {
    bookTouched(book("michna"), "michna");
    await router.push("/bibliotheque/michna");
    await settled();
    await router.push("/sidour");
    await settled();
    started.length = 0;
    await router.push("/bibliotheque");
    expect(started).toEqual([]);
  });

  it("forgets a touch whose page was refused: the next page does not open from the cover", async () => {
    const el = book("michna");
    bookTouched(el, "michna");
    await router.push("/ferme");
    await router.push("/sidour");
    await settled();
    expect(started).toEqual([]);
  });

  it("opens nothing for a page reached without touching a book", async () => {
    await router.push("/bibliotheque/talmud");
    expect(started).toEqual([]);
  });

  it("changes page at once under reduced motion and in lite mode, and still knows its way back", async () => {
    document.documentElement.classList.add("perf-lite");
    bookTouched(book("michna"), "michna");
    await router.push("/bibliotheque/michna");
    expect(started).toEqual([]);
    expect(router.currentRoute.value.path).toBe("/bibliotheque/michna");
    document.documentElement.classList.remove("perf-lite");
    await router.push("/bibliotheque");
    expect(started).toEqual(["book-closing"]);
  });

  it("changes page at once where the browser has no view transition", async () => {
    delete (document as unknown as Record<string, unknown>).startViewTransition;
    bookTouched(book("michna"), "michna");
    await router.push("/bibliotheque/michna");
    expect(router.currentRoute.value.path).toBe("/bibliotheque/michna");
  });

  it("changes page at once when the browser refuses the transition, and leaves nothing behind", async () => {
    (document as unknown as Record<string, unknown>).startViewTransition = () => {
      throw new Error("InvalidStateError");
    };
    const cover = book("michna");
    bookTouched(cover, "michna");
    await router.push("/bibliotheque/michna");
    expect(router.currentRoute.value.path).toBe("/bibliotheque/michna");
    expect(document.documentElement.className).toBe("");
    expect(cover.style.getPropertyValue("view-transition-name")).toBe("");
    // The next book opens: nothing was left "running".
    stubViewTransitions();
    await router.push("/bibliotheque");
    await settled();
    started.length = 0;
    bookTouched(book("talmud"), "talmud");
    await router.push("/bibliotheque/talmud");
    expect(started).toEqual(["book-opening"]);
  });

  it("does not open from a cover that is off the screen", async () => {
    bookTouched(book("michna", -400), "michna");
    await router.push("/bibliotheque/michna");
    expect(started).toEqual([]);
  });
});
