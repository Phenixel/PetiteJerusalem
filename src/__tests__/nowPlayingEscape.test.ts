import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";

/**
 * Escape on the share window, opened above the full screen player: the window
 * closes and the player stays. The window takes the key first, and the player
 * then saw no window open and closed as well.
 */

vi.mock("../services/chiourService", () => ({
  chiourService: { getChiourBySlug: vi.fn().mockResolvedValue(null) },
}));
vi.mock("../services/analyticsService", () => ({ analyticsService: { capture: vi.fn() } }));

import fr from "../locales/fr";
import NowPlayingSheet from "../components/chiourim/NowPlayingSheet.vue";
import { useAudioPlayer } from "../composables/useAudioPlayer";

let app: App | null = null;
let host: HTMLElement;

beforeEach(() => {
  // No motion: jsdom cannot animate.
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduce"),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  for (const method of ["play", "pause", "load"] as const) {
    vi.spyOn(HTMLMediaElement.prototype, method).mockImplementation(() => Promise.resolve());
  }
});

afterEach(() => {
  useAudioPlayer().close();
  app?.unmount();
  host?.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const settle = async () => {
  for (let i = 0; i < 10; i++) await nextTick();
};
const dialog = () => document.querySelector<HTMLElement>('[aria-labelledby^="modal-title"]');
const escapeFrom = (target: EventTarget) =>
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
  );

it.each([
  ["inside the window", () => dialog()!.querySelector("button")!],
  ["left on the page", () => document.body],
])("closes the share window alone, the keyboard %s", async (_where, target) => {
  const player = useAudioPlayer();
  player.playQueue(
    [{ src: "https://example.test/1.mp3", title: "Cours", slug: "cours" }],
    0,
    "serie",
  );
  player.openSheet();
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:rest(.*)", component: { render: () => null } }],
  });
  host = document.createElement("div");
  document.body.appendChild(host);
  app = createApp({ render: () => h(NowPlayingSheet) });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.use(router);
  app.mount(host);
  await settle();

  host.querySelector<HTMLElement>(`[aria-label="${fr.common.share}"]`)!.click();
  await settle();
  expect(dialog()).not.toBeNull();

  escapeFrom(target());
  await settle();
  expect(player.sheetOpen.value).toBe(true);
  await vi.waitFor(() => expect(dialog()).toBeNull());

  escapeFrom(document.body);
  expect(player.sheetOpen.value).toBe(false);
});
