import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, type App } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import fr from "../locales/fr";
import type { Chiour } from "../models/models";

/** What the page of a lesson says when something is missing. */
const { service } = vi.hoisted(() => ({
  service: {
    getCachedChiourim: vi.fn(),
    getChiourBySlug: vi.fn(),
    getAllChiourim: vi.fn(),
    isCacheStale: vi.fn(() => false),
    registerView: vi.fn(),
    generateAuteurSlug: (name: string) => name,
    getRecommendations: () => [],
  },
}));
vi.mock("../services/chiourService", () => ({ chiourService: service }));
vi.mock("../services/serieService", () => ({
  serieService: { getSerie: async () => null, peekSeries: () => null, episodesOf: () => [] },
}));
vi.mock("../services/analyticsService", () => ({ analyticsService: { capture: vi.fn() } }));
vi.mock("../composables/useViewedChiourim", async () => {
  const { ref } = await import("vue");
  return {
    useViewedChiourim: () => ({
      isViewed: () => false,
      markViewed: vi.fn(),
      isLoaded: ref(true),
    }),
  };
});

import DetailChiour from "../views/Chiourim/DetailChiour.vue";

const lesson = (over: Partial<Chiour> = {}): Chiour => ({
  slug: "un",
  name: "Le premier cours",
  description: null,
  auteur: "Rav Lévy",
  categories: [],
  mediaUrl: "https://example.org/a.mp3",
  niveau: null,
  auteurId: "Rav-Lévy",
  serieId: null,
  episode: null,
  duration: 600,
  addedAt: null,
  texteId: null,
  texteChapitre: null,
  ...over,
});

let app: App;
async function open(): Promise<HTMLElement> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/chiourim/:slug", component: DetailChiour },
      { path: "/:rest(.*)*", component: { render: () => null } },
    ],
  });
  await router.push("/chiourim/un");
  const root = document.createElement("div");
  app = createApp({ render: () => h(DetailChiour) });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.use(router);
  app.mount(root);
  await vi.waitFor(() => expect(root.textContent).not.toBe(""));
  await new Promise((done) => setTimeout(done, 20));
  return root;
}

beforeEach(() => service.getAllChiourim.mockResolvedValue([]));
afterEach(() => app.unmount());

describe("the page of a lesson", () => {
  it("says a lesson taken offline since the catalog was made is not there", async () => {
    service.getCachedChiourim.mockReturnValue([lesson()]);
    service.getChiourBySlug.mockResolvedValue(null);
    const page = await open();
    expect(page.textContent).toContain(fr.detailChiour.notFound);
    expect(page.textContent).not.toContain("Le premier cours");
  });

  it("says there is no recording rather than leaving out the play button", async () => {
    const silent = lesson({ mediaUrl: "", description: "Le texte." });
    service.getCachedChiourim.mockReturnValue([silent]);
    service.getChiourBySlug.mockResolvedValue(silent);
    const page = await open();
    expect(page.textContent).toContain(fr.chiourim.noAudio);
    expect(page.querySelector(`[aria-label="${fr.chiourim.listen}"]`)).toBeNull();
  });

  it("stands without its description when it cannot be read", async () => {
    service.getCachedChiourim.mockReturnValue([lesson()]);
    // What the service gives back when the document could not be reached.
    service.getChiourBySlug.mockResolvedValue(lesson());
    const page = await open();
    expect(page.textContent).toContain("Le premier cours");
    expect(page.querySelector(".skeleton")).toBeNull();
  });

  it("takes the new audio of a lesson known from an old catalog", async () => {
    service.getCachedChiourim.mockReturnValue([lesson({ name: "Ancien", description: "Dite." })]);
    service.isCacheStale.mockReturnValueOnce(true);
    service.getAllChiourim.mockResolvedValue([lesson({ name: "Nouveau" })]);
    const page = await open();
    expect(page.textContent).toContain("Nouveau");
    expect(page.textContent).toContain("Dite.");
  });

  it("offers to listen when there is one", async () => {
    const full = lesson({ description: "Le texte." });
    service.getCachedChiourim.mockReturnValue([full]);
    const page = await open();
    expect(page.textContent).not.toContain(fr.chiourim.noAudio);
    expect(page.querySelector(`[aria-label="${fr.chiourim.listen}"]`)).not.toBeNull();
  });
});
