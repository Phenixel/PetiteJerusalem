import { Capacitor } from "@capacitor/core";
import { APP_SITE_URL } from "../config/environment";
import { cached } from "./cached";
import { parseDescriptions, parseIndex, type LightCatalog } from "./chiourimIndex";
import { readSavedFile, saveFile } from "./savedFile";

/**
 * The light catalog of lessons, shared by chiourService and serieService.
 *
 * Every list read the whole `chiourim` collection: 2,104 documents and 4.6 MB
 * for each visitor. The site now publishes the same thing in one file of
 * about 70 kB (functions/src/chiourimIndex.ts). `light()` gives null when that
 * file cannot be had, and the services go back to Firestore.
 *
 * The last one read stays on the device: offline, the lists still open.
 */

const CACHE_TTL = 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;
/** The file follows a change within minutes: until then, whoever made it reads Firestore. */
const AFTER_CHANGE_MS = 15 * 60 * 1000;

const INDEX = "/chiourim/index.json";
const DESCRIPTIONS = "/chiourim/descriptions.json";

/**
 * The app's own origin is its bundle: the file is on its site. Not in
 * development, where production's lessons would mix with the emulators'.
 */
const address = (path: string) =>
  Capacitor.isNativePlatform() && !import.meta.env.DEV ? `${APP_SITE_URL}${path}` : path;

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

async function fetchJson(path: string): Promise<unknown> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(address(path), { signal: abort.signal });
    // A server that does not know the address answers with the site's page.
    if (!response.ok || !response.headers.get("content-type")?.includes("json")) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

let changedAt = 0;
/** The catalogs read from the device, without a network. */
const copies = new WeakSet<LightCatalog>();

async function savedCatalog(): Promise<LightCatalog | null> {
  const saved = parseIndex(await readSavedFile(INDEX));
  if (saved) copies.add(saved);
  return saved;
}

const index = cached(CACHE_TTL, async (): Promise<LightCatalog | null> => {
  if (isOffline()) return savedCatalog();
  const data = await fetchJson(INDEX);
  const catalog = parseIndex(data);
  if (!catalog) return null;
  void saveFile(INDEX, data);
  return catalog;
});

const descriptions = cached(CACHE_TTL, async () =>
  parseDescriptions(await fetchJson(DESCRIPTIONS)),
);

export const chiourimCatalog = {
  async light(): Promise<LightCatalog | null> {
    if (Date.now() - changedAt < AFTER_CHANGE_MS) return null;
    if (this.isOutdatedCopy(index.peek())) index.invalidate();
    const found = await index.get();
    // Not to be had now: the next page asks again, rather than in an hour.
    if (!found) index.invalidate();
    return found;
  },

  /** The device's copy, when neither the site nor Firestore answered. */
  saved: savedCatalog,

  /** This catalog is the device's copy, and the network is back. */
  isOutdatedCopy: (catalog: LightCatalog | null) =>
    !!catalog && copies.has(catalog) && !isOffline(),

  /** What the search also reads, on its first use. */
  async descriptions(): Promise<Map<string, string> | null> {
    const found = await descriptions.get();
    if (!found) descriptions.invalidate();
    return found;
  },

  /** Something was changed from here (administration, studio). */
  changed(): void {
    changedAt = Date.now();
    index.invalidate();
    descriptions.invalidate();
  },
};
