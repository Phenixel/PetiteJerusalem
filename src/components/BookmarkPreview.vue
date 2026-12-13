<script setup lang="ts">
/**
 * A look at a bookmark without leaving the wheel: the book held on the
 * bookmarks page opens a little, like a cover lifted on its page, and shows
 * the verse its ribbon marks, in Hebrew and in the reader's language when the
 * text is translated. From there, open the book at that verse, or take the
 * bookmark away (BookmarksPage, docs/design.md "Your bookmarks, a wheel of
 * books").
 *
 * The verse is read from the text file the reader would load anyway (cached
 * once read, offline too): nothing is saved with the bookmark but its place.
 */
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { bindingOf } from "../config/bindings";
import type { ShelvedBookmark } from "../services/bookmarkShelf";
import { loadText, loadTranslation, translationLangs } from "../services/textService";
import AppIcon from "./icons/AppIcon.vue";
import AppModal from "./AppModal.vue";

const props = defineProps<{
  /** The book held, null when the preview is closed. */
  book: ShelvedBookmark | null;
  title: string;
  shelf: string;
  /** Where the bookmark is (« Chapitre 2 (ב) · verset 4 »), empty for a text in one piece. */
  place: string;
  /** « Posé le 15 octobre 2026 ». */
  placedOn: string;
}>();

const emit = defineEmits<{
  close: [];
  /** The book is opened at its verse (the link has been followed). */
  open: [];
  remove: [];
}>();

const { t, locale } = useI18n();

interface Verse {
  he: string;
  tr: string;
}
const verse = ref<Verse | null>(null);
const failed = ref(false);
/** The latest book asked for: a slow file answering late is not shown. */
let asked: ShelvedBookmark | null = null;

/** The lines keep their own markup (bold, small); the preview shows the words. */
const plain = (text: string | undefined): string =>
  (text ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();

async function read(book: ShelvedBookmark): Promise<Verse> {
  const content = await loadText(book.entry);
  const section =
    book.section === null
      ? content.sections[0]
      : content.sections.find((one) => one.index === book.section);
  const he = plain(section?.he[book.line]);
  if (!section || !he) throw new Error("No such verse");
  let tr = "";
  if (locale.value !== "he" && (await translationLangs(book.entry)).includes(locale.value)) {
    // The translation is a plus: without it, the Hebrew alone.
    tr = await loadTranslation(book.entry, locale.value)
      .then((translation) => plain(translation.sections.get(section.index)?.[book.line]))
      .catch(() => "");
  }
  return { he, tr };
}

watch(
  () => props.book,
  (book) => {
    asked = book;
    verse.value = null;
    failed.value = false;
    if (!book) return;
    read(book).then(
      (found) => {
        if (asked === book) verse.value = found;
      },
      () => {
        if (asked === book) failed.value = true;
      },
    );
  },
  { immediate: true },
);

const binding = computed(() => (props.book ? bindingOf(props.book.corpus) : undefined));
</script>

<template>
  <AppModal
    :open="book !== null"
    :label="title"
    cross
    panel-class="bookmark-leaf"
    @close="emit('close')"
  >
    <div v-if="book" class="leaf" :style="{ '--binding': binding }">
      <!-- The cover, lifted: the binding of the book along the page. -->
      <span class="leaf-cover" aria-hidden="true" />
      <div class="leaf-page">
        <p class="leaf-shelf">{{ shelf }}</p>
        <h2 class="leaf-title">{{ title }}</h2>
        <p v-if="place" class="leaf-place">{{ place }}</p>

        <div class="leaf-verse" :aria-busy="!verse && !failed">
          <template v-if="verse">
            <p class="leaf-he" lang="he" dir="rtl">{{ verse.he }}</p>
            <p v-if="verse.tr" class="leaf-tr">{{ verse.tr }}</p>
          </template>
          <p v-else-if="failed" class="leaf-failed">{{ t("study.bookmarks.previewFailed") }}</p>
          <template v-else>
            <span class="leaf-line" />
            <span class="leaf-line" />
            <span class="leaf-line leaf-line-short" />
          </template>
        </div>

        <p class="leaf-date">{{ placedOn }}</p>

        <div class="leaf-actions">
          <RouterLink :to="book.to" class="btn btn-primary" data-autofocus @click="emit('open')">
            {{ t("study.bookmarks.openAt") }}
          </RouterLink>
          <button type="button" class="btn leaf-remove" @click="emit('remove')">
            <AppIcon name="trash" :size="16" />
            {{ t("study.bookmarks.remove") }}
          </button>
        </div>
      </div>
    </div>
  </AppModal>
</template>

<style>
/* The frame of the window: the book itself, no surface of the theme around
   it (AppModal's panel class). */
.bookmark-leaf {
  position: relative;
  width: 100%;
  max-width: 26rem;
  margin-block: auto;
  transform-origin: left center;
  animation: bookmark-leaf-open var(--motion-spring) var(--ease-enter);
}
[dir="rtl"] .bookmark-leaf {
  transform-origin: right center;
}
/* The cross in the corner, on the paper whatever the theme. */
.bookmark-leaf .modal-cross {
  color: #5c4a36;
}
/* The cover of the book opens toward the reader, from its spine. */
@keyframes bookmark-leaf-open {
  from {
    opacity: 0;
    transform: perspective(1200px) rotateY(-60deg) scaleY(0.6);
  }
}
@media (prefers-reduced-motion: reduce) {
  .bookmark-leaf {
    animation: none;
  }
}
</style>

<style scoped>
/* An object, like the spines: the same paper in both themes. */
.leaf {
  display: flex;
  overflow: hidden;
  border-radius: 6px;
  background: #f3ead6;
  color: #2a2118;
  box-shadow:
    0 2px 6px rgb(0 0 0 / 0.5),
    0 18px 40px rgb(0 0 0 / 0.45);
}
.leaf-cover {
  flex: none;
  width: 14px;
  background: var(--binding);
  box-shadow: inset -3px 0 0 rgb(0 0 0 / 0.18);
}
[dir="rtl"] .leaf-cover {
  box-shadow: inset 3px 0 0 rgb(0 0 0 / 0.18);
}
.leaf-page {
  min-width: 0;
  flex: 1;
  padding: 1.5rem 1.5rem 1.25rem;
}
.leaf-shelf {
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #8a7558;
}
.leaf-title {
  margin-top: 0.15rem;
  /* Room for the cross in the corner. */
  padding-inline-end: 2rem;
  font-family: var(--font-serif);
  font-size: 1.6rem;
  font-weight: 700;
  line-height: 1.15;
}
[lang="he"] .leaf-title {
  font-family: var(--font-hebrew);
}
.leaf-place {
  margin-top: 0.25rem;
  font-size: 0.95rem;
  font-weight: 700;
  color: #5c4a36;
}
.leaf-verse {
  margin-block: 1.1rem;
  padding-block: 1rem;
  border-block: 1px solid rgb(42 33 24 / 0.15);
}
.leaf-he {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 6;
  font-family: var(--font-hebrew);
  font-size: 1.35rem;
  line-height: 1.6;
}
.leaf-tr {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 5;
  margin-top: 0.6rem;
  font-size: 0.95rem;
  line-height: 1.5;
  color: #4a3b2b;
}
.leaf-failed {
  color: #5c4a36;
}
/* While the text loads, lines where it will be. */
.leaf-line {
  display: block;
  height: 0.9rem;
  margin-block: 0.55rem;
  border-radius: 3px;
  background: rgb(42 33 24 / 0.1);
}
.leaf-line-short {
  width: 60%;
}
.leaf-date {
  font-size: 0.85rem;
  color: #8a7558;
}
.leaf-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  margin-top: 1rem;
}
.leaf-actions .btn-primary {
  flex: 1;
}
.leaf-remove {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  border: 1px solid rgb(42 33 24 / 0.25);
  background: transparent;
  color: #8f2a2a;
}
</style>
