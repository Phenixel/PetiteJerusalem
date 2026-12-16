import { describe, expect, it, vi } from "vitest";
import { statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import offlineCompanionsJson from "../datas/offlineCompanions.json";

/**
 * Les poids annoncés par corpus (offlineCorpora) servent à prévenir avant de
 * lancer un téléchargement : l'introduction de première ouverture les affiche
 * en face de chaque case à cocher, et c'est sur eux qu'on décide d'emporter le
 * Talmud ou non sur un forfait mobile.
 *
 * Ce sont des ordres de grandeur, mais ils doivent rester vrais : les corpus
 * grossissent au fil des ajouts, et une estimation figée finirait par annoncer
 * 3 Mo pour 8. Ce test les confronte aux fichiers réellement servis.
 */

// Le stockage hors ligne parle au système de fichiers de l'appareil : ici, on
// ne veut que le catalogue et ses tailles.
vi.mock("../services/offlineTextStore", () => ({
  downloadManifest: { value: { files: {} } },
  ensureManifestLoaded: () => Promise.resolve(),
  isDownloaded: () => false,
  isDownloadCurrent: () => false,
  readableNow: () => true,
  downloadFile: vi.fn(),
  removeFile: vi.fn(),
  outdatedDownloads: () => Promise.resolve([]),
}));

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "public");

const companions = offlineCompanionsJson as Record<
  string,
  { files: Record<string, number>; translations: Record<string, Record<string, number>> }
>;

function sizeOf(webPath: string): number {
  return statSync(join(publicDir, webPath)).size;
}

/** What downloading a book puts on the device, measured on public/texts. */
function bookWeight(path: string): number {
  const found = companions[path];
  if (!found) return sizeOf(path);
  const commentaries = Object.keys(found.files).reduce((sum, file) => sum + sizeOf(file), 0);
  const byLang: Record<string, number> = {};
  for (const [file, langs] of Object.entries(found.translations)) {
    for (const lang of Object.keys(langs)) {
      byLang[lang] =
        (byLang[lang] ?? 0) + sizeOf(file.replace(/^\/texts\//, `/texts/traductions/${lang}/`));
    }
  }
  return sizeOf(path) + commentaries + Math.max(0, ...Object.values(byLang));
}

/** Marge acceptée entre l'estimation et les fichiers servis. */
const TOLERANCE = 0.2;

describe("poids annoncés des corpus téléchargeables", () => {
  it("reste proche de ce que pèsent vraiment les fichiers de public/texts", async () => {
    const { downloadableBooksOfCorpus, offlineCorpora } = await import(
      "../services/offlineLibraryService"
    );
    expect(offlineCorpora.length).toBeGreaterThan(0);

    const drifted: string[] = [];
    for (const corpus of offlineCorpora) {
      // Seul compte ce qui se télécharge : un livre embarqué dans l'app (les
      // Tehilim, le Sidour) n'a rien à peser.
      const books = downloadableBooksOfCorpus(corpus);
      if (books.length === 0) {
        if (corpus.approxBytes !== 0) {
          drifted.push(`${corpus.key} : tout est embarqué, annoncer 0 octet`);
        }
        continue;
      }
      // A book comes with its commentaries and one translation (the heavier
      // of the two: the estimate warns, it does not reassure).
      const real = books.reduce((sum, book) => sum + bookWeight(book.path), 0);
      const drift = Math.abs(corpus.approxBytes - real) / real;
      if (drift > TOLERANCE) {
        drifted.push(
          `${corpus.key} : annoncé ${corpus.approxBytes} octets, mesuré ${real} (${Math.round(drift * 100)} % d'écart)`,
        );
      }
    }

    expect(drifted, "Mettre à jour CORPUS_META dans offlineLibraryService").toEqual([]);
  });

  it("couvre tous les corpus du catalogue", async () => {
    const { offlineBooks, offlineCorpora } = await import("../services/offlineLibraryService");
    const listed = new Set(offlineCorpora.map((corpus) => corpus.key));
    const missing = [...new Set(offlineBooks.map((book) => book.corpus))].filter(
      (corpus) => !listed.has(corpus),
    );
    expect(missing, "Un corpus sans poids annoncé ne serait pas proposé au téléchargement").toEqual(
      [],
    );
  });
});
