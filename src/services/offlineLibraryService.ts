import { computed, reactive } from "vue";
import offlineCompanionsJson from "../datas/offlineCompanions.json";
import type { TextStudyJsonEntry } from "../models/models";
import { i18n } from "../i18n";
import { catalogTexts } from "./catalog";
import { pickTranslationLang, translationLangChoice } from "../composables/useTranslation";
import { resolveFilePath, translationPath } from "./textService";
import { BUNDLED_TEXT_PATHS } from "./bundledTextPaths";
import {
  backgroundDownloadAllowed,
  batchIndexWrites,
  downloadFile,
  downloadManifest,
  ensureManifestLoaded,
  isDownloaded,
  outdatedDownloads,
  removeFile,
} from "./offlineTextStore";
import { isNativeApp } from "../config/platform";

/**
 * Vue « bibliothèque » du stockage hors ligne : regroupe le catalogue
 * (`textStudies.json`) en livres téléchargeables, un livre = un fichier
 * JSON sous `/texts/**` (tous les Tehilim partagent par exemple le même
 * fichier). S'appuie sur `offlineTextStore` pour le stockage lui-même.
 */

const TALMUD_CHAPTERS_PATH = "/texts/talmud-chapters.json";

/**
 * What a book's reader opens besides its own file: its commentaries and its
 * translation, by weight (scripts/offline-companions.mjs writes the file from
 * public/texts). Downloading a book takes them along, so that the book reads
 * offline as it does online.
 */
interface BookCompanions {
  /** Weight of the book's own file. */
  bytes: number;
  /** Commentary files, by weight. */
  files: Record<string, number>;
  /** For the book's file and each commentary file: weight by language. */
  translations: Record<string, Record<string, number>>;
}

const COMPANIONS = offlineCompanionsJson as Record<string, BookCompanions>;

/** A companion file to keep on the device, with its weight. */
interface CompanionFile {
  path: string;
  bytes: number;
}

/**
 * The language the reader would show a file's translation in (see
 * pickTranslationLang), as a list of one, or none when it has none. The
 * download keeps that one: both would double the weight for a language
 * nobody reads.
 */
function readingLang(available: string[]): string[] {
  const locale = String(i18n.global.locale.value);
  const lang = pickTranslationLang(available, locale, translationLangChoice.value);
  return lang ? [lang] : [];
}

/**
 * The files that go with a book on the device: its commentaries, and the
 * translation of the book and of its commentaries in the languages `langs`
 * picks (by default the reading language). The ones the app carries in its
 * binary are left out, there is nothing to download for them.
 */
function companionFilesOf(
  book: OfflineBook,
  langs: (available: string[]) => string[] = readingLang,
): CompanionFile[] {
  const companions = COMPANIONS[book.path];
  if (!companions) return [];
  const found: CompanionFile[] = Object.entries(companions.files).map(([path, bytes]) => ({
    path,
    bytes,
  }));
  for (const [path, weights] of Object.entries(companions.translations)) {
    for (const lang of langs(Object.keys(weights))) {
      found.push({ path: translationPath(path, lang), bytes: weights[lang] ?? 0 });
    }
  }
  return found.filter((file) => !BUNDLED_TEXT_PATHS.has(file.path));
}

/** The paths that go with a book on the device (see companionFilesOf). */
export function companionPathsOf(book: OfflineBook): string[] {
  return companionFilesOf(book).map((file) => file.path);
}

/**
 * Every companion a book may have left on the device, whatever the
 * language: the reading language can change after a download, and removing
 * the book must not leave the other translation behind.
 */
function allCompanionPathsOf(book: OfflineBook): string[] {
  return companionFilesOf(book, (available) => available).map((file) => file.path);
}

export interface OfflineBook {
  /** Chemin web du fichier, clé unique du livre. */
  path: string;
  name: string;
  /** Corpus (type) : "Tehilim" | "Mishna" | "Talmud Bavli" | "Tanakh" | "Moussar" | "Halakha"… */
  corpus: string;
  /** Regroupement d'origine (seder, livre). */
  livre: string;
}

const allTexts = catalogTexts;

function buildBooks(): OfflineBook[] {
  const byPath = new Map<string, OfflineBook>();
  for (const entry of allTexts) {
    let path: string;
    try {
      path = resolveFilePath(entry);
    } catch {
      continue; // Type non supporté par le lecteur.
    }
    if (byPath.has(path)) continue;
    byPath.set(path, {
      path,
      // Les 150 psaumes partagent un seul fichier : un seul « livre » Tehilim.
      name: String(entry.type) === "Tehilim" ? "תהילים (Tehilim)" : entry.name,
      corpus: String(entry.type),
      livre: entry.livre ?? "",
    });
  }
  return [...byPath.values()];
}

export const offlineBooks: OfflineBook[] = buildBooks();

/**
 * Les corpus de la bibliothèque, dans l'ordre où elle les présente, avec de
 * quoi proposer un téléchargement d'un seul geste (introduction de première
 * ouverture) : les livres du corpus et le poids approximatif de l'ensemble.
 *
 * Les tailles sont des ordres de grandeur, mesurés sur `public/texts` : elles
 * servent à prévenir avant de lancer un gros téléchargement, pas à afficher un
 * compteur exact. Un test les tient à jour (`offlineCorpora.test.ts`), elles ne
 * peuvent donc pas dériver en silence quand les corpus grossissent.
 */
export interface OfflineCorpus {
  /** Type du catalogue, tel qu'il vit dans OfflineBook.corpus. */
  key: string;
  /** Clé de traduction du nom affiché (study.types.*). */
  labelKey: string;
  /** Livres du corpus, dans l'ordre du catalogue. */
  books: OfflineBook[];
  /**
   * Poids approximatif de ce que le corpus télécharge, en octets : ses livres
   * embarqués n'en font pas partie (0 pour les Tehilim, le Sidour et les
   * brahot, tout entiers dans l'app).
   */
  approxBytes: number;
  /** Déjà dans le binaire natif : lisible hors ligne sans rien télécharger. */
  bundled: boolean;
}

// The texts with their commentaries and one translation (see
// companionFilesOf): the Talmud's translation alone weighs more than its
// Hebrew.
const CORPUS_META: { key: string; labelKey: string; approxBytes: number }[] = [
  { key: "Tehilim", labelKey: "study.types.tehilim", approxBytes: 0 },
  { key: "Mishna", labelKey: "study.types.mishna", approxBytes: 23_400_000 },
  { key: "Talmud Bavli", labelKey: "study.types.talmud", approxBytes: 128_800_000 },
  { key: "Tanakh", labelKey: "study.types.tanakh", approxBytes: 20_400_000 },
  { key: "Moussar", labelKey: "study.types.moussar", approxBytes: 4_500_000 },
  // The Shulchan Arukh with its commentaries (it has no translation yet).
  { key: "Halakha", labelKey: "study.types.halakha", approxBytes: 71_000_000 },
  { key: "Sidour", labelKey: "study.types.sidour", approxBytes: 0 },
  { key: "Moadim", labelKey: "study.types.moadim", approxBytes: 560_000 },
  { key: "Brahot", labelKey: "study.types.brahot", approxBytes: 0 },
];

export const offlineCorpora: OfflineCorpus[] = CORPUS_META.map((meta) => {
  const books = offlineBooks.filter((book) => book.corpus === meta.key);
  return {
    ...meta,
    books,
    // Un corpus est embarqué quand aucun de ses livres n'est à télécharger
    // (les Tehilim, dont l'unique fichier voyage avec l'app).
    bundled: books.length > 0 && books.every(isBookBundled),
  };
}).filter((corpus) => corpus.books.length > 0);

/** Books of a corpus that are not yet whole on the device. */
export function missingBooksOfCorpus(corpus: OfflineCorpus): OfflineBook[] {
  return corpus.books.filter((book) => !isBookBundled(book) && !isBookDownloaded(book));
}

/** Livres d'un corpus qui se téléchargent (ceux que l'app n'embarque pas). */
export function downloadableBooksOfCorpus(corpus: OfflineCorpus): OfflineBook[] {
  return corpus.books.filter((book) => !isBookBundled(book));
}

/**
 * The approximate weight of a book to download, in bytes: its file, its
 * commentaries and its translation when they are known, otherwise its share
 * of the corpus (the corpus weight split evenly between its downloadable
 * books). An order of magnitude, like `approxBytes`: enough to say how much
 * is left before starting and to follow a batch, not an exact counter. 0 for
 * a bundled book.
 */
export function approxBytesOfBook(book: OfflineBook): number {
  if (isBookBundled(book)) return 0;
  const companions = COMPANIONS[book.path];
  if (companions) {
    return companionFilesOf(book).reduce((sum, file) => sum + file.bytes, companions.bytes);
  }
  const corpus = offlineCorpora.find((c) => c.key === book.corpus);
  if (!corpus) return 0;
  const downloadable = downloadableBooksOfCorpus(corpus).length;
  return downloadable === 0 ? 0 : corpus.approxBytes / downloadable;
}

/**
 * What is left to download of a book, in bytes: all of it, or only the
 * companions that joined it since it was downloaded.
 */
export function remainingBytesOfBook(book: OfflineBook): number {
  if (!isDownloaded(book.path)) return approxBytesOfBook(book);
  return companionFilesOf(book)
    .filter((file) => !isDownloaded(file.path))
    .reduce((sum, file) => sum + file.bytes, 0);
}

/** What is left to download of these books (see remainingBytesOfBook). */
export function remainingBytesOfBooks(books: OfflineBook[]): number {
  return books.reduce((sum, book) => sum + remainingBytesOfBook(book), 0);
}

/** What these books weigh on the device, with their companions in every language. */
export function downloadedBytesOf(books: OfflineBook[]): number {
  const files = downloadManifest.value.files;
  return books.reduce(
    (sum, book) =>
      [book.path, ...allCompanionPathsOf(book)].reduce(
        (bookSum, path) => bookSum + (files[path]?.size ?? 0),
        sum,
      ),
    0,
  );
}

/**
 * Livre embarqué dans le binaire natif : il n'y a rien à télécharger, l'app
 * l'a depuis son installation.
 */
export function isBookBundled(book: OfflineBook): boolean {
  return BUNDLED_TEXT_PATHS.has(book.path);
}

/** « 2.9 Mo », « 145 Ko » : le poids d'un téléchargement, lisible d'un coup d'œil. */
export function formatDownloadSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
  return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
}

const bookByEntryId = new Map<number | string, OfflineBook | null>();

/** Livre téléchargeable correspondant à une entrée du catalogue (memoïsé). */
export function bookForEntry(entry: TextStudyJsonEntry): OfflineBook | null {
  if (!bookByEntryId.has(entry.id)) {
    let book: OfflineBook | null = null;
    try {
      const path = resolveFilePath(entry);
      book = offlineBooks.find((b) => b.path === path) ?? null;
    } catch {
      // Type non supporté.
    }
    bookByEntryId.set(entry.id, book);
  }
  return bookByEntryId.get(entry.id) ?? null;
}

/** Chemins en cours de téléchargement (spinners de l'UI). */
export const downloadingPaths = reactive(new Set<string>());

export const totalDownloadedSize = computed(() =>
  Object.values(downloadManifest.value.files).reduce((sum, f) => sum + f.size, 0),
);

/**
 * Is the whole book on the device: its text, and what its reader opens with
 * it (commentaries, translation in the reading language)? A book downloaded
 * before its companions followed it has only its text: it reads offline
 * (isEntryAvailableOffline), but the library offers to complete it.
 */
export function isBookDownloaded(book: OfflineBook): boolean {
  return isDownloaded(book.path) && companionPathsOf(book).every((path) => isDownloaded(path));
}

/**
 * The downloaded books that have something new to fetch: a translation, a
 * commentary that did not exist when they were downloaded, or in a reading
 * language chosen since. They read offline without it.
 */
export function booksWithAdditions(books: OfflineBook[] = offlineBooks): OfflineBook[] {
  return books.filter(
    (book) => !isBookBundled(book) && isDownloaded(book.path) && !isBookDownloaded(book),
  );
}

/** The files these books lack (see booksWithAdditions). */
export function additionPathsOf(books: OfflineBook[]): string[] {
  return books.flatMap((book) => companionPathsOf(book).filter((path) => !isDownloaded(path)));
}

/**
 * Does the book hold anything on the device, even incomplete (its text
 * alone, or the translation of a language no longer read)? What « Tout
 * supprimer » removes: an incomplete book takes room too.
 */
export function isBookOnDevice(book: OfflineBook): boolean {
  return isDownloaded(book.path) || allCompanionPathsOf(book).some((path) => isDownloaded(path));
}

/** The chapters of the Talmud on their way: several guemarot ask at once. */
let chaptersComing: Promise<void> | null = null;

function downloadTalmudChapters(): Promise<void> {
  chaptersComing ??= downloadFile(TALMUD_CHAPTERS_PATH).finally(() => {
    chaptersComing = null;
  });
  return chaptersComing;
}

export async function downloadBook(book: OfflineBook): Promise<void> {
  if (downloadingPaths.has(book.path)) return;
  downloadingPaths.add(book.path);
  try {
    // Le lecteur du Talmud a besoin du découpage en chapitres.
    if (book.corpus === "Talmud Bavli" && !isDownloaded(TALMUD_CHAPTERS_PATH)) {
      await downloadTalmudChapters();
    }
    // A book downloaded before its companions keeps its text: completing it
    // only fetches what is missing (the sync refreshes what is outdated).
    if (!isDownloaded(book.path)) await downloadFile(book.path);
    for (const path of companionPathsOf(book)) {
      // Removed meanwhile (see downloadFile): nothing more to fetch.
      if (!isDownloaded(book.path)) break;
      if (!isDownloaded(path)) await downloadFile(path);
    }
    // Removed while its companions were coming: what arrived since goes too,
    // or it would stay on the device with no book to remove it with.
    if (!isDownloaded(book.path)) await removeCompanions(book);
  } finally {
    downloadingPaths.delete(book.path);
  }
}

/** The companions of a book that are on the device, in every language. */
async function removeCompanions(book: OfflineBook): Promise<void> {
  for (const path of allCompanionPathsOf(book)) {
    if (isDownloaded(path)) await removeFile(path);
  }
}

export async function removeBook(book: OfflineBook): Promise<void> {
  await removeBooks([book]);
}

/**
 * Supprime les copies locales d'un lot de livres (toute la bibliothèque ou un
 * seul corpus). Les textes restent lisibles en ligne : seul l'espace disque
 * est libéré.
 */
export async function removeBooks(books: OfflineBook[]): Promise<void> {
  for (const book of books) {
    await removeFile(book.path);
    await removeCompanions(book);
  }
  await removeOrphanTalmudChapters();
}

/**
 * Le découpage en chapitres du Talmud n'est qu'une dépendance du lecteur,
 * téléchargée avec la première guemara. Sans guemara téléchargée il n'a plus
 * de raison d'occuper de la place (ni d'apparaître dans l'espace utilisé).
 */
async function removeOrphanTalmudChapters(): Promise<void> {
  if (!isDownloaded(TALMUD_CHAPTERS_PATH)) return;
  const hasTalmud = offlineBooks.some((b) => b.corpus === "Talmud Bavli" && isDownloaded(b.path));
  if (!hasTalmud) await removeFile(TALMUD_CHAPTERS_PATH);
}

/**
 * Le livre d'une entrée est-il lisible sans connexion ? (app native : il doit
 * être téléchargé ; sur le web les textes sont servis par le site.)
 */
export function isEntryAvailableOffline(entry: TextStudyJsonEntry): boolean {
  if (!isNativeApp) return true;
  const book = bookForEntry(entry);
  // Type non lisible par le lecteur : rien à télécharger.
  if (!book) return true;
  return isBookBundled(book) || isDownloaded(book.path);
}

/** Livres à télécharger pour que ces entrées soient lisibles hors ligne (sans doublon). */
export function missingBooksForEntries(entries: TextStudyJsonEntry[]): OfflineBook[] {
  if (!isNativeApp) return [];
  const byPath = new Map<string, OfflineBook>();
  for (const entry of entries) {
    const book = bookForEntry(entry);
    if (!book || isBookBundled(book) || isDownloaded(book.path)) continue;
    byPath.set(book.path, book);
  }
  return [...byPath.values()];
}

/**
 * Télécharge une liste de livres, l'un après l'autre (les téléchargements
 * proposés à l'utilisateur : lecture quotidienne, paracha de la semaine).
 * Renvoie les livres qui n'ont pas pu être récupérés, l'appelant décide quoi
 * en dire (`onError` lui donne la cause) ; rien n'est perdu, ils restent
 * proposés au prochain passage.
 */
export async function downloadBooks(
  books: OfflineBook[],
  onError?: (error: unknown) => void,
): Promise<OfflineBook[]> {
  const failed: OfflineBook[] = [];
  await batchIndexWrites(async () => {
    for (const book of books) {
      try {
        await downloadBook(book);
      } catch (error) {
        console.warn(`Téléchargement de ${book.path} impossible:`, error);
        failed.push(book);
        onError?.(error);
      }
    }
  });
  return failed;
}

/** La synchronisation en cours, s'il y en a une (voir refreshStaleDownloads). */
let syncing: Promise<void> | null = null;

/**
 * Reprend du site les textes gardés sur l'appareil qui n'y sont plus les
 * mêmes : un format qui a changé (la paracha d'avant les montées et le
 * targoum), et surtout un texte corrigé depuis, que l'appareil servirait
 * indéfiniment dans sa version d'alors.
 *
 * Ne télécharge JAMAIS de nouveau livre : ce qui vit sur l'appareil reste ce
 * que l'utilisateur a accepté d'y mettre (voir la proposition de
 * téléchargement à l'ajout d'un texte, dans la lecture quotidienne). Un échec
 * ne coûte rien non plus : la copie en place reste lisible, et la
 * synchronisation suivante réessaiera.
 */
export function refreshStaleDownloads(): Promise<void> {
  // Trois appelants la déclenchent (le lancement, la lecture du jour, le
  // retour du réseau) et se recouvrent : deux passes hacheraient deux fois la
  // bibliothèque pour télécharger les mêmes fichiers.
  if (!syncing) {
    syncing = syncDownloads().finally(() => {
      syncing = null;
    });
  }
  return syncing;
}

/**
 * Tâche de fond, et qui le reste : elle n'échoue pas au visage de qui prie.
 * Ce qui est sur l'appareil demeure lisible quoi qu'il arrive, et la
 * synchronisation suivante reprendra ce qui a manqué.
 */
async function syncDownloads(): Promise<void> {
  try {
    await ensureManifestLoaded();
    // Hors connexion, chaque téléchargement échouerait : on attend le retour du
    // réseau, la page relance la synchro à ce moment-là.
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    // Android 10 et moins sans la permission de stockage : une mise à jour de
    // fond ne la demande pas (voir backgroundDownloadAllowed).
    if (!(await backgroundDownloadAllowed())) return;

    // Par chemin, et non par livre du catalogue : le découpage en chapitres du
    // Talmud n'est le livre de personne, et se corrige comme les autres.
    const outdated = await outdatedDownloads();
    await batchIndexWrites(async () => {
      for (const path of outdated) {
        // La liste date du départ : un livre retiré depuis (« Tout supprimer »
        // pendant la reprise du précédent) n'est plus à reprendre, sans quoi il
        // revenait sur l'appareil.
        if (!isDownloaded(path) || downloadingPaths.has(path)) continue;
        downloadingPaths.add(path);
        try {
          await downloadFile(path);
        } catch (error) {
          console.warn(`Mise à jour de ${path} impossible:`, error);
        } finally {
          downloadingPaths.delete(path);
        }
      }
    });
  } catch (error) {
    console.warn("Mise à jour des textes impossible:", error);
  }
}
