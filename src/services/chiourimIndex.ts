import type { Chiour } from "../models/models";
import type { Serie } from "./serieService";

/**
 * Reading the light catalog the site publishes (`/chiourim/index.json` and
 * `/chiourim/descriptions.json`), written by functions/src/chiourimIndex.ts:
 * the shape is described there, and the two are checked against each other in
 * src/__tests__/chiourimIndex.test.ts.
 *
 * Pure module. Anything it does not recognise gives null, and the caller goes
 * back to Firestore: a server older than the app answers these addresses with
 * a page.
 */

const INDEX_VERSION = 1;

type Row = [
  slug: string,
  name: string,
  auteur: number,
  serie: number,
  episode: number | null,
  duration: number | null,
  categories: number[],
  texteId: number | null,
  texteChapitre: number | null,
  addedAt: number | null,
  media: string,
  niveau: string | null,
];

type IndexFile = {
  v: number;
  audio: string;
  auteurs: [name: string, id: string | null][];
  series: [id: string, name: string, auteurId: string, description: string][];
  categories: string[];
  chiourim: Row[];
};

export interface LightCatalog {
  /** In French order; `description` is null, see `parseDescriptions`. */
  chiourim: Chiour[];
  series: Serie[];
}

function mediaOf(audio: string, slug: string, media: string): string {
  // An address kept whole has a scheme, an extension has none.
  if (!media || media.includes(":")) return media;
  return `${audio}${encodeURIComponent(slug)}%2Faudio.${media}?alt=media`;
}

export function parseIndex(data: unknown): LightCatalog | null {
  try {
    return readIndex(data);
  } catch {
    // A row that is not one: the whole file is in doubt.
    return null;
  }
}

function readIndex(data: unknown): LightCatalog | null {
  const file = data as Partial<IndexFile> | null;
  if (file?.v !== INDEX_VERSION || typeof file.audio !== "string") return null;
  const { audio, auteurs, series, categories, chiourim } = file;
  if (![auteurs, series, categories, chiourim].every(Array.isArray)) return null;
  // No lesson at all is a file that went wrong, not a catalog.
  if (!chiourim!.length) return null;
  return {
    chiourim: chiourim!.map((row): Chiour => {
      const [auteur, auteurId] = auteurs![row[2]] ?? [null, null];
      return {
        slug: row[0],
        name: row[1],
        description: null,
        auteur,
        auteurId,
        serieId: series![row[3]]?.[0] ?? null,
        episode: row[4],
        duration: row[5] && row[5] > 0 ? row[5] : null,
        categories: row[6].map((at) => categories![at]),
        texteId: row[7],
        texteChapitre: row[7] === null ? null : row[8],
        addedAt: row[9] === null ? null : row[9] * 1000,
        mediaUrl: mediaOf(audio, row[0], row[10]),
        niveau: row[11],
      };
    }),
    series: series!.map(([id, name, auteurId, description]) => ({
      id,
      slug: id,
      name,
      auteurId,
      description,
    })),
  };
}

/** The descriptions by slug: a lesson without one is not in it. */
export function parseDescriptions(data: unknown): Map<string, string> | null {
  const file = data as { v?: number; descriptions?: Record<string, string> } | null;
  if (file?.v !== INDEX_VERSION || !file.descriptions) return null;
  return new Map(Object.entries(file.descriptions));
}
