import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter, type Router } from "vue-router";
import fr from "../locales/fr";
import ChneiMikraBanner from "../components/ChneiMikraBanner.vue";
import ChneiMikraPage from "../views/Library/ChneiMikraPage.vue";

/**
 * Le chnei mikra : un encart dans le Tanakh qui mène à sa page, et sur cette
 * page le feuilletage des semaines, dans l'URL, pour que le bouton
 * « précédent » du navigateur défasse un feuilletage.
 */

/** Mercredi 4 février 2026 : la semaine de Yitro (Chabbat 7 février). */
const WEDNESDAY = new Date(2026, 1, 4, 12);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WEDNESDAY);
});

afterEach(() => vi.useRealTimers());

function mount(component: unknown) {
  const i18n = createI18n({ legacy: false, locale: "fr", messages: { fr } });
  const router: Router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/bibliotheque/chnei-mikra", name: "chnei-mikra", component: { render: () => null } },
      { path: "/bibliotheque/:corpus", component: { render: () => null } },
    ],
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const app = createApp({ render: () => h(component as never) });
  app.use(i18n);
  app.use(router);
  app.mount(host);

  const text = () => (host.textContent ?? "").replace(/\s+/g, " ").trim();
  const button = (label: string) =>
    [...host.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label)!;
  // Un clic sur une flèche pousse une nouvelle URL : on laisse le routeur
  // traverser ses gardes (une tâche complète) avant de relire la page.
  const click = async (el: Element) => {
    // The clock is frozen here, and Vue drops an event that reaches a second
    // listener at the very instant that listener was attached: a row that is
    // swiped has two (the swipe's, then the ring's). Time moves on first.
    vi.advanceTimersByTime(1);
    el.dispatchEvent(new MouseEvent("click"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await nextTick();
  };
  return { host, router, text, button, click };
}

describe("ChneiMikraBanner", () => {
  it("annonce la paracha de la semaine et mène à sa page", async () => {
    const banner = mount(ChneiMikraBanner);
    await banner.router.push("/bibliotheque/tanakh");
    await banner.router.isReady();
    await nextTick();

    expect(banner.text()).toContain("Chnei mikra");
    expect(banner.text()).toContain("Paracha de la semaine : Yitro");
    // Un lien, rien de plus : le texte se lit sur sa page.
    const link = banner.host.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/bibliotheque/chnei-mikra");
    expect(banner.host.querySelectorAll("button").length).toBe(0);
  });
});

describe("ChneiMikraPage", () => {
  it("ouvre sur la paracha de la semaine", async () => {
    const page = mount(ChneiMikraPage);
    await page.router.push("/bibliotheque/chnei-mikra");
    await page.router.isReady();
    await nextTick();

    expect(page.text()).toContain("Yitro");
    expect(page.text()).toContain("Lue Chabbat 7 février");
    expect(page.text()).not.toContain("Revenir à la paracha de cette semaine");
  });

  it("feuillette les semaines par l'URL", async () => {
    const page = mount(ChneiMikraPage);
    await page.router.push("/bibliotheque/chnei-mikra");
    await page.router.isReady();
    await nextTick();

    await page.click(page.button("Paracha suivante"));
    expect(page.router.currentRoute.value.query.semaine).toBe("2026-02-14");
    expect(page.text()).toContain("Mishpatim");
    expect(page.text()).toContain("Revenir à la paracha de cette semaine");

    await page.click(page.button("Paracha précédente"));
    await page.click(page.button("Paracha précédente"));
    expect(page.text()).toContain("Beshalach");
    expect(page.router.currentRoute.value.query.semaine).toBe("2026-01-31");

    // Le retour laisse l'URL propre : la semaine en cours est le défaut.
    const back = [...page.host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Revenir à la paracha de cette semaine"),
    )!;
    await page.click(back);
    expect(page.router.currentRoute.value.query.semaine).toBeUndefined();
    expect(page.text()).toContain("Yitro");
  });

  it("ouvre directement la semaine demandée dans l'URL", async () => {
    const page = mount(ChneiMikraPage);
    await page.router.push("/bibliotheque/chnei-mikra?semaine=2026-03-07");
    await page.router.isReady();
    await nextTick();

    expect(page.text()).toContain("Ki Tisa");
    expect(page.text()).toContain("Revenir à la paracha de cette semaine");
  });

  it("ouvre Vezot Haberakha, datée de Simhat Torah", async () => {
    // Elle n'a pas de Chabbat : le feuilletage la range sur celui d'avant
    // Simhat Torah (Chemini Atseret, 3 octobre 2026), et la page donne le
    // jour où on la lit.
    const page = mount(ChneiMikraPage);
    await page.router.push("/bibliotheque/chnei-mikra?semaine=2026-10-03");
    await page.router.isReady();
    await nextTick();

    expect(page.text()).toContain("Lue à Simhat Torah, le 4 octobre");
    expect(page.text()).not.toContain("Lue Chabbat");
  });

  it("propose les options de lecture dans le menu de lecture, et les retient", async () => {
    const page = mount(ChneiMikraPage);
    await page.router.push("/bibliotheque/chnei-mikra");
    await page.router.isReady();
    await nextTick();

    // Not above the text: in the reading settings, with the other options.
    expect(page.text()).not.toContain("Chaque verset deux fois");
    const settle = async () => {
      await nextTick();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await nextTick();
    };
    page.host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!.click();
    await settle();
    // The menu lists the week's aliyot, to go to the seventh without
    // scrolling through the first six; the settings are one button away.
    const landmarks = [...page.host.querySelectorAll(".section-item .section-name")].map((el) =>
      el.textContent?.trim(),
    );
    expect(landmarks).toHaveLength(7);
    expect(landmarks[0]).toBe("1re montée");
    expect(landmarks[6]).toBe("7e montée");
    page.host.querySelector<HTMLButtonElement>(`button[aria-label="Réglages de lecture"]`)?.click();
    await settle();
    const toggleOf = (label: string) =>
      [...page.host.querySelectorAll<HTMLElement>(".setting-row")]
        .find((row) => row.textContent?.includes(label))!
        .querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const toggles = [toggleOf("Chaque verset deux fois"), toggleOf("Commentaire de Rachi")];
    // Écrire le verset deux fois est la pratique même du chnei mikra : actif
    // par défaut. Rachi est un accompagnement : à activer soi-même.
    expect(toggles[0].checked).toBe(true);
    expect(toggles[1].checked).toBe(false);

    toggles[1].click();
    await nextTick();
    expect(JSON.parse(localStorage.getItem("pj-chnei-mikra-options")!)).toEqual({
      doubleVerses: true,
      withRashi: true,
    });

    // L'état par défaut est rendu aux tests suivants : le réglage est partagé.
    toggles[1].click();
    await nextTick();
    expect(JSON.parse(localStorage.getItem("pj-chnei-mikra-options")!)).toEqual({
      doubleVerses: true,
      withRashi: false,
    });
  });

  it("dit sous le nom de la paracha les montées lues, et les coche depuis ce nom", async () => {
    const page = mount(ChneiMikraPage);
    await page.router.push("/bibliotheque/chnei-mikra");
    await page.router.isReady();
    await nextTick();

    // Seven dots, one per aliyah, none lit at the start of the week.
    const dots = () => [...page.host.querySelectorAll(".aliya-dot")];
    expect(dots()).toHaveLength(7);
    expect(dots().filter((d) => d.classList.contains("is-done"))).toHaveLength(0);
    expect(page.text()).toContain("Montées lues : 0 sur 7");

    // The name opens the week's aliyot (the sheet goes to the body).
    await page.click(page.host.querySelector(".parasha-name")!);
    const rows = () => [...document.body.querySelectorAll<HTMLElement>(".aliya-row")];
    expect(rows()).toHaveLength(7);
    expect(rows()[2].textContent).toContain("3e montée");

    // Ticking the third aliyah lights the third dot. A row is swiped or
    // touched (SwipeRow); the ring at its end is its checkbox.
    const ring = (row: HTMLElement) => row.querySelector<HTMLElement>('[role="checkbox"]')!;
    await page.click(ring(rows()[2]));
    expect(ring(rows()[2]).getAttribute("aria-checked")).toBe("true");
    expect(dots().map((d) => d.classList.contains("is-done"))).toEqual([
      false,
      false,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(page.text()).toContain("Montées lues : 1 sur 7");

    // The week's state is shared: unticked for the following tests, this
    // time by touching the row itself.
    await page.click(rows()[2].querySelector<HTMLElement>(".swipe-row-body")!);
    expect(dots().filter((d) => d.classList.contains("is-done"))).toHaveLength(0);
  });

  it("retombe sur la semaine en cours quand l'URL ne vaut rien", async () => {
    // Lien tronqué, ou Chabbat de fête sans paracha ordinaire : une page utile
    // vaut mieux qu'une erreur.
    for (const asked of ["n-importe-quoi", "2026-09-26"]) {
      const page = mount(ChneiMikraPage);
      await page.router.push(`/bibliotheque/chnei-mikra?semaine=${asked}`);
      await page.router.isReady();
      await nextTick();
      expect(page.text()).toContain("Yitro");
    }
  });
});
