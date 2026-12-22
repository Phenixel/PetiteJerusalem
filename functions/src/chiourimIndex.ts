/**
 * The catalog of lessons in one file, for whoever only lists them.
 *
 * Every list of the app read the whole `chiourim` collection: 2,104
 * documents and 4.6 MB of JSON as of December 2026, and one billed read per
 * lesson and per visitor. Two light files derived from one snapshot replace
 * it (chiourimIndexStore.ts builds and keeps the snapshot):
 *
 * - `/chiourim/index.json`: what a row, a series, a filter and the player
 *   need, about 70 kB compressed;
 * - `/chiourim/descriptions.json`: the descriptions, which only the search
 *   reads, on its first use.
 *
 * Rows are arrays, not objects, and names repeated on hundreds of lessons
 * (author, series, topics) are numbers into a table. Pure module, read back
 * by src/services/chiourimIndex.ts: `INDEX_VERSION` moves with any change of
 * shape a released app could not read.
 */
import type { Catalog, CatalogChiour } from "./chiourimSeo";

export const INDEX_VERSION = 1;

/** One lesson: keep in step with src/services/chiourimIndex.ts. */
export type IndexRow = [
  slug: string,
  name: string,
  /** Into `auteurs`, -1 without one. */
  auteur: number,
  /** Into `series`, -1 without one. */
  serie: number,
  episode: number | null,
  duration: number | null,
  categories: number[],
  texteId: number | null,
  texteChapitre: number | null,
  /** Put online, in seconds. */
  addedAt: number | null,
  /** The extension of `<audio><slug>/audio.<ext>`, a whole address, or "". */
  media: string,
  niveau: string | null,
];

export type ChiourimIndex = {
  v: number;
  builtAt: number;
  /** What precedes the slug in the address of an audio. */
  audio: string;
  auteurs: [name: string, id: string | null][];
  series: [id: string, name: string, auteurId: string, description: string][];
  categories: string[];
  chiourim: IndexRow[];
};

export type ChiourimDescriptions = {
  v: number;
  builtAt: number;
  descriptions: Record<string, string>;
};

/** `https://…/o/chiourim%2F` of a lesson's audio, when it sits where it should. */
function audioParts(chiour: CatalogChiour): { base: string; ext: string } | null {
  const url = chiour.mediaUrl ?? "";
  const tail = `chiourim%2F${encodeURIComponent(chiour.slug)}%2Faudio.`;
  const at = url.indexOf(`/o/${tail}`);
  if (at === -1) return null;
  const ext = /^([a-z0-9]{2,4})\?alt=media(&|$)/.exec(url.slice(at + 3 + tail.length))?.[1];
  return ext ? { base: `${url.slice(0, at)}/o/chiourim%2F`, ext } : null;
}

/** A table of distinct values, and the place of each. */
function table<T>(key: (value: T) => string) {
  const values: T[] = [];
  const places = new Map<string, number>();
  return {
    values,
    place(value: T): number {
      const k = key(value);
      let at = places.get(k);
      if (at === undefined) {
        at = values.push(value) - 1;
        places.set(k, at);
      }
      return at;
    },
  };
}

export function buildIndex(catalog: Catalog, builtAt: number): ChiourimIndex {
  const auteurs = table<[string, string | null]>(([name, id]) => `${id ?? ""}\n${name}`);
  const categories = table<string>((c) => c);
  const series = [...catalog.series.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const seriePlace = new Map(series.map((s, i) => [s.id, i]));

  // The address most lessons share; the others keep theirs whole.
  const bases = new Map<string, number>();
  const media = new Map<CatalogChiour, { base: string; ext: string } | null>();
  for (const c of catalog.chiourim) {
    const parts = audioParts(c);
    media.set(c, parts);
    if (parts) bases.set(parts.base, (bases.get(parts.base) ?? 0) + 1);
  }
  const audio = [...bases].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";

  const french = new Intl.Collator("fr");
  const chiourim = [...catalog.chiourim]
    .sort((a, b) => french.compare(a.name, b.name))
    .map((c): IndexRow => {
      const parts = media.get(c);
      return [
        c.slug,
        c.name,
        c.auteur ? auteurs.place([c.auteur, c.auteurId ?? null]) : -1,
        c.serieId ? (seriePlace.get(c.serieId) ?? -1) : -1,
        c.episode,
        c.duration,
        c.categories.map((cat) => categories.place(cat)),
        c.texteId,
        c.texteChapitre,
        c.createdAt ? Math.floor(c.createdAt.getTime() / 1000) : null,
        parts && parts.base === audio ? parts.ext : (c.mediaUrl ?? ""),
        c.niveau ?? null,
      ];
    });

  return {
    v: INDEX_VERSION,
    builtAt,
    audio,
    auteurs: auteurs.values,
    series: series.map((s) => [s.id, s.name, s.auteurId ?? "", s.description]),
    categories: categories.values,
    chiourim,
  };
}

export function buildDescriptions(catalog: Catalog, builtAt: number): ChiourimDescriptions {
  return {
    v: INDEX_VERSION,
    builtAt,
    descriptions: Object.fromEntries(
      catalog.chiourim.filter((c) => c.description).map((c) => [c.slug, c.description]),
    ),
  };
}

// ---- The snapshot, as stored ----------------------------------------------

type StoredChiour = Omit<CatalogChiour, "createdAt" | "updatedAt"> & {
  createdAt: number | null;
  updatedAt: number | null;
};

export type StoredCatalog = {
  v: number;
  builtAt: number;
  chiourim: StoredChiour[];
  series: {
    id: string;
    name: string;
    description: string;
    auteurId?: string;
    updatedAt: number | null;
  }[];
  auteurs: { name: string; bio: string }[];
};

const millis = (date: Date | null) => date?.getTime() ?? null;
const date = (value: number | null) => (value === null ? null : new Date(value));

export function storeCatalog(catalog: Catalog, builtAt: number): string {
  const stored: StoredCatalog = {
    v: INDEX_VERSION,
    builtAt,
    chiourim: catalog.chiourim.map((c) => ({
      ...c,
      createdAt: millis(c.createdAt),
      updatedAt: millis(c.updatedAt),
    })),
    series: [...catalog.series.values()].map((s) => ({ ...s, updatedAt: millis(s.updatedAt) })),
    auteurs: [...catalog.auteurs.values()],
  };
  return JSON.stringify(stored);
}

/** The stored catalog, or null when it is not one this code can read. */
export function readCatalog(json: string): { catalog: Catalog; builtAt: number } | null {
  let stored: StoredCatalog;
  try {
    stored = JSON.parse(json) as StoredCatalog;
  } catch {
    return null;
  }
  if (stored?.v !== INDEX_VERSION || !Array.isArray(stored.chiourim)) return null;
  return {
    builtAt: stored.builtAt,
    catalog: {
      chiourim: stored.chiourim.map((c) => ({
        ...c,
        createdAt: date(c.createdAt),
        updatedAt: date(c.updatedAt),
      })),
      series: new Map(stored.series.map((s) => [s.id, { ...s, updatedAt: date(s.updatedAt) }])),
      auteurs: new Map(stored.auteurs.map((a) => [a.name, a])),
    },
  };
}
