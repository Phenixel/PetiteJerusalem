import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, type Component } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import fr from "../locales/fr";
import { useConfirmHost } from "../composables/useConfirm";

/**
 * The sharing pages, mounted: the names they show stay out of the statistics
 * (the session replay masks `data-ph-mask`, and a tap under `ph-sensitive`
 * leaves without its text, though never without its `aria-label`), the
 * reader's own sessions say when they could not be read, and a cancellation
 * asks a question whose answers cannot be mixed up.
 */

const store = vi.hoisted(() => ({
  sessions: [] as { id: string; data: Record<string, unknown> }[],
  names: [] as { id: string; data: Record<string, unknown> }[],
  contacts: [] as { id: string; data: Record<string, unknown> }[],
  ownFails: false,
  ownReads: 0,
}));

vi.mock("../firebase/firestore", () => ({ db: {} }));
vi.mock("firebase/firestore", async (original) => {
  type Entry = { id: string; data: Record<string, unknown> };
  type Step = { field?: string; op?: string; value?: unknown; after?: boolean };
  type Request = { path: string[]; steps?: Step[] };
  const snapshot = ({ id, data }: Entry) => ({ id, exists: () => true, data: () => data });
  return {
    ...(await original<object>()),
    collection: (_db: unknown, ...path: string[]): Request => ({ path }),
    doc: (_db: unknown, ...path: string[]): Request => ({ path }),
    where: (field: string, op: string, value: unknown): Step => ({ field, op, value }),
    orderBy: (): Step => ({}),
    limit: (): Step => ({}),
    startAfter: (): Step => ({ after: true }),
    query: (source: Request, ...steps: Step[]): Request => ({ ...source, steps }),
    getDoc: async ({ path }: Request) => {
      const found = store.sessions.find((entry) => entry.id === path[1]);
      return found ? snapshot(found) : { exists: () => false };
    },
    getDocs: async ({ path, steps = [] }: Request) => {
      if (steps[0]?.field === "personId") {
        store.ownReads++;
        if (store.ownFails) throw new Error("unavailable");
      }
      const from = { names: store.names, guestContacts: store.contacts }[path[2]] ?? store.sessions;
      const equal = steps.filter((s) => s.op === "==");
      const docs = steps.some((s) => s.after)
        ? []
        : from.filter((e) => equal.every((s) => e.data[s.field!] === s.value));
      return { empty: docs.length === 0, size: docs.length, docs: docs.map(snapshot) };
    },
  };
});
vi.mock("../services/analyticsService", () => ({ analyticsService: { capture: vi.fn() } }));
const viewer = vi.hoisted(() => ({ user: null as { id: string; name: string } | null }));
vi.mock("../services/authService", () => ({
  authService: {
    getCurrentUser: async () => viewer.user,
    getImmediateUser: () => viewer.user,
    onAuthChanged: (callback: (user: unknown) => void) => {
      callback(viewer.user);
      return () => {};
    },
  },
}));

const DAY = 86_400_000;
const stamp = (ms: number) => ({ toDate: () => new Date(ms) });
const PEOPLE = /David|Rivka|Shimon|Yossef|rivka@/;

const booking = (id: string, text: string, over: Record<string, unknown> = {}) => ({
  id,
  textStudyId: text,
  section: 1,
  chosenByName: "Rivka",
  chosenByGuestId: "g1",
  isCompleted: false,
  createdAt: new Date().toISOString(),
  ...over,
});
const session = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  data: {
    name: "Pour la guérison de David",
    description: "Pour David, merci",
    type: "Tehilim",
    dateLimit: stamp(Date.now() + 7 * DAY),
    createdAt: stamp(Date.now() - DAY),
    personId: "u1",
    creatorName: "Yossef",
    slug: id,
    selectedBooks: ["ספר 1 (Sefer 1)"],
    guestEmailRequired: false,
    reservations: [
      booking("r1", "103"),
      booking("r2", "104", { isCompleted: true }),
      booking("r3", "105", {
        chosenByName: "Shimon",
        chosenByGuestId: undefined,
        chosenById: "u1",
      }),
    ],
    ...over,
  },
});

let unmount = () => {};
async function mount(load: () => Promise<{ default: unknown }>, path: string, pattern: string) {
  const { default: page } = (await load()) as { default: Component };
  const empty = { render: () => null };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: pattern, component: page },
      { path: "/lecture/:slug", name: "session-reading", component: empty },
      { path: "/texte/:textId/:section?", name: "text-reading", component: empty },
      { path: "/:rest(.*)*", component: empty },
    ],
  });
  await router.push(path);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const app = createApp(defineComponent({ render: () => h(page) }))
    .use(createI18n({ legacy: false, locale: "fr", messages: { fr } }))
    .use(router);
  app.directive("reveal", {});
  app.mount(host);
  unmount = () => {
    app.unmount();
    host.remove();
  };
  return host;
}
const settled = async () => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextTick();
  }
};

const home = () =>
  mount(() => import("../views/ShareReading/ShareHomePage.vue"), "/share", "/share");
const detail = (id: string) =>
  mount(() => import("../views/ShareReading/DetailSession.vue"), `/s/${id}`, "/s/:slug");
const reading = (id: string) =>
  mount(() => import("../views/ShareReading/SessionReadingPage.vue"), `/s/${id}`, "/s/:slug");
const management = (id: string) =>
  mount(() => import("../views/SessionManagementPage.vue"), `/m/${id}`, "/m/:id");

beforeEach(async () => {
  localStorage.clear();
  viewer.user = { id: "u1", name: "Shimon" };
  Object.assign(store, { sessions: [], names: [], contacts: [], ownFails: false, ownReads: 0 });
  const { firestoreService } = await import("../services/firestoreService");
  firestoreService.invalidateSessionsCache();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  unmount();
  vi.restoreAllMocks();
});

/** What the statistics could carry away: a text, or an attribute, with a name. */
function exposed(): string[] {
  const elements = [...document.body.querySelectorAll("*")];
  const isText = (el: Element) =>
    [...el.childNodes].some((n) => n.nodeType === 3 && PEOPLE.test(n.textContent ?? ""));
  const texts = elements
    .filter(isText)
    // A tap also sends the text of the button or link around what it touches.
    .filter((el) => {
      const around = el.closest("button, a");
      return (
        !el.closest("[data-ph-mask]") ||
        !el.closest(".ph-sensitive") ||
        (around !== null && !around.closest(".ph-sensitive"))
      );
    })
    .map((el) => `${el.tagName} ${el.textContent?.trim()}`);
  const attributes = elements.flatMap((el) =>
    [...el.attributes]
      .filter(({ name, value }) => name !== "value" && PEOPLE.test(value))
      .map(({ name, value }) => `${el.tagName} ${name}=${value}`),
  );
  return [...texts, ...attributes];
}

describe("the names of people on the sharing pages", () => {
  it("stay on the home page", async () => {
    store.sessions = [session("a"), session("b", { isEnded: true, endedAt: stamp(Date.now()) })];
    const host = await home();
    await vi.waitFor(() => expect(host.textContent).toContain("Mes sessions"));
    await settled();
    expect(host.textContent).toMatch(PEOPLE);
    expect(exposed()).toEqual([]);
    const created = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Créées par moi"),
    );
    created!.click();
    await settled();
    [...host.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Afficher les sessions terminées"))!
      .click();
    await settled();
    expect(exposed()).toEqual([]);
  });

  it("stay on the page of a chain, the list of its readers included", async () => {
    store.sessions = [session("a")];
    const host = await detail("a");
    await vi.waitFor(() => expect(host.textContent).toContain("David"));
    await settled();
    host.querySelector<HTMLElement>(`[aria-label="${fr.progressBar.seeParticipants}"]`)!.click();
    await settled();
    expect(document.body.textContent).toContain("Rivka");
    expect(exposed()).toEqual([]);
  });

  it("stay on the page of a Nichmat chain, and on the perpetual one", async () => {
    const forty = { type: "Nichmat", startsWhenFull: true, selectedBooks: undefined };
    store.sessions = [
      session("n", { ...forty, reservations: [booking("r1", "686")] }),
      session("p", { perpetual: true, slotCount: 150, cycle: 2 }),
    ];
    const name = {
      ownerId: "u1",
      gender: "male",
      firstName: "David",
      motherName: "Rivka",
      kind: "refoua",
      createdAt: stamp(Date.now()),
      updatedAt: stamp(Date.now()),
      expiresAt: stamp(Date.now() + 9 * DAY),
    };
    store.names = [
      { id: "mine", data: name },
      { id: "theirs", data: { ...name, ownerId: "u2" } },
      { id: "waiting", data: { ...name, expiresAt: stamp(Date.now() - DAY) } },
    ];
    for (const id of ["n", "p"]) {
      const host = await detail(id);
      await vi.waitFor(() => expect(host.textContent).toContain("Rivka"));
      await settled();
      expect({ id, exposed: exposed() }).toEqual({ id, exposed: [] });
      if (id === "p") expect(host.querySelectorAll("[data-prayer-names] .chip")).toHaveLength(2);
      unmount();
    }
  });

  it("stay on the reading and management pages", async () => {
    store.sessions = [session("a")];
    store.contacts = [
      {
        id: "g1",
        data: { ownerId: "u1", guestId: "g1", email: "rivka@example.com", createdAt: stamp(0) },
      },
    ];
    for (const page of [reading, management]) {
      const host = await page("a");
      await vi.waitFor(() => expect(host.textContent).toContain("David"));
      await settled();
      if (page === management) expect(host.textContent).toContain("rivka@example.com");
      expect(exposed()).toEqual([]);
      unmount();
    }
  });
});

describe("the reader's own sessions, when they cannot be read", () => {
  const box = (host: HTMLElement) => host.querySelector("[data-my-sessions-error]");

  it("say so in their place, once, and come back with the retry", async () => {
    store.sessions = [session("a")];
    store.ownFails = true;
    const host = await home();
    await vi.waitFor(() => expect(box(host)).not.toBeNull());
    expect(host.querySelectorAll("[role=alert]")).toHaveLength(1);
    expect(host.querySelector("[data-session-list]")).not.toBeNull();

    const retry = () => box(host)!.querySelector("button")!;
    retry().click();
    await settled();
    expect(store.ownReads).toBe(2);
    expect(box(host)).not.toBeNull();
    expect(retry().disabled).toBe(false);

    store.ownFails = false;
    retry().click();
    await vi.waitFor(() => expect(box(host)).toBeNull());
    expect(host.textContent).toContain("Créées par moi");
  });

  it("are not asked of a visitor without an account", async () => {
    viewer.user = null;
    store.sessions = [session("a")];
    store.ownFails = true;
    const host = await home();
    await vi.waitFor(() => expect(host.textContent).toContain("David"));
    await settled();
    expect(box(host)).toBeNull();
  });
});

describe("cancelling a reservation", () => {
  it("asks with answers that say what they do", async () => {
    store.sessions = [session("a")];
    const host = await detail("a");
    await vi.waitFor(() => expect(host.textContent).toContain("David"));
    await settled();
    host.querySelector<HTMLInputElement>("[role=checkbox]:checked, input:checked")!.click();
    const { request, answer } = useConfirmHost();
    await vi.waitFor(() => expect(request.value).not.toBeNull());
    expect(request.value).toMatchObject({
      confirmLabel: "Annuler la réservation",
      cancelLabel: "La garder",
    });
    answer(false);
  });
});
