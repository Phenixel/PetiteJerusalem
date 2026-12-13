// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, ref, type App } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import fr from "../locales/fr";
import TaskDeck from "../components/parcours/home/TaskDeck.vue";
import type { DeckCard } from "../composables/useTodayDeck";

/**
 * How the home stack moves (docs/design.md, "The stack moves like cards"):
 * cards placed by `transform` alone, on a spring; the wallet opening card
 * after card and closing from the bottom; « plus tard » tossing the top card
 * and tucking it back under the pile; a card marked in the wallet answering
 * with a squeeze. jsdom draws nothing: these tests hold what the component
 * sets (places, delays, classes, the order of what it emits).
 */

vi.mock("../services/haptics", () => ({ haptic: vi.fn() }));

const card = (key: string, more: Partial<DeckCard> = {}): DeckCard => ({
  key,
  view: null,
  catchUp: null,
  occasion: null,
  moment: "morning",
  kicker: "Ce matin",
  doneKicker: "Fait ce matin",
  title: key,
  meta: "",
  route: null,
  art: null,
  done: false,
  skipped: false,
  extra: false,
  programId: null,
  ...more,
});

let app: App | null = null;
const emitted: string[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  emitted.length = 0;
  document.documentElement.className = "";
  window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as never;
});
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

function mountDeck(keys = ["a", "b", "c", "d", "e"], startOpen = false) {
  const open = ref(startOpen);
  const day = ref(keys.map((key) => card(key)));
  const pending = ref([...day.value]);
  const host = document.createElement("div");
  document.body.appendChild(host);
  app = createApp({
    render: () =>
      h(TaskDeck, {
        day: day.value,
        pending: pending.value,
        count: { done: 0, total: day.value.length },
        open: open.value,
        isLater: () => false,
        rest: { kicker: "", title: "", meta: "" },
        onDone: (c: DeckCard) => {
          emitted.push(`done:${c.key}`);
          day.value = day.value.map((one) => (one.key === c.key ? { ...one, done: true } : one));
          pending.value = pending.value.filter((one) => one.key !== c.key);
        },
        onLater: (c: DeckCard) => {
          emitted.push(`later:${c.key}`);
          pending.value = [...pending.value.filter((one) => one.key !== c.key), c];
        },
        onUnfold: () => (open.value = true),
        onFold: () => (open.value = false),
      }),
  });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.use(createRouter({ history: createMemoryHistory(), routes: [{ path: "/", component: {} }] }));
  app.mount(host);
  const cards = () => [...host.querySelectorAll<HTMLElement>(".deck a.dk")];
  const byKey = (key: string) =>
    cards().find((el) => el.querySelector(".dk-title")!.textContent === key)!;
  return { host, open, cards, byKey, deck: () => host.querySelector<HTMLElement>(".deck")! };
}

/** A finger (here a mouse) put on a card, moved sideways, lifted. */
async function swipe(el: HTMLElement, dx: number): Promise<void> {
  const at = (type: string, x: number) =>
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 100 }));
  at("pointerdown", 100);
  at("pointermove", 100 + dx / 2);
  at("pointermove", 100 + dx);
  await nextTick();
  at("pointerup", 100 + dx);
  await nextTick();
}

describe("the wallet, opening and closing", () => {
  it("places its cards by transform alone, one step apart", async () => {
    const { cards } = mountDeck(["a", "b", "c"], true);
    await nextTick();
    expect(cards().map((el) => el.style.transform)).toEqual([
      "translate(0px, 0px)",
      "translate(0px, 80px)",
      "translate(0px, 160px)",
    ]);
    expect(cards().every((el) => el.style.top === "")).toBe(true);
  });

  it("opens card after card from the top, the foot following the last one", async () => {
    const { open, cards, deck } = mountDeck();
    open.value = true;
    await nextTick();
    expect(deck().classList.contains("deck-unfolding")).toBe(true);
    expect(cards().map((el) => el.style.transitionDelay)).toEqual([
      "",
      "32ms",
      "64ms",
      "96ms",
      "128ms",
    ]);
    expect(deck().style.transitionDelay).toBe("128ms");

    vi.advanceTimersByTime(800);
    await nextTick();
    expect(deck().classList.contains("deck-unfolding")).toBe(false);
    expect(cards().every((el) => el.style.transitionDelay === "")).toBe(true);
  });

  it("closes from the bottom, in shorter steps", async () => {
    const { open, cards, deck } = mountDeck(["a", "b", "c", "d"], true);
    open.value = false;
    await nextTick();
    expect(deck().classList.contains("deck-folding")).toBe(true);
    expect(cards().map((el) => el.style.transitionDelay)).toEqual(["48ms", "32ms", "16ms", ""]);
    expect(deck().style.transitionDelay).toBe("");
  });

  it("keeps a long day's cascade short: past the sixth, the cards leave together", async () => {
    const { open, cards } = mountDeck(["a", "b", "c", "d", "e", "f", "g", "h", "i"]);
    open.value = true;
    await nextTick();
    const delays = cards().map((el) => el.style.transitionDelay);
    expect(delays.slice(6)).toEqual(["192ms", "192ms", "192ms"]);
  });

  it.each([
    ["on a small machine", () => document.documentElement.classList.add("perf-lite")],
    [
      "with reduced motion",
      () => (window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as never),
    ],
  ])("opens at once, without a cascade, %s", async (_name, setUp) => {
    setUp();
    const { open, cards, deck } = mountDeck();
    open.value = true;
    await nextTick();
    expect(deck().className).not.toMatch(/deck-(un)?folding/);
    expect(cards().every((el) => el.style.transitionDelay === "")).toBe(true);
  });
});

describe("the top card of the pile", () => {
  it("set for later, is tossed to the left in sight, then goes back under the pile", async () => {
    const { byKey } = mountDeck();
    await swipe(byKey("a"), -150);
    const tossed = byKey("a");
    expect(tossed.classList.contains("dk-toss")).toBe(true);
    expect(tossed.style.transform).toContain("translateX(-78%)");
    expect(tossed.style.opacity).toBe("");
    // The pile moves up while it is away.
    expect(byKey("b").classList.contains("dk-top")).toBe(true);
    expect(emitted).toEqual([]);

    vi.advanceTimersByTime(240);
    await nextTick();
    expect(emitted).toEqual(["later:a"]);
    // Last of five: the pile shows no card there, but it stays in sight
    // until it is back under.
    const back = byKey("a");
    expect(back.classList.contains("dk-ghost")).toBe(true);
    expect(back.style.opacity).toBe("");
    expect(back.style.zIndex).toBe("0");

    vi.advanceTimersByTime(380);
    await nextTick();
    expect(byKey("a").style.opacity).toBe("0");
  });

  it("done, takes the stamp first, then flies off to the right", async () => {
    const { byKey, host } = mountDeck();
    await swipe(byKey("a"), 150);
    expect(host.querySelector(".dk-stamp")).not.toBeNull();
    expect(byKey("a").classList.contains("dk-fly")).toBe(false);
    vi.advanceTimersByTime(260);
    await nextTick();
    expect(byKey("a").classList.contains("dk-fly")).toBe(true);
    expect(byKey("b").classList.contains("dk-arrived")).toBe(true);
    vi.advanceTimersByTime(300);
    await nextTick();
    expect(emitted).toEqual(["done:a"]);
  });

  it("let go before the threshold, marks nothing and goes back to its place", async () => {
    const { byKey } = mountDeck();
    await swipe(byKey("a"), 60);
    expect(byKey("a").style.transform).toBe("");
    expect(byKey("a").style.transition).toBe("");
    vi.advanceTimersByTime(1000);
    expect(emitted).toEqual([]);
  });
});

describe("a card marked in the wallet", () => {
  it("stays in its place and answers with a squeeze, once", async () => {
    const { byKey } = mountDeck(["a", "b", "c"], true);
    await nextTick();
    await swipe(byKey("b"), 120);
    expect(emitted).toEqual(["done:b"]);
    const marked = byKey("b");
    expect(marked.classList.contains("dk-pop")).toBe(true);
    expect(marked.classList.contains("dk-done")).toBe(true);
    expect(marked.style.transform).toBe("translate(0px, 80px)");
    vi.advanceTimersByTime(420);
    await nextTick();
    expect(byKey("b").classList.contains("dk-pop")).toBe(false);
  });
});

describe("the cards' spring", () => {
  const deckCss = readFileSync("src/components/parcours/home/TaskDeck.vue", "utf8");
  const mainCss = readFileSync("src/assets/main.css", "utf8");
  const rule = (selector: string): string => {
    const from = deckCss.indexOf(`\n${selector} {`);
    return deckCss.slice(from, deckCss.indexOf("\n}", from));
  };

  it("moves a card by transform, on the spring token", () => {
    expect(rule(".dk")).toContain("transform var(--motion-spring) var(--ease-spring)");
    expect(rule(".dk")).not.toMatch(/\btop\b.*ease/);
    expect(rule(".deck-unfolding")).toContain("height var(--motion-spring) var(--ease-spring)");
  });

  it("closes the wallet without the bounce, and faster", () => {
    expect(rule(".deck-folding .dk")).toContain("transform var(--motion-exit-slow)");
    expect(rule(".deck-folding .dk")).not.toContain("--ease-spring");
  });

  it("is plain on a small machine and absent with reduced motion", () => {
    expect(rule(":root.perf-lite .dk")).not.toContain("--ease-spring");
    const reduced = deckCss.slice(deckCss.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(/\.dk-toss,/);
    expect(reduced).toMatch(/\.dk-pop,/);
  });

  it("has a curve for browsers without linear(), and the real spring for the others", () => {
    expect(mainCss).toMatch(/--ease-spring: cubic-bezier\(/);
    expect(mainCss).toMatch(/@supports \(transition-timing-function: linear\(0, 1\)\)/);
    expect(mainCss).toMatch(/--ease-spring: linear\(/);
    expect(mainCss).toMatch(/--motion-spring: 560ms/);
  });
});
