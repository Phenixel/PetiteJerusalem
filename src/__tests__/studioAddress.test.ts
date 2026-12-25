import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, type App } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter, RouterView } from "vue-router";
import fr from "../locales/fr";
import StudioPage from "../views/Studio/StudioPage.vue";

/**
 * The studio's address no longer shows the secret link: the tab keeps it, a
 * reload finds it again, and a link received earlier still opens.
 */
const TOKEN = "0123456789abcdef".repeat(4);
const OTHER = "fedcba9876543210".repeat(4);

const { studio } = vi.hoisted(() => ({
  studio: {
    resolveToken: vi.fn(),
    listMyChiourim: vi.fn(async () => ({ chiourim: [], draftsMissing: false })),
    listMySeries: vi.fn(async () => []),
  },
}));
vi.mock("../services/studioService", () => ({ studioService: studio }));
vi.mock("../services/chiourService", () => ({
  chiourService: { getCategories: async () => [] },
}));

const author = { auteurId: "rav", auteurName: "Rav Test", expiresAt: null };

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
let app: App | null = null;

function close() {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
}

async function open(path: string) {
  close();
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/studio/:token", name: "studio", component: StudioPage }],
  });
  await router.push(path);
  const host = document.body.appendChild(document.createElement("div"));
  app = createApp({ render: () => h(RouterView) });
  app.use(router).use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.mount(host);
  await flush();
  return { router, text: () => host.textContent ?? "", host };
}

afterEach(close);

beforeEach(() => {
  sessionStorage.clear();
  studio.resolveToken.mockReset().mockResolvedValue(author);
});

describe("the address of the studio", () => {
  it("hides the link once read, and a reload finds the studio again", async () => {
    const first = await open(`/studio/${TOKEN}`);
    expect(first.text()).toContain("Rav Test");
    expect(first.router.currentRoute.value.fullPath).toBe("/studio/session");
    // The hidden address does not check the link a second time.
    expect(studio.resolveToken).toHaveBeenCalledTimes(1);

    const reloaded = await open("/studio/session");
    expect(studio.resolveToken).toHaveBeenLastCalledWith(TOKEN);
    expect(reloaded.text()).toContain("Rav Test");
  });

  it("keeps the link in the address when the tab cannot store it", async () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { router, ...page } = await open(`/studio/${TOKEN}`);
    spy.mockRestore();
    expect(page.text()).toContain("Rav Test");
    expect(router.currentRoute.value.fullPath).toBe(`/studio/${TOKEN}`);
  });

  it("asks for the received link in a tab that never had it", async () => {
    const page = await open("/studio/session");
    expect(studio.resolveToken).not.toHaveBeenCalled();
    expect(page.text()).toContain(fr.studio.linkMissing);
  });

  it("tells a refused link from a missing network, and tries again", async () => {
    studio.resolveToken.mockRejectedValueOnce(new Error("offline"));
    const page = await open(`/studio/${TOKEN}`);
    expect(page.text()).toContain(fr.studio.unreachable);
    page.host.querySelector("button")!.click();
    await flush();
    expect(page.text()).toContain("Rav Test");

    studio.resolveToken.mockResolvedValue(null);
    const refused = await open(`/studio/${OTHER}`);
    expect(refused.text()).toContain(fr.studio.invalidLink);
    expect(sessionStorage.getItem("pj:studio-token")).toBeNull();
  });

  it("opens another link given to the same tab", async () => {
    const { router } = await open(`/studio/${TOKEN}`);
    await router.push(`/studio/${OTHER}`);
    await flush();
    expect(studio.resolveToken).toHaveBeenLastCalledWith(OTHER);
    expect(router.currentRoute.value.fullPath).toBe("/studio/session");
  });

  it("says when the link is about to end", async () => {
    studio.resolveToken.mockResolvedValue({ ...author, expiresAt: Date.now() + 86_400_000 });
    const page = await open(`/studio/${TOKEN}`);
    expect(page.text()).toContain("Votre lien fonctionne jusqu'au");
  });
});
