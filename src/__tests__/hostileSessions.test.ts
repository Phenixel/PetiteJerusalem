import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, type Component } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import fr from "../locales/fr";
import { parseSession } from "../services/sessionDocument";

/**
 * Anyone with an account writes a session, and anyone at all writes its
 * reservations. A deadline that was a list blanked the sharing home for
 * everybody, and a name that was a number blanked a chain's page. The pages
 * are mounted here on documents that carry the wrong type in every field, one
 * at a time then all at once, next to a normal one which has to stay readable.
 */

const store = vi.hoisted(() => ({ docs: [] as { id: string; data: Record<string, unknown> }[] }));

vi.mock("../firebase/firestore", () => ({ db: {} }));
vi.mock("firebase/firestore", async (original) => {
  const snapshot = (entry: { id: string; data: Record<string, unknown> }) => ({
    id: entry.id,
    exists: () => true,
    data: () => entry.data,
  });
  type Request = {
    path: string[];
    after?: boolean;
    filters?: { field: string; value: unknown }[];
  };
  return {
    ...(await original<object>()),
    collection: (_db: unknown, ...path: string[]): Request => ({ path }),
    doc: (_db: unknown, ...path: string[]): Request => ({ path }),
    where: (field: string, op: string, value: unknown) => ({ field, op, value }),
    orderBy: () => ({}),
    limit: () => ({}),
    startAfter: () => ({ after: true }),
    query: (
      source: Request,
      ...steps: { field: string; op?: string; value: unknown; after?: boolean }[]
    ) => ({
      ...source,
      // The list comes in one page: what is asked for after it is empty.
      after: steps.some((s) => s.after),
      filters: steps.filter((f) => f.op === "=="),
    }),
    getDoc: async ({ path }: Request) => {
      const found = store.docs.find((entry) => entry.id === path[1]);
      return found ? snapshot(found) : { exists: () => false };
    },
    getDocs: async ({ path, filters = [], after }: Request) => {
      const docs =
        path.length === 1 && !after
          ? store.docs.filter((e) => filters.every((f) => e.data[f.field] === f.value))
          : [];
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

const stamp = (ms: number) => ({ toDate: () => new Date(ms) });
const DAY = 86_400_000;

const reservation = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  textStudyId: "103",
  section: 1,
  chosenByName: "Rivka",
  chosenByGuestId: "g1",
  isCompleted: false,
  createdAt: new Date().toISOString(),
  ...over,
});

const healthy = (over: Record<string, unknown> = {}) => ({
  name: "Pour la guérison de David",
  description: "Une chaîne normale",
  type: "Tehilim",
  dateLimit: stamp(Date.now() + 7 * DAY),
  dateLimitDay: undefined,
  createdAt: stamp(Date.now() - DAY),
  personId: "u1",
  creatorName: "Sarah",
  slug: "normale",
  // One book: the pages have fewer texts to draw, and the suite stays short.
  selectedBooks: ["ספר 1 (Sefer 1)"],
  guestEmailRequired: false,
  reservations: [reservation()],
  ...over,
});

const FIELDS = [
  "name",
  "description",
  "type",
  "dateLimit",
  "dateLimitDay",
  "createdAt",
  "creatorName",
  "slug",
  "selectedBooks",
  "guestEmailRequired",
  "reservations",
  "isEnded",
  "endedAt",
  "updatedAt",
  "hidden",
  "hiddenAt",
  "hiddenReason",
  "reportsCount",
  "perpetual",
  "slotCount",
  "cycle",
  "completedCycles",
  "cycleStartedAt",
  "lastCycleStartedAt",
  "lastCycleEndedAt",
  "lastCycleParticipants",
  "startDay",
  "startsWhenFull",
] as const;

const WRONG: Record<string, unknown> = {
  null: null,
  number: 12,
  list: ["2026-12-30", null, { a: 1 }],
  map: { toDate: "not a function", length: 3 },
  string: "constructor",
  boolean: true,
};

const WRONG_IN_A_BOOKING = ["textStudyId", "section", "chosenByName", "chosenById"].concat(
  "chosenByGuestId",
  "isCompleted",
  "createdAt",
  "expiresAt",
);

const hostileReservations = [
  null,
  7,
  "text",
  [],
  { no: "text" },
  ...WRONG_IN_A_BOOKING.flatMap((field) =>
    Object.values(WRONG).map((value, i) => reservation({ id: `h-${field}-${i}`, [field]: value })),
  ),
  reservation({ id: { a: 1 } }),
  reservation({ id: "deep", chosenByName: { toString: null, name: ["x"] } }),
];

/** Every wrong value in every field, over a few documents. */
const hostileDocs = () =>
  Object.entries(WRONG).flatMap(([label, value]) => [
    ...FIELDS.map((field) => ({
      id: `${field}-${label}`,
      data: healthy({ slug: `${field}-${label}`, [field]: value }),
    })),
    {
      id: `all-${label}`,
      data: { personId: "u1", ...Object.fromEntries(FIELDS.map((field) => [field, value])) },
    },
  ]);

const errors: string[] = [];
let unmount = () => {};

async function mount(load: () => Promise<{ default: unknown }>, path: string, pattern: string) {
  const { default: page } = (await load()) as { default: Component };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: pattern, component: page },
      { path: "/lecture/:slug", name: "session-reading", component: { render: () => null } },
      { path: "/texte/:textId/:section?", name: "text-reading", component: { render: () => null } },
      { path: "/:rest(.*)*", component: { render: () => null } },
    ],
  });
  await router.push(path);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const app = createApp(defineComponent({ render: () => h(page) }))
    .use(createI18n({ legacy: false, locale: "fr", messages: { fr } }))
    .use(router);
  app.config.errorHandler = (error) => {
    const message = String(error);
    if (!errors.includes(message)) errors.push(message);
  };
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

beforeEach(async () => {
  errors.length = 0;
  localStorage.clear();
  viewer.user = { id: "u1", name: "Sarah" };
  const { firestoreService } = await import("../services/firestoreService");
  firestoreService.invalidateSessionsCache();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  unmount();
  vi.restoreAllMocks();
});

const home = () =>
  mount(() => import("../views/ShareReading/ShareHomePage.vue"), "/share", "/share");
const detail = (slug: string) =>
  mount(() => import("../views/ShareReading/DetailSession.vue"), `/s/${slug}`, "/s/:slug");
const reading = (slug: string) =>
  mount(() => import("../views/ShareReading/SessionReadingPage.vue"), `/s/${slug}`, "/s/:slug");
const management = (id: string) =>
  mount(() => import("../views/SessionManagementPage.vue"), `/m/${id}`, "/m/:id");

describe("the sharing pages on hostile documents", () => {
  for (const user of [null, { id: "u1", name: "Sarah" }]) {
    const who = user ? "their owner" : "a guest";

    it(`the sharing home still lists the others, for ${who}`, async () => {
      viewer.user = user;
      store.docs = [
        ...hostileDocs(),
        { id: "entries", data: healthy({ slug: "entries", reservations: hostileReservations }) },
        { id: "ok", data: healthy() },
      ];
      const host = await home();
      await vi.waitFor(() => expect(host.textContent).toContain("Pour la guérison de David"));
      await settled();
      expect(errors).toEqual([]);
    });

    it(`a chain's page opens whatever its bookings hold, for ${who}`, async () => {
      viewer.user = user;
      store.docs = [{ id: "entries", data: healthy({ reservations: hostileReservations }) }];
      const host = await detail("entries");
      await vi.waitFor(() => expect(host.textContent).toContain("Pour la guérison de David"));
      await settled();
      expect(errors).toEqual([]);
    });
  }

  it.each(hostileDocs())("a chain's page opens with a wrong field: $id", async ({ id, data }) => {
    store.docs = [{ id, data }];
    await detail(id);
    await settled();
    expect(errors).toEqual([]);
  });

  it.each([
    ...hostileDocs().filter(({ id }) => /^(all|reservations|type|selectedBooks|date)/.test(id)),
    { id: "entries", data: healthy({ reservations: hostileReservations }) },
  ])("the reading and management pages open with a wrong field: $id", async ({ id, data }) => {
    store.docs = [{ id, data }];
    for (const page of [reading, management]) {
      await page(id);
      await settled();
      expect(errors).toEqual([]);
      unmount();
    }
  });
});

describe("parseSession", () => {
  it("leaves a normal document as it was read before", () => {
    const session = parseSession("s1", {
      ...healthy({ dateLimitDay: "2026-12-30", selectedBooks: ["Livre 1"] }),
      hiddenReason: "reports",
    });
    expect(session).toMatchObject({
      id: "s1",
      name: "Pour la guérison de David",
      type: "Tehilim",
      dateLimitDay: "2026-12-30",
      selectedBooks: ["Livre 1"],
      hiddenReason: "reports",
      personId: "u1",
    });
    expect(session.dateLimit).toBeInstanceOf(Date);
    expect(session.reservations[0]).toMatchObject({ id: "r1", section: 1, chosenByName: "Rivka" });
    expect(session.reservations[0].createdAt).toBeInstanceOf(Date);
  });

  it("drops what no field of a session is, and what has no type", () => {
    const session = parseSession("s1", healthy({ payload: "x".repeat(10), name: 12 }));
    expect(session).not.toHaveProperty("payload");
    expect(session.name).toBe("");
  });

  it("keeps the place of a booking whose name is not one", () => {
    const { reservations } = parseSession(
      "s1",
      healthy({ reservations: [reservation({ chosenByName: { a: 1 } })] }),
    );
    expect(reservations).toHaveLength(1);
    expect(reservations[0].chosenByName).toBeUndefined();
  });

  it("does not take a type for a key of an object", () => {
    for (const type of ["constructor", "__proto__", "toString", 3, null, ["Tehilim"]]) {
      expect(parseSession("s1", healthy({ type })).type).toBe("?");
    }
    expect(parseSession("s1", healthy({ type: "ParashaDevarim" })).type).toBe("ParashaDevarim");
  });
});
