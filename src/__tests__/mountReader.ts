import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { vi } from "vitest";
import { createApp, defineComponent, h, nextTick } from "vue";
import {
  createMemoryHistory,
  createRouter,
  RouterView,
  type RouteLocationRaw,
  type Router,
  type RouteRecordRaw,
} from "vue-router";
import fr from "../locales/fr";
import { i18n } from "../i18n";
import type { Session, TextStudyReservation } from "../models/models";
import type { User } from "../services/authService";
import { EnumTypeTextStudy } from "../models/typeTextStudy";
import TextReadingPage from "../views/TextReading/TextReadingPage.vue";

/**
 * The whole reader (TextReadingPage.vue) on a router with its real addresses,
 * reading the real text files of public/texts: what the tests hold is what a
 * reader sees and what leaves for the services, not how the page is cut.
 *
 * jsdom lays nothing out: every element measures zero. The verses are given a
 * height by `layVerses`, for what depends on where one is in the text.
 */

vi.mock("../services/firestoreService");
vi.mock("../firebase/firestore", () => ({ db: {} }));
vi.mock("../firebase/core", () => ({ app: {} }));
vi.mock("../components/chiourim/TexteChiourim.vue", () => ({
  __esModule: true,
  default: { render: () => null },
}));

export const capture = vi.fn();
vi.mock("../services/analyticsService", () => ({
  analyticsService: { capture: (...args: unknown[]) => capture(...args) },
}));

const currentUser: { value: User | null } = { value: null };
vi.mock("../services/authService", () => ({
  authService: {
    getCurrentUser: async () => currentUser.value,
    onAuthChanged: () => () => {},
    isAuthResolved: () => true,
  },
}));

export function signIn(user: User | null): void {
  currentUser.value = user;
}

class NoObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

/** Paths of text files the network does not give (offline, or missing). */
const failing = new Map<string, "offline" | 404>();
export function failFile(path: string, how: "offline" | 404): void {
  failing.set(path, how);
}
export function restoreFiles(): void {
  failing.clear();
}

let held: Promise<void> | null = null;
/** Keeps every file waiting until the function returned is called. */
export function holdFiles(): () => void {
  let release = () => {};
  held = new Promise((resolve) => {
    release = () => {
      held = null;
      resolve();
    };
  });
  return release;
}

/** Every file asked for, in order, without its version. */
export const requested: string[] = [];

async function readPublic(input: RequestInfo | URL): Promise<Response> {
  const path = String(input).split("?")[0];
  requested.push(path);
  if (held) await held;
  for (const [prefix, how] of failing) {
    if (!path.startsWith(prefix)) continue;
    if (how === "offline") throw new TypeError("Failed to fetch");
    return new Response("", { status: how });
  }
  try {
    const body = readFileSync(resolve(process.cwd(), "public", `.${path}`), "utf8");
    return new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
  } catch {
    return new Response("", { status: 404 });
  }
}

export function setOnline(value: boolean): void {
  Object.defineProperty(window.navigator, "onLine", { value, configurable: true });
  window.dispatchEvent(new Event(value ? "online" : "offline"));
}

/** What the browser has and jsdom does not. To call in `beforeEach`. */
export function installBrowser(): void {
  vi.stubGlobal("fetch", readPublic);
  vi.stubGlobal("ResizeObserver", NoObserver);
  vi.stubGlobal("IntersectionObserver", NoObserver);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));
  window.scrollTo = vi.fn();
  window.scrollBy = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  requested.length = 0;
  capture.mockClear();
  signIn(null);
  setOnline(true);
  restoreFiles();
  localStorage.clear();
}

const blank = defineComponent({ render: () => h("div", { class: "elsewhere" }) });

export interface MountedReader {
  host: HTMLElement;
  router: Router;
  /** The visible text, blanks collapsed. */
  text: () => string;
  /** The button that reads exactly this, or that is labelled so. */
  button: (label: string) => HTMLButtonElement;
  buttons: (label: string) => HTMLButtonElement[];
  click: (el: Element) => Promise<void>;
  go: (to: RouteLocationRaw) => Promise<void>;
  /** Until the text file is read and drawn. */
  settle: () => Promise<void>;
  unmount: () => void;
}

/** Blanks, the non-breaking ones of French included, written as one space. */
export const squeeze = (text: string | null | undefined) =>
  (text ?? "").replace(/\s+/g, " ").trim();

let mounted: MountedReader | null = null;

export function unmountReader(): void {
  mounted?.unmount();
  mounted = null;
}

/**
 * `keepLeaving`: the page left stays mounted once the address has moved on,
 * as in the app while a transition plays (App.vue): its view goes on being
 * drawn beside the one of the new address. `settled: false`: answers at once,
 * before the text has arrived.
 */
export async function mountReader(
  path: string,
  { keepLeaving = false, settled = true }: { keepLeaving?: boolean; settled?: boolean } = {},
): Promise<MountedReader> {
  // The same i18n as the app: some services translate outside of a component.
  i18n.global.setLocaleMessage("fr", fr as never);
  (i18n.global.locale as unknown as { value: string }).value = "fr";

  const routes: RouteRecordRaw[] = [
    {
      path: "/bibliotheque/:corpus/:slug",
      name: "etude-reading",
      component: TextReadingPage,
    },
    {
      path: "/bibliotheque/:corpus/:slug/:section",
      name: "etude-reading-section",
      component: TextReadingPage,
    },
    { path: "/lire/:textId", name: "text-reading", component: TextReadingPage },
    { path: "/lire/:textId/:section", name: "text-reading-section", component: TextReadingPage },
    { path: "/share-reading/session/:slug", name: "detail-session", component: blank },
    { path: "/:rest(.*)*", name: "elsewhere", component: blank },
  ];
  const router = createRouter({ history: createMemoryHistory(), routes });
  const errors: unknown[] = [];

  await router.push(path);
  const opened = router.currentRoute.value;
  const Shell = defineComponent({
    setup: () => () =>
      keepLeaving
        ? h("div", [
            h(RouterView, { key: "leaving", route: opened }),
            router.currentRoute.value === opened ? null : h(RouterView, { key: "next" }),
          ])
        : h(RouterView),
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const app = createApp(Shell);
  app.config.errorHandler = (error) => {
    errors.push(error);
  };
  app.use(i18n);
  app.use(router);
  app.mount(host);

  const throwErrors = () => {
    if (errors.length) throw errors.splice(0)[0];
  };
  const settle = async () => {
    // The files are read from the disk: a few turns of the loop are enough,
    // and the page says itself when it is no longer waiting.
    for (let quiet = 0, turn = 0; quiet < 6 && turn < 400; turn++) {
      const before = host.innerHTML.length;
      await new Promise((done) => setImmediate(done));
      await nextTick();
      const waiting = host.querySelector(".skeleton") !== null;
      quiet = !waiting && host.innerHTML.length === before ? quiet + 1 : 0;
    }
    throwErrors();
  };
  const buttons = (label: string) =>
    [...host.querySelectorAll("button")].filter(
      (b) =>
        squeeze(b.textContent) === label ||
        b.getAttribute("aria-label") === label ||
        b.getAttribute("title") === label,
    );
  const reader: MountedReader = {
    host,
    router,
    text: () => squeeze(host.textContent),
    buttons,
    button: (label) => {
      const [found] = buttons(label);
      if (!found) throw new Error(`No button "${label}" in: ${squeeze(host.textContent)}`);
      return found;
    },
    click: async (el) => {
      el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await settle();
    },
    go: async (to) => {
      await router.push(to);
      await settle();
    },
    settle,
    unmount: () => {
      app.unmount();
      host.remove();
    },
  };
  mounted = reader;
  if (settled) await settle();
  return reader;
}

/**
 * Gives each verse a height of its own, one under the other, seen from
 * `scrollY`: what the page asks to know which verse one is reading.
 */
export function layVerses(host: HTMLElement, height: number, scrollY: number): void {
  host.querySelectorAll<HTMLElement>("[data-line]").forEach((el, index) => {
    el.getBoundingClientRect = () => new DOMRect(0, index * height - scrollY, 300, height);
  });
  Object.defineProperty(window, "scrollY", { value: scrollY, configurable: true });
}

/** A reading chain of `type`, ready to be read by `/lire`. */
export function makeSession(over: Partial<Session> = {}): Session {
  return {
    id: "chain-1",
    slug: "ma-chaine",
    name: "Pour la guérison",
    type: EnumTypeTextStudy.Tehilim,
    description: "",
    dateLimit: new Date("2027-06-01T12:00:00Z"),
    createdAt: new Date("2026-12-01T12:00:00Z"),
    personId: "creator",
    creatorName: "Créateur",
    reservations: [],
    ...over,
  } as Session;
}

export function makeReservation(over: Partial<TextStudyReservation>): TextStudyReservation {
  return {
    id: "r1",
    textStudyId: "103",
    section: 1,
    isCompleted: false,
    createdAt: new Date("2026-12-10T12:00:00Z"),
    ...over,
  } as TextStudyReservation;
}
