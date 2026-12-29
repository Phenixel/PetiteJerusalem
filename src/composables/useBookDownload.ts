import { reactive, readonly } from "vue";
import { useI18n } from "vue-i18n";
import type { TextStudyJsonEntry } from "../models/models";
import { isNativeApp } from "./useNativeApp";
import { useToast } from "./useToast";
import {
  bookForEntry,
  downloadBook,
  downloadingPaths,
  isBookBundled,
  isBookDownloaded,
  remainingBytesOfBook,
  removeBook,
  type OfflineBook,
} from "../services/offlineLibraryService";
import { analyticsService } from "../services/analyticsService";
import { batchIndexWrites, isStoragePermissionDenied } from "../services/offlineTextStore";

/**
 * Le message d'un téléchargement en échec. Sous Android 10 et moins, un refus
 * de la permission de stockage disait « Vérifiez votre connexion », qui
 * envoyait chercher ailleurs : il a son message, qui dit où l'autoriser.
 */
export function downloadErrorKey(error: unknown): "downloads.permissionDenied" | "downloads.error" {
  return isStoragePermissionDenied(error) ? "downloads.permissionDenied" : "downloads.error";
}

/**
 * Le lot « Tout télécharger » en cours, que la bibliothèque suit : combien de
 * livres, et combien d'octets (estimés, voir remainingBytesOfBook), sont passés.
 * De quoi afficher le pourcentage et le temps restant, et refuser un second
 * lot lancé par un second appui pendant le premier.
 */
export interface BulkDownload {
  active: boolean;
  /** Livres du lot, et livres passés (rapportés ou manqués). */
  total: number;
  done: number;
  failed: number;
  /** Octets estimés du lot, et de ce qui est passé. */
  bytesTotal: number;
  bytesDone: number;
  /** Début du lot (ms), pour la vitesse et le temps restant. */
  startedAt: number;
}

const bulk = reactive<BulkDownload>({
  active: false,
  total: 0,
  done: 0,
  failed: 0,
  bytesTotal: 0,
  bytesDone: 0,
  startedAt: 0,
});

/** Le lot en cours, en lecture seule. */
export const bulkDownload = readonly(bulk);

/**
 * How many books « Tout télécharger » fetches at once. Most of the time of a
 * book goes in waiting for the site's answer: three share that wait, more
 * would only split the same bandwidth.
 */
export const PARALLEL_DOWNLOADS = 3;

/** Échecs de suite au-delà desquels « Tout télécharger » renonce au reste du lot. */
export const MAX_CONSECUTIVE_FAILURES = 3;

/**
 * Le téléchargement d'un livre pour le lire sans connexion (app native), tel
 * que le proposent la carte d'un texte dans la bibliothèque, le menu de
 * lecture et la tête des Sli'hot.
 *
 * Deux copies avaient divergé : le lecteur n'écrivait ni le début ni l'échec
 * du téléchargement, seule la réussite comptait, et le taux de réussite hors
 * ligne y était donc mécaniquement de 100 %. Une seule fonction, les quatre
 * événements partout.
 */

/**
 * L'état d'un livre à l'écran : "none" quand il n'y a rien à télécharger
 * (web, entrée sans livre, ou livre embarqué dans l'app comme les Tehilim et
 * le Sidour), "idle" quand il ne l'est pas encore.
 */
export type BookState = "none" | "downloading" | "downloaded" | "idle";

/** L'état d'une entrée, lu sur l'index des téléchargements (réactif). */
export function bookStateOf(entry: TextStudyJsonEntry): BookState {
  if (!isNativeApp) return "none";
  const book = bookForEntry(entry);
  if (!book || isBookBundled(book)) return "none";
  if (downloadingPaths.has(book.path)) return "downloading";
  return isBookDownloaded(book) ? "downloaded" : "idle";
}

export function useBookDownload() {
  const { t } = useI18n();
  const toast = useToast();

  /** Télécharge le livre de l'entrée, ou le retire s'il l'est déjà. */
  async function toggleDownload(entry: TextStudyJsonEntry): Promise<void> {
    const book = bookForEntry(entry);
    if (!book) return;
    if (isBookDownloaded(book)) {
      try {
        await removeBook(book);
        analyticsService.capture("offline_download_deleted", { scope: "book", book: book.path });
      } catch {
        toast.error(t("downloads.deleteError"));
      }
      return;
    }
    // Téléchargements déclenchés par l'utilisateur uniquement (la synchro en
    // arrière-plan de la lecture du jour n'est pas suivie).
    analyticsService.capture("offline_download_started", { scope: "book", book: book.path });
    try {
      await downloadBook(book);
      analyticsService.capture("offline_download_completed", { scope: "book", book: book.path });
    } catch (e) {
      analyticsService.capture("offline_download_failed", {
        scope: "book",
        book: book.path,
        // Le premier suspect d'un téléchargement en échec, et il se lit sans
        // rien demander à l'appareil.
        is_online: navigator.onLine,
        error_message: e instanceof Error ? e.message : String(e),
      });
      toast.error(t(downloadErrorKey(e)));
    }
  }

  /**
   * « Tout télécharger » : les livres d'un onglet de la bibliothèque (ou
   * toute la bibliothèque depuis l'accueil), quelques-uns à la fois (voir
   * PARALLEL_DOWNLOADS).
   *
   * Un échec n'abandonne que le livre en cause. Avant, il abandonnait le lot
   * entier, en supposant l'appareil hors connexion ; l'Error tracking a
   * montré le contraire (un « Tout télécharger » coupé au 182e livre le
   * 2 octobre 2026, `is_online` vrai, sur un simple « Error during file
   * transfer »), et un transfert raté en chemin coûtait toute la fin de la
   * bibliothèque. Hors connexion, on s'arrête toujours : les suivants
   * échoueraient tous. De même quand la permission de stockage est refusée,
   * ou après plusieurs échecs de suite. En ligne, sinon, on continue et l'on
   * dit à la fin ce qui manque, comme le font déjà l'introduction
   * (OnboardingOfflinePicker) et `downloadBooks`.
   */
  async function downloadAll(books: OfflineBook[], tab: string): Promise<void> {
    // Un second appui pendant le lot en lançait un second sur la même liste :
    // les livres en cours y comptaient pour rapportés, les autres se
    // téléchargeaient deux fois.
    if (bulk.active) return;
    const pending = books.filter((book) => !isBookDownloaded(book));
    // Weighed before: a book that has arrived has nothing left to download.
    const weights = new Map(pending.map((book) => [book, remainingBytesOfBook(book)]));
    analyticsService.capture("offline_download_started", {
      scope: "all",
      tab,
      books_count: pending.length,
    });
    Object.assign(bulk, {
      active: true,
      total: pending.length,
      done: 0,
      failed: 0,
      bytesTotal: [...weights.values()].reduce((sum, bytes) => sum + bytes, 0),
      bytesDone: 0,
      startedAt: Date.now(),
    });
    try {
      await batchIndexWrites(() => runBatch(weights, tab));
    } finally {
      bulk.active = false;
    }
  }

  async function runBatch(weights: Map<OfflineBook, number>, tab: string): Promise<void> {
    const pending = [...weights.keys()];
    let next = 0;
    let downloaded = 0;
    let failed = 0;
    let consecutiveFailures = 0;
    /** What stopped the batch, if anything did. */
    let stoppedBy: { error: unknown } | null = null;

    async function fetchBook(book: OfflineBook): Promise<void> {
      try {
        await downloadBook(book);
        downloaded++;
        consecutiveFailures = 0;
        bulk.done++;
        bulk.bytesDone += weights.get(book) ?? 0;
      } catch (e) {
        failed++;
        bulk.failed++;
        bulk.bytesDone += weights.get(book) ?? 0;
        // Sortie négative du lot : `offline_download_started` restait sans
        // suite, exactement comme un utilisateur qui quitte la page. Ces deux
        // cas ne se distinguaient pas, alors qu'un « Tout télécharger » coupé
        // en route est le pire moment pour perdre quelqu'un.
        const online = navigator.onLine;
        analyticsService.capture("offline_download_failed", {
          scope: "all",
          tab,
          book: book.path,
          // Le rang dit si le lot a échoué d'emblée ou s'est interrompu près
          // du but : les deux n'appellent pas la même correction.
          books_done: downloaded,
          is_online: online,
          error_message: e instanceof Error ? e.message : String(e),
        });
        consecutiveFailures++;
        // Ce qui ferait échouer tous les suivants arrête le lot : hors
        // connexion, la permission de stockage refusée (Android 10 et moins,
        // où chaque livre rouvrirait le dialogue), ou plusieurs échecs de
        // suite (place épuisée, site injoignable). Un échec isolé, lui,
        // n'abandonne que son livre.
        if (
          !online ||
          isStoragePermissionDenied(e) ||
          consecutiveFailures >= MAX_CONSECUTIVE_FAILURES
        ) {
          stoppedBy ??= { error: e };
        }
      }
    }

    // One book at a time until one has gone through, and after a failure: the
    // storage permission is asked once, and a site out of reach is not tried
    // three times over at each step. Then PARALLEL_DOWNLOADS at once.
    const underway = new Set<Promise<void>>();
    while (!stoppedBy && (next < pending.length || underway.size > 0)) {
      const smooth = downloaded > 0 && consecutiveFailures === 0;
      const room = smooth ? PARALLEL_DOWNLOADS : 1;
      while (next < pending.length && underway.size < room) {
        const book = pending[next++];
        if (!book) break;
        const work: Promise<void> = fetchBook(book).finally(() => underway.delete(work));
        underway.add(work);
      }
      await Promise.race(underway);
    }
    // The ones already started finish: what they brought is kept.
    await Promise.all(underway);

    // Read through a function: TypeScript does not see the write made by
    // fetchBook.
    const stop = (() => stoppedBy as { error: unknown } | null)();
    if (stop) {
      toast.error(t(downloadErrorKey(stop.error)));
      return;
    }
    analyticsService.capture("offline_download_completed", {
      scope: "all",
      tab,
      books_count: downloaded,
      // Ce qui manque à la fin : `books_count` seul ne disait pas si le lot
      // est complet (voir docs/tracking-plan.md).
      books_failed: failed,
    });
    if (failed > 0) toast.error(t("downloads.error"));
  }

  return { bookStateOf, toggleDownload, downloadAll };
}
