import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, type App, type Component } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import fr from "../locales/fr";

vi.mock("../services/authService", () => ({
  authService: { onAuthChanged: (cb: (user: null) => void) => (cb(null), () => {}) },
}));
vi.mock("../services/analyticsService", () => ({ analyticsService: { capture: vi.fn() } }));

import NavbarComponents from "../components/NavbarComponents.vue";
import SiteFooter from "../components/SiteFooter.vue";

const blank = { template: "<div />" };

let app: App | null = null;
let host: HTMLElement;
function draw(component: Component, props: Record<string, unknown> = {}): void {
  host = document.createElement("div");
  document.body.append(host);
  app = createApp(component, props);
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.use(
    createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: "/", name: "home", component: blank },
        { path: "/:rest(.*)", component: blank },
      ],
    }),
  );
  app.mount(host);
}
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.replaceChildren();
});

describe("the menu of the site on a phone", () => {
  beforeEach(() => draw(NavbarComponents));
  const button = () => host.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!;
  const panel = () => document.querySelector<HTMLElement>('nav[role="dialog"]');
  async function openMenu(): Promise<void> {
    button().focus();
    button().click();
    await nextTick();
    await nextTick();
  }

  it("is a window: it has its cross, and keeps the keyboard", async () => {
    await openMenu();
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(panel()!.contains(document.activeElement)).toBe(true);

    panel()!.querySelector<HTMLElement>('button[aria-label="Fermer"]')!.click();
    await nextTick();
    expect(button().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button());
  });

  it("closes on Escape", async () => {
    await openMenu();
    panel()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await nextTick();
    expect(button().getAttribute("aria-expanded")).toBe("false");
  });

  it("closes its list of languages first, and stays", async () => {
    await openMenu();
    const languages = panel()!.querySelector<HTMLButtonElement>(".language-selector button")!;
    languages.click();
    await nextTick();
    const escape = () =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    panel()!.querySelectorAll<HTMLElement>(".language-selector button")[1].focus();
    escape();
    await nextTick();
    expect(languages.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(languages);
    expect(button().getAttribute("aria-expanded")).toBe("true");
    escape();
    await nextTick();
    expect(button().getAttribute("aria-expanded")).toBe("false");
  });

  it("opens on the side where the line starts", async () => {
    await openMenu();
    expect(panel()!.classList).toContain("start-0");
    expect(panel()!.classList).not.toContain("left-0");
  });
});

describe("the footer of the site", () => {
  const stores = () =>
    host.querySelectorAll('a[href*="apps.apple.com"], a[href*="play.google.com"]').length;

  it("offers the app", () => {
    draw(SiteFooter);
    expect(stores()).toBe(2);
  });

  it("does not offer it a second time under a page that ends on it", () => {
    draw(SiteFooter, { appOfferedAbove: true });
    expect(stores()).toBe(0);
  });

  it("is drawn once on the home page of every language", () => {
    // The home page draws its own footer. The frame compared the route with
    // « home » alone: /en and /he had two.
    const frame = readFileSync("src/App.vue", "utf8");
    expect(frame).toContain(
      "const isHome = computed(() => isHomeRouteName(pageRoute.value.name));",
    );
  });
});
