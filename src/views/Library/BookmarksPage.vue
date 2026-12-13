<script lang="ts">
/** The book opened from the wheel, in front again on the way back. */
let lastOpened: string | null = null;
</script>

<script setup lang="ts">
/**
 * The bookmarks (`/bibliotheque/marque-pages`): the books that hold one, set
 * on a wheel and seen by the spines, the latest placed in front. One turns the
 * wheel to bring another to the front, and touching a book opens it at the
 * very verse that was marked (docs/design.md, "Your bookmarks, a wheel of
 * books").
 *
 * A bookmark used to show only on the page of the text that held it: one had
 * to remember where it was to find it again. The library leads here, right
 * under the reading resume (StudyPage).
 *
 * The page takes the whole screen, over the site's header and the app's bar
 * (`meta.fullPage`, App.vue), on a dark background whatever the theme: the books
 * are what is lit.
 *
 * A bookmark is taken away from here too: the book in front pulled out of
 * the wheel, or « Retirer » in the look at its verse that a long press opens
 * (BookmarkPreview). The message that says so carries « Annuler ».
 */
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { localeMessagesReady } from "../../i18n";
import { SITE_URL } from "../../config/site";
import { isNativeApp } from "../../composables/useNativeApp";
import { PINNABLE_SECTIONS } from "../../composables/useHomePinned";
import { useTextLabels } from "../../composables/useTextLabels";
import { useToast } from "../../composables/useToast";
import { analyticsService } from "../../services/analyticsService";
import { bookmarkShelf, spineTitle, type ShelvedBookmark } from "../../services/bookmarkShelf";
import { dateTimeFormat } from "../../services/intlCache";
import { readingProgressService } from "../../services/readingProgressService";
import { pageTitle, seoService } from "../../services/seoService";
import AppIcon from "../../components/icons/AppIcon.vue";
import BookWheel, { type WheelBook } from "../../components/BookWheel.vue";
import BookmarkPreview from "../../components/BookmarkPreview.vue";

const LIBRARY = "/bibliotheque";

const { t, locale } = useI18n();
const { headingLabel } = useTextLabels();
const router = useRouter();
const toast = useToast();

const shelf = ref<ShelvedBookmark[]>(bookmarkShelf());
const focused = ref(0);

// Back from a book (the history goes further than this page): it is in
// front again. Reached by the button, the wheel starts on the latest one.
const startId = router.options.history.state.forward ? lastOpened : null;
lastOpened = null;

/** The name of a corpus, as the library and the home page write it. */
function shelfName(corpus: string): string {
  const section = PINNABLE_SECTIONS.find((known) => known.corpus === corpus);
  return section ? t(section.labelKey) : "";
}

/**
 * Where the bookmark is, as far as it can be told without loading the text:
 * « Chapitre 2 (ב) · michna 3 », « Siman 242 · séif 1 ». Empty for a text in
 * one piece (a psalm, a paracha), whose title says it all.
 */
function placeOf({ corpus, section, line, label }: ShelvedBookmark): string {
  if (section === null) return "";
  const n = line + 1;
  const chapter = headingLabel({ kind: "chapter", n: section }, "");
  switch (corpus) {
    case "michna":
      return `${chapter} · ${t("textReading.mishnaN", { n })}`;
    case "halakha":
      return `${headingLabel({ kind: "siman", n: section, title: "" }, "")} · ${t("textReading.seifN", { n })}`;
    case "tanakh":
      return `${chapter} · ${t("textReading.verseN", { n })}`;
    case "talmud":
      return chapter;
    // Moussar: a topic has its own name, which the bookmark has kept.
    default:
      return label.split(" · ").slice(1).join(" · ");
  }
}

const dateOf = (at: number): string =>
  dateTimeFormat(locale.value, { day: "numeric", month: "long", year: "numeric" }).format(at);

const books = computed<WheelBook[]>(() =>
  shelf.value.map((book) => {
    const title = spineTitle(book.entry, locale.value);
    const shelf = shelfName(book.corpus);
    return {
      id: book.id,
      to: book.to,
      title,
      shelf,
      corpus: book.corpus,
      ariaLabel: [title, shelf, placeOf(book)].filter(Boolean).join(", "),
    };
  }),
);

const current = computed(() => shelf.value[focused.value] ?? shelf.value[0] ?? null);
const currentPlace = computed(() => (current.value ? placeOf(current.value) : ""));

function onOpen(index: number): void {
  const book = shelf.value[index];
  if (!book) return;
  lastOpened = book.id;
  analyticsService.capture("bookmark_opened", {
    text_id: String(book.entry.id),
    corpus: book.entry.type,
    rank: index + 1,
    books_count: shelf.value.length,
  });
}

// --- Taking a bookmark away, and the look at its verse ---

/** The book held: its verse is shown (BookmarkPreview). */
const previewed = ref<ShelvedBookmark | null>(null);

function onPreview(index: number): void {
  const book = shelf.value[index];
  if (!book) return;
  previewed.value = book;
  analyticsService.capture("bookmark_previewed", {
    text_id: String(book.entry.id),
    corpus: book.entry.type,
  });
}

/** Opened from the preview: the wheel brings that book back on the way back. */
function onPreviewOpen(): void {
  const index = shelf.value.findIndex((book) => book.id === previewed.value?.id);
  if (index !== -1) onOpen(index);
}

function trackRemoval(book: ShelvedBookmark, event: "bookmark_removed" | "removal_undone"): void {
  analyticsService.capture(
    event,
    event === "removal_undone"
      ? { what: "bookmark" }
      : { text_id: String(book.entry.id), corpus: book.entry.type, source: "bookmarks_page" },
  );
}

/**
 * The bookmark goes at once, without asking: the message that says so
 * carries « Annuler », which puts it back, in front of the wheel.
 */
function remove(book: ShelvedBookmark): void {
  const { bookmark } = book;
  readingProgressService.toggleBookmark({
    textId: bookmark.textId,
    section: bookmark.section,
    line: bookmark.line,
    path: bookmark.path,
    label: bookmark.label,
    scope: "library",
  });
  shelf.value = bookmarkShelf();
  trackRemoval(book, "bookmark_removed");
  toast.undoable(t("textReading.bookmarkRemoved"), () => {
    readingProgressService.restoreBookmark(bookmark);
    shelf.value = bookmarkShelf();
    trackRemoval(book, "removal_undone");
  });
}

function onRemove(index: number): void {
  const book = shelf.value[index];
  if (book) remove(book);
}

function removePreviewed(): void {
  const book = previewed.value;
  previewed.value = null;
  if (book) remove(book);
}

const previewTitle = computed(() =>
  previewed.value ? spineTitle(previewed.value.entry, locale.value) : "",
);

/** Back to the library as it was left, its scrolling included. */
function leave(event: MouseEvent): void {
  if (router.options.history.state.back !== LIBRARY) return;
  event.preventDefault();
  router.back();
}

function applySeoMeta(): void {
  seoService.setMeta({
    title: pageTitle(t("study.bookmarks.title"), t("study.title")),
    canonical: SITE_URL + "/bibliotheque/marque-pages",
    robots: "noindex, follow",
  });
}
watch([locale, localeMessagesReady], applySeoMeta, { immediate: true });

onMounted(() => {
  // The bookmarks placed on another device join once the account has synced.
  void readingProgressService.ensureSynced().then(() => {
    const synced = bookmarkShelf();
    const same =
      synced.length === shelf.value.length &&
      synced.every((book, index) => book.id === shelf.value[index].id);
    if (!same) shelf.value = synced;
  });
});
</script>

<template>
  <main class="bookmarks-page dark" :class="{ 'is-native': isNativeApp }">
    <header class="relative z-10 grid grid-cols-[2.75rem_1fr_2.75rem] items-center px-3 py-3">
      <RouterLink
        :to="LIBRARY"
        class="icon-btn justify-self-center"
        :aria-label="t('study.title')"
        :title="t('study.title')"
        @click.capture="leave"
      >
        <AppIcon name="arrow-left" :size="20" class="rtl:rotate-180" />
      </RouterLink>
      <h1 class="text-center text-2xl md:text-3xl font-bold tracking-tight text-text-primary">
        {{ t("study.bookmarks.title") }}
      </h1>
    </header>

    <template v-if="books.length">
      <div class="min-h-0 flex-1">
        <BookWheel
          :books="books"
          :start-id="startId"
          @focus="focused = $event"
          @open="onOpen"
          @remove="onRemove"
          @preview="onPreview"
        />
      </div>

      <!-- Where the bookmark of the book in front is. -->
      <footer class="relative z-10 min-h-[5.5rem] px-6 pt-3 pb-5 text-center">
        <p v-if="currentPlace" class="truncate text-lg font-bold text-text-primary">
          {{ currentPlace }}
        </p>
        <p v-if="current" class="text-sm text-text-secondary">
          {{ t("study.bookmarks.placedOn", { date: dateOf(current.at) }) }}
        </p>
      </footer>
    </template>

    <div v-else class="flex flex-1 flex-col items-center justify-center px-8 pb-16 text-center">
      <p class="text-lg font-bold text-text-primary">{{ t("study.bookmarks.empty") }}</p>
      <p class="mt-2 max-w-sm text-text-secondary">{{ t("study.bookmarks.emptyHint") }}</p>
      <RouterLink :to="LIBRARY" class="btn btn-primary mt-6">
        {{ t("study.bookmarks.browse") }}
      </RouterLink>
    </div>
    <BookmarkPreview
      :book="previewed"
      :title="previewTitle"
      :shelf="previewed ? shelfName(previewed.corpus) : ''"
      :place="previewed ? placeOf(previewed) : ''"
      :placed-on="previewed ? t('study.bookmarks.placedOn', { date: dateOf(previewed.at) }) : ''"
      @close="previewed = null"
      @open="onPreviewOpen"
      @remove="removePreviewed"
    />
  </main>
</template>

<style scoped>
/* The whole screen. On the site, under what may ask a question (the consent
   banner, at 50); in the app, over the bar at the bottom (50) and the veil of
   the status bar (55), under the windows (60). */
.bookmarks-page {
  position: fixed;
  inset: 0;
  z-index: 49;
  display: flex;
  flex-direction: column;
  padding-top: var(--safe-top);
  padding-bottom: var(--safe-bottom);
  /* The room goes on under the system's column of a foldable iPhone, what
     it holds stops at it (the side rail, main.css). */
  padding-left: var(--edge-left);
  padding-right: var(--edge-right);
  /* A dark room, in both modes: the colors of the text and of the controls
     are set here for everything the page holds. Same tint as the status bar
     (useNativeStatusBar). */
  --color-text-primary: #f3ead6;
  --color-text-secondary: #b5a78f;
  background: #16120e;
  color: var(--color-text-primary);
}
.bookmarks-page.is-native {
  z-index: 58;
}
</style>
