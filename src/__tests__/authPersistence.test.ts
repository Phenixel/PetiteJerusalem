// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Sur le site, Firebase Auth garde le compte d'abord dans localStorage. La
 * persistance IndexedDB (celle de getAuth) sondait sa base toutes les 800 ms
 * sur toutes les pages, tant que l'onglet restait ouvert. IndexedDB reste dans
 * la liste : un compte qu'une version précédente y a laissé est retrouvé et
 * déplacé (vérifié de bout en bout par e2e/firebase/auth.spec.ts, « un compte
 * gardé dans IndexedDB par une version précédente reste connecté »).
 */
describe("la persistance de Firebase Auth sur le site", () => {
  const core = readFileSync("src/firebase/core.ts", "utf8");

  it("met localStorage en tête, IndexedDB ensuite", () => {
    expect(core).toMatch(
      /persistence:\s*\[\s*browserLocalPersistence,\s*indexedDBLocalPersistence,\s*browserSessionPersistence,?\s*\]/,
    );
  });

  it("keeps a popup resolver (Google sign-in on the site), the one that waits to be asked", () => {
    expect(core).toContain("onDemandPopup(browserPopupRedirectResolver)");
    expect(core).toContain("popupRedirectResolver: popup.resolver");
  });

  it("keeps IndexedDB in the native app, without its polling and without a popup", () => {
    expect(core).toMatch(
      /isNativeApp\s*\? \{ persistence: withoutPolling\(indexedDBLocalPersistence\) \}/,
    );
  });

  it("the pages with a popup button get it ready, and only them", () => {
    const main = readFileSync("src/main.ts", "utf8");
    expect(main).toMatch(/to\.name === "login" \|\| to\.name === "profile"\) preloadAuthPopup\(\)/);
  });
});
