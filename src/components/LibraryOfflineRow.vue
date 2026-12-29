<script setup lang="ts">
/**
 * « Hors ligne », en bas de l'étude (app native) : tout télécharger d'un
 * geste, savoir avant combien il reste, et pendant, où l'on en est.
 *
 * Le bouton vivait en tête de la bibliothèque, entre la recherche et
 * l'étagère : il prenait la place de ce qu'on vient chercher pour une action
 * qu'on fait une fois. Il devient une ligne, comme celles d'« Aujourd'hui »,
 * en bas de page ; les livres de l'étagère, eux, disent dans leur angle s'ils
 * sont sur le téléphone (LibraryShelf).
 *
 * Avant : la taille à télécharger (une estimation, les livres n'ayant pas
 * encore de taille sur l'appareil). Pendant : le pourcentage en grand au bout
 * de la ligne, et le temps restant, déduit de la vitesse depuis le début.
 * Après : ce que tout cela occupe, et la corbeille.
 *
 * Seule l'étude se télécharge ici : le Sidour et les brahot sont dans l'app,
 * et les textes des fêtes se téléchargent d'eux-mêmes le temps de la fête.
 */
import { computed, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "./icons/AppIcon.vue";
import SwapIcon from "./icons/SwapIcon.vue";
import { bulkDownload, useBookDownload } from "../composables/useBookDownload";
import { useConfirm } from "../composables/useConfirm";
import { useDownloadSize } from "../composables/useDownloadSize";
import { useToast } from "../composables/useToast";
import { prefersLessMotion } from "../composables/useMotion";
import {
  booksWithAdditions,
  downloadedBytesOf,
  isBookDownloaded,
  isBookOnDevice,
  remainingBytesOfBooks,
  removeBooks,
  type OfflineBook,
} from "../services/offlineLibraryService";
import { analyticsService } from "../services/analyticsService";

const props = defineProps<{
  /** Les livres de l'étude qui se téléchargent (embarqués exclus). */
  books: OfflineBook[];
  /**
   * Ce qui est sur le téléphone sans être de l'étude : les textes du Sidour
   * téléchargés à part (ceux d'une fête, d'anciennes copies des brahot). Ils
   * n'ont plus d'autre endroit où se supprimer : la corbeille les libère
   * avec le reste, et leur poids compte dans la place prise.
   */
  alsoRemovable?: OfflineBook[];
}>();

const { t } = useI18n();
const size = useDownloadSize();
const { confirm } = useConfirm();
const toast = useToast();
const { downloadAll } = useBookDownload();

const missing = computed(() => props.books.filter((book) => !isBookDownloaded(book)));
const removable = computed(() => [...props.books, ...(props.alsoRemovable ?? [])]);
const usedBytes = computed(() => downloadedBytesOf(removable.value));
const remainingBytes = computed(() => remainingBytesOfBooks(missing.value));

const running = computed(() => bulkDownload.active);
const allDone = computed(() => !running.value && missing.value.length === 0);

/** The downloaded books that something has joined since: a row of their own. */
const additions = computed(() => booksWithAdditions(props.books));
const additionsLine = computed(() =>
  t(
    "downloads.additions.line",
    { count: additions.value.length, size: size(remainingBytesOfBooks(additions.value)) },
    additions.value.length,
  ),
);
/** Nothing else is missing: « Tout télécharger » would do the same. */
const onlyAdditions = computed(() => additions.value.length === missing.value.length);

const idleLine = computed(() =>
  usedBytes.value > 0
    ? t("study.offline.remainingWithUsed", {
        size: size(remainingBytes.value),
        used: size(usedBytes.value),
      })
    : t("study.offline.remaining", { size: size(remainingBytes.value) }),
);

// --- Pendant le téléchargement ---
// Une horloge à la seconde, le temps du lot seulement.
const tick = ref(Date.now());
let clock: ReturnType<typeof setInterval> | null = null;
watch(
  running,
  (active) => {
    if (active && !clock) clock = setInterval(() => (tick.value = Date.now()), 1000);
    if (!active && clock) {
      clearInterval(clock);
      clock = null;
    }
  },
  { immediate: true },
);
onUnmounted(() => clock && clearInterval(clock));

const progress = computed(() =>
  bulkDownload.bytesTotal > 0 ? Math.min(1, bulkDownload.bytesDone / bulkDownload.bytesTotal) : 0,
);
const percent = computed(() => Math.round(progress.value * 100));

/**
 * Le temps restant, à la vitesse tenue depuis le début du lot. Rien tant
 * qu'aucun livre n'est arrivé (pas de vitesse à mesurer), puis arrondi à cinq
 * secondes, ou à la minute au-delà d'une minute et demie, pour ne pas danser
 * à chaque seconde.
 */
const etaLine = computed(() => {
  const elapsed = (tick.value - bulkDownload.startedAt) / 1000;
  if (bulkDownload.bytesDone <= 0 || elapsed < 1) return t("study.offline.estimating");
  const rate = bulkDownload.bytesDone / elapsed;
  const seconds = (bulkDownload.bytesTotal - bulkDownload.bytesDone) / rate;
  if (seconds < 5) return t("study.offline.etaFew");
  if (seconds < 90) return t("study.offline.etaSeconds", { n: Math.round(seconds / 5) * 5 });
  return t("study.offline.etaMinutes", { n: Math.round(seconds / 60) });
});
// --- Le geste, et sa réponse ---
// La flèche plonge vers son plateau au toucher ; à la fin d'un lot lancé
// d'ici, la coche se trace. Rien ne bouge à l'arrivée sur la page.
const pressed = ref(false);
const justFinished = ref(false);
watch(running, (active, was) => {
  if (was && !active && missing.value.length === 0 && !prefersLessMotion()) {
    justFinished.value = true;
    setTimeout(() => (justFinished.value = false), 900);
  }
});

function start(books: OfflineBook[], tab: string) {
  if (running.value) return;
  if (!prefersLessMotion()) {
    pressed.value = true;
    setTimeout(() => (pressed.value = false), 450);
  }
  void downloadAll(books, tab);
}

const removing = ref(false);
async function removeAll() {
  if (removing.value) return;
  const books = removable.value.filter((book) => isBookOnDevice(book));
  if (books.length === 0) return;
  // La corbeille est discrète : c'est la fenêtre qui dit ce qui va partir, et
  // ce qui reste accessible ensuite.
  const confirmed = await confirm({
    title: t("downloads.deleteAllTitle"),
    message: t("downloads.deleteAllExplain", books.length),
    confirmLabel: t("common.delete"),
    danger: true,
  });
  if (!confirmed) return;
  removing.value = true;
  try {
    await removeBooks(books);
    analyticsService.capture("offline_download_deleted", {
      scope: "all",
      tab: "Tout",
      books_count: books.length,
    });
    toast.success(t("downloads.deleteAllDone"));
  } catch (e) {
    analyticsService.capture("offline_download_delete_failed", {
      scope: "all",
      tab: "Tout",
      books_count: books.length,
      error_message: e instanceof Error ? e.message : String(e),
    });
    toast.error(t("downloads.deleteError"));
  } finally {
    removing.value = false;
  }
}
</script>

<template>
  <section v-if="books.length > 0">
    <h2 class="mb-2 ms-1 text-sm font-semibold text-text-secondary">
      {{ t("study.offline.title") }}
    </h2>
    <div class="card overflow-hidden">
      <Transition name="offline-swap" mode="out-in">
        <!-- Pendant : le pourcentage en grand, au bout de la ligne. -->
        <div v-if="running" key="running" class="offline-row" role="status">
          <AppIcon name="spinner" :size="21" class="shrink-0 text-primary animate-spin" />
          <span class="flex flex-1 flex-col gap-0.5 min-w-0">
            <span class="font-semibold text-text-primary">
              {{ t("study.offline.downloading") }}
            </span>
            <!-- The time left; « 12 Mo sur 40 Mo » repeated the percentage. -->
            <span class="text-sm text-text-secondary">{{ etaLine }}</span>
          </span>
          <span class="shrink-0 text-2xl font-bold leading-none tabular-nums text-primary">
            {{ percent }}<span class="text-base">%</span>
          </span>
        </div>

        <!-- Après : ce que tout occupe, et la corbeille. -->
        <div v-else-if="allDone" key="done" class="flex items-center">
          <div class="offline-row flex-1">
            <svg
              class="offline-check shrink-0 text-primary"
              :class="{ 'offline-check-draw': justFinished }"
              width="21"
              height="21"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <path class="offline-check-tick" d="m9 12 2 2 4-4" />
            </svg>
            <span class="flex flex-col gap-0.5 min-w-0">
              <span class="font-semibold text-text-primary">
                {{ t("downloads.allDownloaded") }}
              </span>
              <span class="text-sm text-text-secondary">
                {{ t("study.offline.used", { size: size(usedBytes) }) }}
              </span>
            </span>
          </div>
          <button
            type="button"
            class="icon-btn me-2 hover:text-red-600 dark:hover:text-red-400"
            :disabled="removing"
            :title="t('downloads.deleteAll')"
            :aria-label="t('downloads.deleteAll')"
            @click="removeAll"
          >
            <SwapIcon :name="removing ? 'spinner' : 'trash'" :size="16" />
          </button>
        </div>

        <!-- Before: the whole row starts the download. What has joined the
             downloaded books since comes first, on a row of its own. -->
        <div v-else key="idle">
          <button
            v-if="additions.length > 0 && !onlyAdditions"
            type="button"
            class="offline-row offline-additions press-feedback w-full text-start"
            @click="start(additions, 'additions')"
          >
            <span class="shrink-0 text-primary"><AppIcon name="languages" :size="21" /></span>
            <span class="flex flex-col gap-0.5 min-w-0">
              <span class="font-semibold text-text-primary">
                {{ t("downloads.additions.title") }}
              </span>
              <span class="text-sm text-text-secondary">{{ additionsLine }}</span>
            </span>
          </button>
          <div class="flex items-center">
            <button
              type="button"
              class="offline-row press-feedback flex-1 text-start"
              @click="start(missing, onlyAdditions ? 'additions' : 'Tout')"
            >
              <span
                class="offline-arrow shrink-0 text-primary"
                :class="{ 'offline-arrow-drop': pressed }"
              >
                <AppIcon name="download" :size="21" />
              </span>
              <span class="flex flex-col gap-0.5 min-w-0">
                <span class="font-semibold text-text-primary">
                  {{ onlyAdditions ? t("downloads.additions.title") : t("downloads.downloadAll") }}
                </span>
                <span class="text-sm text-text-secondary">
                  {{ onlyAdditions ? additionsLine : idleLine }}
                </span>
              </span>
            </button>
            <button
              v-if="usedBytes > 0"
              type="button"
              class="icon-btn me-2 hover:text-red-600 dark:hover:text-red-400"
              :disabled="removing"
              :title="t('downloads.deleteAll')"
              :aria-label="t('downloads.deleteAll')"
              @click="removeAll"
            >
              <SwapIcon :name="removing ? 'spinner' : 'trash'" :size="16" />
            </button>
          </div>
        </div>
      </Transition>
      <!-- La barre fine du lot, au pied de la carte. -->
      <div v-if="running" class="h-[3px] bg-black/5 dark:bg-white/10">
        <div class="offline-bar h-full bg-primary" :style="{ width: `${percent}%` }"></div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.offline-row {
  display: flex;
  align-items: center;
  gap: 0.875rem;
  min-height: 3.875rem;
  padding: 0.625rem 1rem;
}
.offline-additions {
  border-bottom: 1px solid color-mix(in srgb, var(--color-text-primary) 10%, transparent);
}
.offline-bar {
  transition: width 0.4s ease;
}

/* Un état cède la place au suivant en fondu : on voit que le geste a pris. */
.offline-swap-enter-active,
.offline-swap-leave-active {
  transition: opacity 0.15s ease;
}
.offline-swap-enter-from,
.offline-swap-leave-to {
  opacity: 0;
}

/* La flèche plonge dans son plateau, puis remonte. */
.offline-arrow {
  display: inline-flex;
}
.offline-arrow-drop {
  animation: offline-arrow-drop 0.45s ease-in-out;
}
@keyframes offline-arrow-drop {
  0%,
  100% {
    transform: translateY(0);
  }
  45% {
    transform: translateY(4px);
  }
}

/* La coche de la fin se trace, quand le lot vient de finir sous nos yeux. */
.offline-check {
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.offline-check-tick {
  stroke-dasharray: 9;
  stroke-dashoffset: 0;
}
.offline-check-draw .offline-check-tick {
  animation: offline-check-draw 0.45s ease-out 0.15s both;
}
@keyframes offline-check-draw {
  from {
    stroke-dashoffset: 9;
  }
  to {
    stroke-dashoffset: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .offline-arrow-drop,
  .offline-check-draw .offline-check-tick {
    animation: none;
  }
  .offline-swap-enter-active,
  .offline-swap-leave-active,
  .offline-bar {
    transition: none;
  }
}
</style>
