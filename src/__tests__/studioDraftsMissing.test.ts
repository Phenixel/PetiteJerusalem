import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, h, type App } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter, RouterView } from "vue-router";
import fr from "../locales/fr";
import StudioPage from "../views/Studio/StudioPage.vue";

/**
 * The drafts of the studio come from a function, which the site can precede
 * online by a few minutes, or for longer when its deployment fails: the
 * published lessons must show all the same.
 */
const lesson = (slug: string, name: string, published: boolean) => ({
  slug,
  name,
  published,
  categories: [],
});
const calls = vi.hoisted(() => ({ listDrafts: vi.fn() }));
vi.mock("../firebase/serverDocs", () => ({
  serverDocs: async (name: string) => ({
    docs: name === "chiourim" ? [{ id: "a", data: () => lesson("a", "Cours en ligne", true) }] : [],
  }),
}));
vi.mock("firebase/functions", async (original) => ({
  ...(await original<object>()),
  httpsCallable: () => calls.listDrafts,
}));
vi.mock("firebase/firestore", async (original) => ({
  ...(await original<object>()),
  collection: (_db: unknown, name: string) => name,
  query: (name: string) => name,
  where: () => null,
  doc: () => null,
  getDoc: async () => ({
    data: () => ({ active: true, auteurId: "rav", auteurName: "Rav Test" }),
  }),
}));
vi.mock("../services/chiourService", () => ({ chiourService: { getCategories: async () => [] } }));

const draft = lesson("b", "Cours à venir", false);
const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
let app: App | null = null;

async function open(): Promise<HTMLElement> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/studio/:token", name: "studio", component: StudioPage }],
  });
  await router.push(`/studio/${"0a".repeat(32)}`);
  const host = document.body.appendChild(document.createElement("div"));
  app = createApp({ render: () => h(RouterView) });
  app.use(router).use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.mount(host);
  await flush();
  return host;
}

beforeEach(() => {
  sessionStorage.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  calls.listDrafts.mockReset().mockResolvedValue({ data: { drafts: [draft], views: {} } });
});
afterEach(() => {
  app?.unmount();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

it("shows the drafts with the published lessons", async () => {
  const host = await open();
  expect(host.textContent).toContain("Cours en ligne");
  expect(host.textContent).toContain("Cours à venir");
  expect(host.textContent).not.toContain(fr.studio.draftsMissing);
});

it("opens on the published lessons without the function, says so, and tries again", async () => {
  calls.listDrafts.mockRejectedValueOnce(
    Object.assign(new Error("not-found"), { code: "functions/not-found" }),
  );
  const host = await open();
  expect(host.textContent).toContain("Cours en ligne");
  expect(host.textContent).toContain(fr.studio.draftsMissing);

  host.querySelector<HTMLButtonElement>("[role=status] button")!.click();
  await flush();
  expect(host.textContent).toContain("Cours à venir");
  expect(host.textContent).not.toContain(fr.studio.draftsMissing);
});
