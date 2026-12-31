import { describe, expect, it } from "vitest";
import {
  CHUNK_RELOAD_PARAM,
  chunkNameFrom,
  hrefWithoutReloadParam,
  isChunkLoadError,
  reloadUrlFor,
} from "../config/chunkErrors";

/**
 * Détection d'un chunk hashé disparu après un déploiement. Les messages testés
 * sont ceux des navigateurs (Chrome, Firefox, Safari), pas notre rédaction :
 * c'est d'eux que dépend le rechargement qui répare la page.
 */

const FETCH_FAILED =
  "Failed to fetch dynamically imported module: https://petite-jerusalem.fr/assets/ShareReading-CqA1b2c3.js";
const FIREFOX_LOADING = "error loading dynamically imported module";
const SAFARI_IMPORT = "Importing a module script failed.";
// Réellement observé le 24/09/2026 sur Safari iOS 18.7, sur une page de
// session partagée : la réécriture SPA avait renvoyé app.html à la place du
// chunk demandé.
const SAFARI_MIME = "'text/html' is not a valid JavaScript MIME type.";
const CHROME_MIME =
  'Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "text/html".';
const FIREFOX_MIME =
  "Loading module from “https://petite-jerusalem.fr/assets/index-Ab12Cd34.js” was blocked because of a disallowed MIME type (“text/html”).";
// Vite's own wording, when it is the stylesheet of the chunk and not the
// module that cannot be loaded. Observed on 13/12/2026 on Mobile Safari
// (iOS 18.7, v4.1.0) on /bibliotheque/tehilim/20, a few minutes after the
// evening's releases: the chiourim block of the reader stayed away. The path
// has no origin, unlike the browsers' messages.
const VITE_CSS_PRELOAD = "Unable to preload CSS for /assets/ChiourTrackRow-CcrlupWu.css";

describe("isChunkLoadError", () => {
  it("reconnaît le module jugé introuvable", () => {
    expect(isChunkLoadError(new Error(FETCH_FAILED))).toBe(true);
    expect(isChunkLoadError(new Error(FIREFOX_LOADING))).toBe(true);
    expect(isChunkLoadError(new Error(SAFARI_IMPORT))).toBe(true);
  });

  it("reconnaît le module reçu avec le type MIME du HTML", () => {
    expect(isChunkLoadError(new TypeError(SAFARI_MIME))).toBe(true);
    expect(isChunkLoadError(new TypeError(CHROME_MIME))).toBe(true);
    expect(isChunkLoadError(new Error(FIREFOX_MIME))).toBe(true);
  });

  it("recognises the stylesheet of the chunk that Vite could not preload", () => {
    expect(isChunkLoadError(new Error(VITE_CSS_PRELOAD))).toBe(true);
  });

  it("accepte une erreur qui n'en est pas une, sans casser", () => {
    expect(isChunkLoadError(SAFARI_MIME)).toBe(true);
    expect(isChunkLoadError(undefined)).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it("laisse passer les erreurs applicatives", () => {
    expect(isChunkLoadError(new TypeError("undefined is not a function"))).toBe(false);
    expect(isChunkLoadError(new Error("Firebase: Error (auth/network-request-failed)."))).toBe(
      false,
    );
    // Un texte qui parle de type MIME sans être un module refusé.
    expect(isChunkLoadError(new Error("Le fichier envoyé a un type MIME inattendu"))).toBe(false);
  });
});

describe("chunkNameFrom", () => {
  it("retient le fichier cité par le message", () => {
    expect(chunkNameFrom(new Error(FETCH_FAILED))).toBe("ShareReading-CqA1b2c3.js");
  });

  it("keeps the stylesheet quoted by a path, with no origin", () => {
    expect(chunkNameFrom(new Error(VITE_CSS_PRELOAD))).toBe("ChiourTrackRow-CcrlupWu.css");
  });

  it("renvoie null quand le message n'en cite aucun", () => {
    expect(chunkNameFrom(new TypeError(SAFARI_MIME))).toBe(null);
    expect(chunkNameFrom(new Error(SAFARI_IMPORT))).toBe(null);
  });
});

/**
 * The reload that repairs the page has to get past the caches that keep whole
 * documents. The pages built by the `socialPreview` function are kept by the
 * CDN (`s-maxage`, firebase.json): on 27/12/2026 one of them failed again 20 s
 * after its reload, because the reload was answered from the copy that named
 * the chunks a release had just deleted.
 */
const SHARED_PAGE =
  "https://petite-jerusalem.fr/share-reading/session/refouah-chelema-rina-haya-bat-clemence-rosette-ruth";

describe("reloadUrlFor", () => {
  it("adds a parameter no stored copy answers", () => {
    expect(reloadUrlFor(SHARED_PAGE, 1767139100000)).toBe(
      `${SHARED_PAGE}?${CHUNK_RELOAD_PARAM}=1767139100000`,
    );
  });

  it("keeps the parameters and the hash the page was opened with", () => {
    const url = reloadUrlFor("https://petite-jerusalem.fr/lire/41/2?verset=3#ligne-12", 7);
    expect(url).toBe(
      `https://petite-jerusalem.fr/lire/41/2?verset=3&${CHUNK_RELOAD_PARAM}=7#ligne-12`,
    );
  });

  it("does not pile the parameter up when the reloaded page fails again", () => {
    const once = reloadUrlFor(SHARED_PAGE, 1)!;
    expect(reloadUrlFor(once, 2)).toBe(`${SHARED_PAGE}?${CHUNK_RELOAD_PARAM}=2`);
  });

  it("carries the other parameters over exactly as they were written", () => {
    // URLSearchParams would give a space back as `+`, which the router then
    // reads as a plus: the query is carried over, not read and written again.
    expect(reloadUrlFor("https://petite-jerusalem.fr/lire/41/2?nom=Rina%20Haya&v=3", 1)).toBe(
      `https://petite-jerusalem.fr/lire/41/2?nom=Rina%20Haya&v=3&${CHUNK_RELOAD_PARAM}=1`,
    );
  });

  it("serves the addresses of the native apps as well", () => {
    expect(reloadUrlFor("app://android/bibliotheque/halakha?livre=choulhan-aroukh", 5)).toContain(
      `${CHUNK_RELOAD_PARAM}=5`,
    );
  });

  it("gives null on an address it cannot read, so the caller reloads plainly", () => {
    expect(reloadUrlFor("/share-reading/session/abc", 1)).toBe(null);
  });
});

describe("hrefWithoutReloadParam", () => {
  it("takes the parameter back off, and nothing else", () => {
    expect(
      hrefWithoutReloadParam(
        `https://petite-jerusalem.fr/lire/41/2?verset=3&${CHUNK_RELOAD_PARAM}=7#l12`,
      ),
    ).toBe("https://petite-jerusalem.fr/lire/41/2?verset=3#l12");
  });

  it("leaves the question mark behind when it was the only parameter", () => {
    expect(hrefWithoutReloadParam(`${SHARED_PAGE}?${CHUNK_RELOAD_PARAM}=1767139100000`)).toBe(
      SHARED_PAGE,
    );
  });

  it("gives the other parameters back exactly as they were written", () => {
    expect(
      hrefWithoutReloadParam(
        `https://petite-jerusalem.fr/lire/41/2?nom=Rina%20Haya&${CHUNK_RELOAD_PARAM}=1&v=3`,
      ),
    ).toBe("https://petite-jerusalem.fr/lire/41/2?nom=Rina%20Haya&v=3");
  });

  it("says null when the address carries none: the ordinary visit rewrites nothing", () => {
    expect(hrefWithoutReloadParam(SHARED_PAGE)).toBe(null);
    expect(hrefWithoutReloadParam(`${SHARED_PAGE}?utm_source=whatsapp`)).toBe(null);
    expect(hrefWithoutReloadParam("pas une adresse")).toBe(null);
  });
});
