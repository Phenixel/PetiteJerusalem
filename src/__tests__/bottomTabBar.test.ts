import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter, type Router } from "vue-router";

/**
 * La barre basse de l'app native : le bouton rond des horaires est une
 * bascule. Un appui ouvre la page (en surcouche, voir App.vue), un second
 * appui la referme et rend la page qu'elle recouvrait. L'onglet profil reste
 * allumé sur les sous-pages du profil. Et l'onglet profil
 * s'annonce « Réglages » tant que personne n'est connecté. Toucher l'onglet de
 * la page où l'on est la remonte en haut. Les textes de liturgie vivent
 * sous /bibliotheque mais allument le Sidour, pas l'Étude.
 */

// La barre interroge l'état de connexion (libellé Profil / Réglages) : les
// abonnés sont gardés pour que les tests rendent le verdict eux-mêmes, sans
// initialiser Firebase.
const { authCallbacks } = vi.hoisted(() => ({
  authCallbacks: [] as Array<(user: { id: string } | null) => void>,
}));

vi.mock("../services/authService", () => ({
  authService: {
    onAuthChanged: (callback: (user: { id: string } | null) => void) => {
      authCallbacks.push(callback);
      return () => {};
    },
  },
}));

import fr from "../locales/fr";
import BottomTabBar from "../components/BottomTabBar.vue";
import { setLocaleSpace } from "../composables/useLocalePath";

function mount() {
  const i18n = createI18n({ legacy: false, locale: "fr", messages: { fr } });
  const router: Router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:chemin(.*)*", component: { render: () => null } }],
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const app = createApp({ render: () => h(BottomTabBar) });
  app.use(i18n);
  app.use(router);
  app.mount(host);

  const fab = () => host.querySelector(".zmanim-fab") as HTMLButtonElement;
  const profileTab = () => host.querySelector('a[href="/profile"]') as HTMLAnchorElement;
  const link = (href: string) => host.querySelector(`a[href="${href}"]`);
  const click = async (el: Element) => {
    el.dispatchEvent(new MouseEvent("click"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextTick();
  };
  return { router, fab, profileTab, link, click };
}

describe("BottomTabBar", () => {
  beforeEach(() => {
    authCallbacks.length = 0;
    // L'espace de langue colle à la session (module useLocalePath) : chaque
    // test repart d'une session française neuve.
    setLocaleSpace("fr");
  });
  it("le bouton rond ouvre les horaires, puis les referme", async () => {
    const bar = mount();
    await bar.router.push("/bibliotheque");
    await bar.router.isReady();
    await nextTick();

    expect(bar.fab().getAttribute("aria-pressed")).toBe("false");
    await bar.click(bar.fab());
    expect(bar.router.currentRoute.value.path).toBe("/horaires");
    expect(bar.fab().getAttribute("aria-pressed")).toBe("true");
    // Open, it is the cross that closes them, and says so.
    expect(bar.fab().getAttribute("aria-label")).toBe("Fermer");
    expect(bar.fab().querySelector(".sky-clock")!.classList).toContain("is-close");

    // Second appui : la surcouche se referme. (Dans l'app, l'historique
    // ramène sur la page recouverte ; ici, sans entrée derrière, l'accueil.)
    await bar.click(bar.fab());
    expect(bar.router.currentRoute.value.path).toBe("/");
    expect(bar.fab().getAttribute("aria-pressed")).toBe("false");
  });

  it("reste dans l'espace de langue de l'adresse ouverte", async () => {
    const bar = mount();
    // Arrivé d'un résultat de recherche anglais : le bouton rond doit se
    // reconnaître actif, et ne pas ramener dans l'espace français au premier
    // appui.
    await bar.router.push("/en/shabbat-times/lyon");
    await bar.router.isReady();
    await nextTick();
    expect(bar.fab().getAttribute("aria-pressed")).toBe("true");
    // L'onglet Accueil aussi : il mène à /en, pas à l'accueil français.
    expect(bar.link("/en")).toBeTruthy();
    expect(bar.link("/")).toBeNull();

    await bar.router.push("/en/finish-the-shas");
    await nextTick();
    expect(bar.fab().getAttribute("aria-pressed")).toBe("false");
    await bar.click(bar.fab());
    expect(bar.router.currentRoute.value.path).toBe("/en/shabbat-times");

    // L'espace colle à la session : traverser une page sans préfixe (la
    // bibliothèque n'a qu'une adresse) ne fait pas retomber dans le français.
    await bar.router.push("/bibliotheque");
    await nextTick();
    expect(bar.link("/en")).toBeTruthy();
    await bar.click(bar.fab());
    expect(bar.router.currentRoute.value.path).toBe("/en/shabbat-times");

    // Seul le sélecteur de langue (ou une URL d'une autre langue) change
    // d'espace : revenu au français, les liens redeviennent sans préfixe.
    await bar.router.push("/bibliotheque");
    await nextTick();
    setLocaleSpace("fr");
    await nextTick();
    expect(bar.link("/")).toBeTruthy();
    await bar.click(bar.fab());
    expect(bar.router.currentRoute.value.path).toBe("/horaires");
  });

  it("ne préfixe jamais une session qui n'a pas touché /en ni /he", async () => {
    const bar = mount();
    await bar.router.push("/bibliotheque");
    await bar.router.isReady();
    await nextTick();
    expect(bar.link("/")).toBeTruthy();
    await bar.click(bar.fab());
    expect(bar.router.currentRoute.value.path).toBe("/horaires");
  });

  it("l'onglet profil s'annonce « Réglages » sans compte, « Profil » connecté", async () => {
    const bar = mount();
    await bar.router.isReady();
    await nextTick();

    // Personne de connecté (aucun verdict) : la page offre les réglages.
    expect(bar.profileTab().textContent).toContain("Réglages");

    authCallbacks.forEach((callback) => callback({ id: "u1" }));
    await nextTick();
    expect(bar.profileTab().textContent).toContain("Profil");

    // Déconnexion : l'onglet redevient « Réglages ».
    authCallbacks.forEach((callback) => callback(null));
    await nextTick();
    expect(bar.profileTab().textContent).toContain("Réglages");
  });

  it("l'onglet profil reste allumé sur ses sous-pages", async () => {
    // Les sous-pages du profil de l'app (/profile/appearance...) sont des
    // routes à part : sans `activeOn`, l'onglet s'éteignait dès qu'on en
    // ouvrait une, alors qu'on est toujours dans le profil.
    const bar = mount();
    await bar.router.push("/profile/appearance");
    await bar.router.isReady();
    await nextTick();
    expect(bar.profileTab().classList).toContain("tab-item-active");

    await bar.router.push("/bibliotheque");
    await nextTick();
    expect(bar.profileTab().classList).not.toContain("tab-item-active");
  });

  it("les textes de liturgie allument le Sidour, la bibliothèque, les chiourim et le partage l'Étude", async () => {
    const bar = mount();
    const sidour = () => bar.link("/sidour")!;
    const study = () => bar.link("/bibliotheque")!;
    const lit = async (path: string) => {
      await bar.router.push(path);
      await nextTick();
      return [
        sidour().classList.contains("tab-item-active"),
        study().classList.contains("tab-item-active"),
      ];
    };
    await bar.router.isReady();

    // Le Sidour, sa page et ses textes, dont les anciennes adresses publiées.
    expect(await lit("/sidour")).toEqual([true, false]);
    expect(await lit("/bibliotheque/sidour/chaharit")).toEqual([true, false]);
    expect(await lit("/bibliotheque/moadim/hochanot")).toEqual([true, false]);
    expect(await lit("/bibliotheque/brahot/birkat-hamazon")).toEqual([true, false]);

    // L'Étude : la bibliothèque, ses corpus, les chiourim, le partage.
    expect(await lit("/bibliotheque")).toEqual([false, true]);
    expect(await lit("/bibliotheque/tehilim")).toEqual([false, true]);
    expect(await lit("/bibliotheque/tanakh/bereshit")).toEqual([false, true]);
    expect(await lit("/chiourim")).toEqual([false, true]);
    expect(await lit("/share-reading/session/tehilim-pour-tous")).toEqual([false, true]);

    // Un nom qui commence pareil n'est pas le même corpus.
    expect(await lit("/bibliotheque/sidourim")).toEqual([false, true]);
    // Ailleurs, ni l'un ni l'autre.
    expect(await lit("/horaires")).toEqual([false, false]);
  });

  it("keeps the four names for screen readers, and opens only the icon of the page", async () => {
    const bar = mount();
    await bar.router.push("/sidour");
    await bar.router.isReady();
    await nextTick();
    const tabs = ["/", "/sidour", "/bibliotheque", "/profile"].map((href) => bar.link(href)!);
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
      "Accueil",
      "Sidour",
      "Étude",
      "Réglages",
    ]);
    expect(tabs.map((tab) => tab.querySelector(".is-open") !== null)).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });

  it("a touched tab opens before its page has loaded, and the address has the last word", async () => {
    const bar = mount();
    await bar.router.push("/sidour");
    await bar.router.isReady();
    let allow!: (ok: boolean) => void;
    let fail!: (error: Error) => void;
    bar.router.beforeEach(
      () => new Promise<boolean>((resolve, reject) => ((allow = resolve), (fail = reject))),
    );
    const lit = () =>
      ["/sidour", "/bibliotheque"].map((href) =>
        bar.link(href)!.classList.contains("tab-item-active"),
      );
    const tap = async (href: string) => {
      (bar.link(href) as HTMLElement).click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };

    await tap("/bibliotheque");
    expect(bar.router.currentRoute.value.path).toBe("/sidour");
    expect(lit()).toEqual([false, true]);

    // Refused: the tab of the page we are still on is lit again.
    allow(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(lit()).toEqual([true, false]);

    // Offline, the page's code cannot be fetched: same thing.
    await tap("/bibliotheque");
    expect(lit()).toEqual([false, true]);
    fail(new Error("Failed to fetch dynamically imported module"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(lit()).toEqual([true, false]);
  });

  it("l'onglet de la page où l'on est la remonte en haut, sans rien changer d'autre", async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    // Un vrai clic, annulable : RouterLink l'annule et navigue lui-même.
    const tap = async (el: Element) => {
      (el as HTMLElement).click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await nextTick();
    };
    try {
      const bar = mount();
      await bar.router.push("/bibliotheque");
      await bar.router.isReady();
      await nextTick();
      await tap(bar.link("/bibliotheque")!);
      expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
      expect(bar.router.currentRoute.value.path).toBe("/bibliotheque");

      // Depuis un corpus, l'onglet ramène à la bibliothèque : c'est la
      // navigation qui remet en haut, pas l'onglet.
      scrollTo.mockClear();
      await bar.router.push("/bibliotheque/tehilim");
      await nextTick();
      await tap(bar.link("/bibliotheque")!);
      expect(bar.router.currentRoute.value.path).toBe("/bibliotheque");
      expect(scrollTo).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
