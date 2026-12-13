<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import textStudiesJson from "../../datas/textStudies.json";
import type { TextStudiesJson } from "../../models/models";
import { sectionPath } from "../../content/etudeTexts";
import {
  loadText,
  loadTranslation,
  translationLangs,
  verseNumber,
  type TextBlock,
  type TextContent,
  type TextTranslation,
} from "../../services/textService";
import {
  pickTranslationLang,
  translationLangChoice,
  translationShown,
} from "../../composables/useTranslation";
import { usePlaceLabel } from "../../composables/usePlaceLabel";
import { useReadingSize } from "../../composables/useReadingSize";
import { refreshOnTable, type TableText } from "../../composables/useReadingTable";
import { useTextLabels } from "../../composables/useTextLabels";
import { readingHeaderOffset } from "../../composables/useReadingNav";
import AppIcon from "../icons/AppIcon.vue";
import MarkedText from "../MarkedText.vue";
import ReadingNav from "../ReadingNav.vue";
import TalmudDafText from "../TalmudDafText.vue";
import TranslationText from "../TranslationText.vue";

/**
 * A book of the table read in the volet of the study desk, next to the one
 * being studied: open at its page, with its chapters one after the other,
 * the translation when it is on, at the size of the reading. Only to read:
 * the commentaries, the bookmarks and the commands of a passage are those of
 * the book on the text's side, and one touch makes the two change sides.
 *
 * It keeps its page like any book of the table: what it leaves on it is what
 * the bar, the sheet or the reader will open again.
 */
const props = defineProps<{ text: TableText }>();
const emit = defineEmits<{ (e: "swap"): void; (e: "close"): void }>();

const { t, locale } = useI18n();
const { sectionLabel, blockLabel } = useTextLabels();
const placeLabel = usePlaceLabel();
const readingSize = useReadingSize();

const entry =
  (textStudiesJson as TextStudiesJson).textStudies.find((e) => String(e.id) === props.text.key) ??
  null;

const content = shallowRef<TextContent | null>(null);
const failed = ref(false);
/** The rank of the chapter shown, in the order of the book. */
const rank = ref(0);
const section = computed(() => content.value?.sections[rank.value] ?? null);
const single = computed(() => content.value?.sections.length === 1);
const isTalmud = computed(() => content.value?.type === "Talmud Bavli");

/** As in the reader: a psalm's verses carry no number. */
const numbered = computed(
  () =>
    String(entry?.type) !== "Tehilim" &&
    ((entry?.totalSections ?? 1) > 1 ||
      String(entry?.type) === "Halakha" ||
      (section.value?.blocks?.length ?? 0) > 0),
);
const blocks = computed<TextBlock[]>(() => {
  const open = section.value;
  if (!open) return [];
  return open.blocks?.length ? open.blocks : [{ label: "", lines: open.he, offset: 0 }];
});

async function open(): Promise<void> {
  failed.value = false;
  if (!entry) {
    failed.value = true;
    return;
  }
  try {
    const loaded = await loadText(entry);
    const at = loaded.sections.findIndex((s) => sectionPath(entry, s.index) === props.text.path);
    rank.value = Math.max(0, at);
    content.value = loaded;
    await nextTick();
    restore();
  } catch {
    failed.value = true;
  }
}

// --- The translation, as chosen for the reading ---
const translation = shallowRef<TextTranslation | null>(null);
let gone = false;
watch(
  [translationShown, translationLangChoice, content],
  async ([shown]) => {
    if (!shown || !entry || !content.value) {
      translation.value = null;
      return;
    }
    const available = await translationLangs(entry);
    const lang = pickTranslationLang(available, locale.value, translationLangChoice.value);
    if (!lang) return;
    try {
      const loaded = await loadTranslation(entry, lang);
      if (!gone && translationShown.value) translation.value = loaded;
    } catch {
      // Without the network, the Hebrew is read alone.
    }
  },
  { immediate: true },
);
const trLines = computed<string[]>(
  () => (section.value && translation.value?.sections.get(section.value.index)) ?? [],
);
const trByDaf = computed<Map<string, string[]> | null>(() => {
  if (!trLines.value.length) return null;
  const byDaf = new Map<string, string[]>();
  let offset = 0;
  for (const block of section.value?.dafBlocks ?? []) {
    byDaf.set(block.daf, trLines.value.slice(offset, offset + block.lines.length));
    offset += block.lines.length;
  }
  return byDaf;
});

// --- Its page, found again and kept ---
const box = ref<HTMLElement | null>(null);

function lineEl(line: number): HTMLElement | null {
  return box.value?.querySelector<HTMLElement>(`[data-line="${line}"]`) ?? null;
}

/**
 * The table keeps the height of the verse in the window of the reader, under
 * its header: here, that header is the top of the box.
 */
function restore(): void {
  const el = box.value;
  const verse = props.text.line === null ? null : lineEl(props.text.line);
  if (!el || !verse) return;
  const shift = Math.min(12, props.text.offset - readingHeaderOffset());
  el.scrollTop += verse.getBoundingClientRect().top - el.getBoundingClientRect().top - shift;
}

function remember(): void {
  const el = box.value;
  const read = section.value;
  if (!el || !read || !entry || !content.value) return;
  const top = el.getBoundingClientRect().top;
  const verse = [...el.querySelectorAll<HTMLElement>("[data-line]")].find(
    (one) => one.getBoundingClientRect().bottom > top + 12,
  );
  const line = Number(verse?.dataset.line ?? 0);
  refreshOnTable({
    ...props.text,
    path: single.value ? props.text.path : sectionPath(entry, read.index),
    place: placeLabel(entry, content.value, single.value ? null : read.index, line),
    excerpt: (read.he[line] ?? "").replace(/\s+/g, " ").trim().slice(0, 160),
    line,
    offset: readingHeaderOffset() + (verse ? verse.getBoundingClientRect().top - top : 0),
    at: Date.now(),
  });
}

let timer: ReturnType<typeof setTimeout> | undefined;
function onScroll(): void {
  clearTimeout(timer);
  timer = setTimeout(remember, 400);
}

async function turnTo(next: number): Promise<void> {
  rank.value = next;
  await nextTick();
  if (box.value) box.value.scrollTop = 0;
  remember();
}

function swap(): void {
  clearTimeout(timer);
  remember();
  emit("swap");
}

onMounted(open);
onBeforeUnmount(() => {
  gone = true;
  // A scroll still waiting to be kept: kept now, while the page is there.
  if (timer !== undefined) {
    clearTimeout(timer);
    remember();
  }
});

const prev = computed(() => content.value?.sections[rank.value - 1] ?? null);
const next = computed(() => content.value?.sections[rank.value + 1] ?? null);
</script>

<template>
  <div class="beside-head">
    <div class="min-w-0 flex-1">
      <p dir="auto" class="beside-title">{{ text.title }}</p>
      <p v-if="section && !single" class="beside-place">{{ sectionLabel(section) }}</p>
      <p v-else-if="text.book && text.book !== text.title" class="beside-place">{{ text.book }}</p>
    </div>
    <button
      type="button"
      class="icon-btn flex-shrink-0"
      :aria-label="t('studyDesk.swap')"
      :title="t('studyDesk.swap')"
      @click="swap"
    >
      <AppIcon name="swap" :size="18" />
    </button>
    <button
      type="button"
      class="icon-btn flex-shrink-0"
      :aria-label="t('studyDesk.closeBeside')"
      :title="t('studyDesk.closeBeside')"
      @click="emit('close')"
    >
      <AppIcon name="x" :size="18" />
    </button>
  </div>
  <div
    ref="box"
    class="reading-scaled min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4 pb-8"
    :style="{ '--reading-scale': readingSize.scale.value }"
    @scroll.passive="onScroll"
  >
    <p v-if="failed" class="text-sm text-text-secondary">{{ t("textReading.loadError") }}</p>
    <div v-else-if="!section" class="skeleton space-y-4" aria-busy="true">
      <div v-for="n in 6" :key="n" class="h-5 w-full rounded bg-black/10 dark:bg-white/10"></div>
    </div>
    <template v-else>
      <TalmudDafText
        v-if="isTalmud"
        :blocks="section.dafBlocks ?? []"
        selectable
        :translation-by-daf="trByDaf"
      />
      <template v-for="(block, index) in blocks" v-else :key="index">
        <p v-if="block.label" class="mt-6 mb-3 text-sm font-semibold text-primary first:mt-0">
          {{ blockLabel(block) }}
        </p>
        <div v-for="(line, k) in block.lines" :key="k" :data-line="block.offset + k" class="mb-4">
          <p dir="rtl" class="beside-he font-hebrew">
            <span v-if="numbered" class="beside-num">{{
              verseNumber(section, block.offset + k, block.offset)
            }}</span
            ><MarkedText :text="line" />
          </p>
          <p v-if="trLines[block.offset + k]" dir="ltr" class="beside-tr">
            <TranslationText :text="trLines[block.offset + k]" />
          </p>
        </div>
      </template>
      <ReadingNav
        v-if="prev || next"
        class="mt-8"
        :prev-label="prev ? t('textReading.previous') : null"
        :next-label="next ? t('textReading.next') : null"
        @prev="turnTo(rank - 1)"
        @next="turnTo(rank + 1)"
      />
    </template>
  </div>
</template>

<style scoped>
/* The book's bar: thin, its name in the headings' font, the rule of a page's
   head under it. */
.beside-head {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0 0.75rem 0.6rem 1.25rem;
  border-bottom: 1px solid var(--color-line);
}
[dir="rtl"] .beside-head {
  padding: 0 1.25rem 0.6rem 0.75rem;
}
.beside-title {
  overflow: hidden;
  font-family: var(--font-display);
  font-size: 1.2rem;
  font-weight: 700;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.beside-place {
  overflow: hidden;
  color: var(--color-text-secondary);
  font-size: 0.8125rem;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The measures of the reader (TextReadingPage): the same book, next door. */
.beside-he {
  font-size: calc(1.5rem * var(--reading-scale, 1));
  line-height: 1.7;
  text-align: justify;
}
.beside-tr {
  margin-top: 0.35rem;
  color: var(--color-text-secondary);
  font-family: var(--font-reading);
  font-size: calc(1.0625rem * var(--reading-scale, 1));
  line-height: 1.65;
  text-align: justify;
  hyphens: auto;
}
.beside-num {
  margin-inline-end: 0.4em;
  font-family: var(--font-sans);
  font-size: max(0.75rem, 0.55em);
  font-weight: 600;
  color: var(--color-primary);
  user-select: none;
}
</style>
