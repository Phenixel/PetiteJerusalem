import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App, type Component } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import fr from "../locales/fr";
import type { Chiour } from "../models/models";

/**
 * The light catalog comes without the descriptions: a search has to fetch
 * them, on the site as in the app. On the site it did not, and « chabat »
 * found 34 lessons out of 116.
 */
const { service } = vi.hoisted(() => ({
  service: {
    completeDescriptions: vi.fn(async (list: Chiour[]) => {
      const missing = list.filter((c) => c.description === null);
      for (const c of missing) c.description = "Un cours sur les bougies";
      return missing.length > 0;
    }),
  },
}));

const lesson = (n: number): Chiour => ({
  slug: `cours-${n}`,
  name: `Cours ${n}`,
  description: null,
  auteur: "Rav Lévy",
  categories: ["Halakha"],
  mediaUrl: "https://example.org/a.mp3",
  niveau: null,
  auteurId: "Rav-Lévy",
  serieId: null,
  episode: null,
  duration: 600,
  addedAt: n,
  texteId: null,
  texteChapitre: null,
});

vi.mock("../firebase/firestore", () => ({ db: {} }));
vi.mock("../services/analyticsService", () => ({ analyticsService: { capture: vi.fn() } }));
vi.mock("../services/serieService", async (original) => ({
  ...(await original<typeof import("../services/serieService")>()),
  serieService: { getAllSeries: async () => [], peekSeries: () => [], episodesOf: () => [] },
}));
vi.mock("../services/chiourService", async (original) => {
  const real = await original<typeof import("../services/chiourService")>();
  const lessons = Array.from({ length: 8 }, (_, n) => lesson(n));
  return {
    ...real,
    chiourService: Object.assign(Object.create(real.chiourService), {
      getCachedChiourim: () => null,
      isCacheStale: () => false,
      getAllChiourim: async () => lessons,
      getChiourimOfAuteur: async () => ({ auteur: "Rav Lévy", chiourim: lessons }),
      getCategories: async () => ["Halakha"],
      completeDescriptions: service.completeDescriptions,
    }),
  };
});

let app: App;
async function open(page: Component, path: string): Promise<HTMLElement> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/chiourim/auteur/:auteur", component: page },
      { path: "/:rest(.*)*", component: page },
    ],
  });
  await router.push(path);
  const root = document.createElement("div");
  document.body.append(root);
  app = createApp({ render: () => h(page) });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.use(router);
  app.mount(root);
  await vi.waitFor(() => expect(root.textContent).toContain("Cours 7"));
  return root;
}

async function type(root: HTMLElement, text: string): Promise<void> {
  const field = root.querySelector("input")!;
  field.value = text;
  field.dispatchEvent(new Event("input"));
  await nextTick();
}

afterEach(() => {
  app.unmount();
  document.body.innerHTML = "";
});

describe("a search on the lessons' pages", () => {
  it.each([
    ["the catalog", () => import("../views/Chiourim/ChiourimPage.vue"), "/chiourim"],
    ["a rav", () => import("../views/Chiourim/AuteurChiourimPage.vue"), "/chiourim/auteur/rav"],
  ])("finds what only a description says, on the page of %s", async (_name, load, path) => {
    vi.resetModules();
    service.completeDescriptions.mockClear();
    const root = await open((await load()).default, path);
    expect(service.completeDescriptions).not.toHaveBeenCalled();
    await type(root, "bougies");
    await vi.waitFor(() => {
      expect(service.completeDescriptions).toHaveBeenCalled();
      expect(root.textContent).toContain("Cours 3");
      expect(root.textContent).not.toContain(fr.chiourim.noResults);
    });
  });

  it("asks for them as soon as the field is touched", async () => {
    service.completeDescriptions.mockClear();
    const root = await open((await import("../views/Chiourim/ChiourimPage.vue")).default, "/");
    root.querySelector("input")!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(service.completeDescriptions).toHaveBeenCalledTimes(1);
  });
});
