<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "./icons/AppIcon.vue";
import BottomSheet from "./BottomSheet.vue";
import PanelResizer from "./PanelResizer.vue";
import TranslationAiNotice from "./TranslationAiNotice.vue";
import TranslationCredit from "./TranslationCredit.vue";
import TranslationText from "./TranslationText.vue";
import { sideBySide } from "../composables/useSideBySide";
import { useSideRail } from "../composables/useSideRail";
import { useOverlay } from "../composables/useOverlayStack";
import { STUDY_MIN, useStudyWidth } from "../composables/useStudyWidth";
import { analyticsService } from "../services/analyticsService";
import { prefersLessMotion } from "../composables/useMotion";
import { COMMENTARY_LABELS, type CommentaryGroup } from "../composables/usePassageCommentaries";
import type { TranslationSource } from "../services/textService";

/**
 * Le panneau d'étude : les commentaires du passage choisi (Rachi, Tossafot),
 * ouvert depuis le bouton « Commentaires » de la bulle d'un passage.
 *
 * Il suit la lecture : tant qu'il est ouvert, toucher un autre passage du
 * texte y montre les commentaires de celui-ci, sans rouvrir de bulle. On
 * étudie ainsi un daf passage après passage, d'un seul geste chaque fois.
 *
 * On a phone (app or site), and on a tablet or an open foldable held in
 * portrait, it is a bottom sheet (BottomSheet.vue) at half height, pulled by
 * its handle to the top of the screen to read a long Tossafot and pushed
 * down to close it (the page keeps its height below the text so that one
 * reads to the end). When the screen has room for two columns and is held
 * in landscape (tablet, open foldable, phone in landscape, computer: see
 * useSideBySide), it is a column on the right of the text, which moves to
 * its left; in the app, against the tabs, on the left when they stand there.
 * Il se ferme aussi d'une croix, d'Échap ou du bouton retour.
 *
 * On the study desk (useStudyDesk) it is the content of a tab of the volet
 * (`embedded`): it has no frame of its own to close, to pull or to resize.
 *
 * While it is open, a touch on a passage shows its commentaries instead of
 * the bubble of commands, and so the bubble's bookmark is out of reach: the
 * head carries it for the passage studied (`bookmarked`), next to the place.
 * Without it, one had to close the commentaries, touch the verse again and
 * use the bubble (owner's report, December 2026, on a tablet's study desk).
 *
 * The column is pulled by its edge on the text's side to give it more or
 * less room (PanelResizer, useStudyWidth); the text next to it follows.
 *
 * With the translation on, a translated commentary (Rashi on the Torah) has
 * its translation under each comment, the AI notice above when it is the
 * French made by AI, and the translator's name below (as at the foot of a
 * text, see docs/traductions.md).
 */
const props = defineProps<{
  /** Où se trouve le passage, en clair : « Daf 2a · passage 3 ». */
  place: string;
  /** Ses commentaires ; vide : le passage n'en a pas. */
  groups: CommentaryGroup[];
  state: "idle" | "loading" | "ready" | "error";
  /** Who translated the commentaries, when they come translated. */
  sources?: TranslationSource[];
  /** Inside the volet of the study desk, which frames it. */
  embedded?: boolean;
  /**
   * The bookmark of the passage studied: null or absent where the text takes
   * none (a tefila), and then no button.
   */
  bookmarked?: boolean | null;
}>();

const emit = defineEmits<{
  (e: "close"): void;
  /** The bookmark of the passage studied is put down or taken off. */
  (e: "toggle-bookmark"): void;
}>();

const { t } = useI18n();

/** The label stays short, like the bubble's; the full name says what it does. */
const bookmarkLabel = computed(() =>
  props.bookmarked ? t("textReading.bookmarkRemove") : t("textReading.bookmarkAdd"),
);
function toggleBookmark(): void {
  analyticsService.capture("passage_action", {
    action: props.bookmarked ? "bookmark_removed" : "bookmark_added",
  });
  emit("toggle-bookmark");
}

const open = ref(!props.embedded);
useOverlay(open, () => emit("close"));

/** Chaque passage repart du haut de ses commentaires (le corps du volet défile). */
const body = ref<HTMLElement | null>(null);
watch(
  () => props.place,
  () => body.value?.closest(".sheet-body")?.scrollTo({ top: 0 }),
);

const isEmpty = computed(() => props.state === "ready" && props.groups.length === 0);

// ---- Moving between commentators -------------------------------------------
// With several commentaries (Bartenura and Tossefot Yom Tov, Rashi and
// Tossafot), a row of tabs at the top of the panel names them: a tap scrolls
// to that commentator, and the tab of the one being read follows the reading.

/** The tabs only show when there is more than one commentator to reach. */
const showNav = computed(() => props.state === "ready" && props.groups.length > 1);
const activeSource = ref<string | null>(null);
const sections = new Map<string, HTMLElement>();
function setSection(source: string, el: unknown): void {
  if (el instanceof HTMLElement) sections.set(source, el);
  else sections.delete(source);
}

/** The panel's scrolling body (BottomSheet), where the commentators follow each other. */
function scroller(): HTMLElement | null {
  return body.value?.closest(".sheet-body") ?? null;
}

/** Room left above a commentator reached from its tab. */
const JUMP_MARGIN = 12;
/** A scroll caused by a tap does not move the tabs on its way down. */
let jumping: ReturnType<typeof setTimeout> | undefined;

function jumpTo(source: string, index: number): void {
  const el = sections.get(source);
  const box = scroller();
  if (!el || !box) return;
  activeSource.value = source;
  clearTimeout(jumping);
  jumping = setTimeout(() => (jumping = undefined), 600);
  const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
  box.scrollTo({
    top: Math.max(0, top - JUMP_MARGIN),
    behavior: prefersLessMotion() ? "auto" : "smooth",
  });
  analyticsService.capture("commentaries_jumped", { source, position: index });
}

/** The commentator being read: the last one whose name has gone past the top. */
function followReading(): void {
  if (!showNav.value || jumping !== undefined) return;
  const box = scroller();
  if (!box) return;
  const limit = box.getBoundingClientRect().top + JUMP_MARGIN * 3;
  let current = props.groups[0]?.source ?? null;
  for (const group of props.groups) {
    const el = sections.get(group.source);
    if (el && el.getBoundingClientRect().top <= limit) current = group.source;
  }
  // At the very bottom, the last commentator is the one read, however short.
  if (box.scrollTop + box.clientHeight >= box.scrollHeight - 2) {
    current = props.groups[props.groups.length - 1]?.source ?? current;
  }
  activeSource.value = current;
}

// Each passage starts again on its first commentator.
watch(
  () => [props.place, props.groups] as const,
  () => {
    activeSource.value = props.groups[0]?.source ?? null;
  },
  { immediate: true },
);

/** The sources of the translation, when the passage shows one. */
const shownSources = computed<TranslationSource[]>(() =>
  props.groups.some((g) => g.comments.some((c) => c.tr)) ? (props.sources ?? []) : [],
);

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape" && !props.embedded) emit("close");
}

// ---- The width of the column, pulled by its edge (PanelResizer) ------------

const studyWidth = useStudyWidth();
const { sideRail } = useSideRail();

function captureResize(): void {
  analyticsService.capture("commentaries_resized", {
    width: studyWidth.chosen.value,
    viewport_width: window.innerWidth,
  });
}
function onResized(): void {
  studyWidth.commit();
  captureResize();
}
function resetWidth(): void {
  studyWidth.reset();
  captureResize();
}

let scrollBox: HTMLElement | null = null;
onMounted(() => {
  scrollBox = scroller();
  scrollBox?.addEventListener("scroll", followReading, { passive: true });
  window.addEventListener("keydown", onKeydown);
});
onBeforeUnmount(() => {
  open.value = false;
  clearTimeout(jumping);
  scrollBox?.removeEventListener("scroll", followReading);
  window.removeEventListener("keydown", onKeydown);
});
</script>

<template>
  <BottomSheet
    class="commentary-panel"
    :class="{ 'in-volet': embedded }"
    v-bind="embedded ? { role: 'region', 'aria-modal': undefined } : {}"
    :label="t('textReading.commentaries.title')"
    :snaps="[0.55, 0.92]"
    :docked="sideBySide || embedded"
    @close="emit('close')"
  >
    <template #header>
      <PanelResizer
        v-if="sideBySide && !embedded"
        :edge="sideRail === 'left' ? 'right' : 'left'"
        :min="STUDY_MIN"
        :label="t('textReading.commentaries.resize')"
        :hint="t('textReading.commentaries.resizeHint')"
        @preview="studyWidth.preview"
        @commit="onResized"
        @reset="resetWidth"
      />
      <header class="commentary-head" :class="{ 'has-nav': showNav }">
        <div class="min-w-0">
          <p class="commentary-place">{{ place }}</p>
        </div>
        <button
          v-if="typeof bookmarked === 'boolean'"
          type="button"
          class="btn btn-sm btn-soft commentary-bookmark shrink-0"
          :class="{ 'is-set': bookmarked }"
          :aria-pressed="bookmarked"
          :aria-label="bookmarkLabel"
          :title="bookmarkLabel"
          data-sheet-nodrag
          @click="toggleBookmark"
        >
          <AppIcon name="bookmark" :size="15" />
          {{ t("textReading.selection.bookmark") }}
        </button>
        <button
          v-if="!embedded"
          type="button"
          class="icon-btn shrink-0"
          :aria-label="t('common.close')"
          @click="emit('close')"
        >
          <AppIcon name="x" :size="18" />
        </button>
      </header>
      <!-- Several commentators: one tab each, to go from one to the other. -->
      <div v-if="showNav" class="commentary-nav-wrap">
        <nav
          class="commentary-nav"
          data-sheet-nodrag
          :aria-label="t('textReading.commentaries.nav')"
        >
          <button
            v-for="(group, index) in groups"
            :key="group.source"
            type="button"
            class="commentary-tab"
            :class="{ 'is-active': activeSource === group.source }"
            :aria-current="activeSource === group.source ? 'true' : undefined"
            @click="jumpTo(group.source, index)"
          >
            {{ t(COMMENTARY_LABELS[group.source]) }}
            <span class="commentary-tab-count">{{ group.comments.length }}</span>
          </button>
        </nav>
      </div>
    </template>

    <div ref="body" class="commentary-body">
      <!-- Loading: gray shapes where a commentator's name and its first
           lines will be (`.skeleton` waits before it shows), the sentence
           kept for screen readers. -->
      <div v-if="state === 'loading' || state === 'idle'" aria-busy="true">
        <p class="sr-only" role="status">{{ t("textReading.commentaries.loading") }}</p>
        <div class="skeleton space-y-3" aria-hidden="true">
          <div class="h-5 w-24 rounded bg-black/10 dark:bg-white/10"></div>
          <div class="h-4 w-full rounded bg-black/10 dark:bg-white/10"></div>
          <div class="h-4 w-11/12 rounded bg-black/10 dark:bg-white/10"></div>
          <div class="h-4 w-2/3 rounded bg-black/10 dark:bg-white/10"></div>
        </div>
      </div>
      <p v-else-if="state === 'error'" class="commentary-note">
        {{ t("textReading.commentaries.error") }}
      </p>
      <p v-else-if="isEmpty" class="commentary-note">
        {{ t("textReading.commentaries.none") }}
      </p>
      <template v-else>
        <!-- The translation's translator, then the AI notice, above the
             comments they concern. -->
        <div v-if="shownSources.length" class="commentary-translation">
          <TranslationCredit :sources="shownSources" />
          <TranslationAiNotice :sources="shownSources" />
        </div>
        <section
          v-for="group in groups"
          :key="group.source"
          :ref="(el) => setSection(group.source, el)"
          class="commentary-group"
        >
          <h3 class="commentary-source">
            {{ t(COMMENTARY_LABELS[group.source]) }}
          </h3>
          <div v-for="(comment, i) in group.comments" :key="i" class="commentary-item">
            <p dir="rtl" class="commentary-text font-hebrew">
              <span v-if="comment.n" class="commentary-number">{{ comment.n }}</span>
              <b v-if="comment.lead" class="commentary-lead">{{ comment.lead }}</b>
              {{ comment.text }}
            </p>
            <p v-if="comment.tr" dir="ltr" class="commentary-tr">
              <TranslationText :text="comment.tr" />
            </p>
          </div>
        </section>
      </template>
      <p class="commentary-hint">{{ t("textReading.commentaries.hint") }}</p>
    </div>
  </BottomSheet>
</template>

<style scoped>
/* A wide screen: the panel becomes a column on the right, under the header,
   over the whole height (the page stands on its left, see TextReadingPage),
   `--study-width` wide (main.css). */
.commentary-panel.sheet-docked {
  inset: calc(var(--safe-top, 0px) + var(--navbar-height, 4rem)) var(--edge-right) 0 auto;
  z-index: 46;
  width: var(--study-width);
  max-height: none;
  border-radius: var(--radius-xl) 0 0 0;
  animation: none;
}

/* In the app, on a tablet: the column stops above the tab bar (its height,
   plus the gesture area). */
:global(.native-app .commentary-panel.sheet-docked) {
  bottom: calc(var(--tab-bar-height) + var(--safe-bottom, 0px));
  border-radius: var(--radius-xl) 0 0 var(--radius-xl);
}
/* With the side rail, no bar under the column: it goes down to the edge of
   the screen, against the rail, on whichever side it stands. */
:global(.native-app[data-side-rail] .commentary-panel.sheet-docked) {
  bottom: 0;
  max-height: none;
  border-radius: var(--radius-xl) 0 0 0;
}
:global(.native-app[data-side-rail="left"] .commentary-panel.sheet-docked) {
  right: auto;
  left: var(--edge-left);
  border-radius: 0 var(--radius-xl) 0 0;
}

/* In the volet of the study desk: no place nor surface of its own, it fills
   what the tabs leave. Written on the root too, to win over the rules above
   that place the column. */
:global(:root .commentary-panel.sheet-docked.in-volet) {
  position: static;
  inset: auto;
  z-index: auto;
  flex: 1;
  width: auto;
  min-height: 0;
  max-height: none;
  padding-bottom: 0;
  border-radius: 0;
  background: none;
  box-shadow: none;
}

.commentary-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.4rem 1rem 0.6rem 1.25rem;
  border-bottom: 1px solid color-mix(in srgb, var(--color-text-primary) 8%, transparent);
}

/* The bookmark of the passage studied: tinted once it is put down, as in the
   bubble, where the colour says it is there. */
.commentary-bookmark.is-set {
  color: var(--color-primary);
}

.sheet-docked .commentary-head {
  padding-top: 0.9rem;
}

/* The place, what the panel is open on, is the head's only line: the sheet
   needs no "Comments" above it (its accessible label keeps the word). */
.commentary-place {
  margin-top: 0.1rem;
  font-size: 1rem;
  font-weight: 700;
  line-height: 1.3;
  color: var(--color-text-primary);
}

/* The commentators, one tab each, under the place: the segmented control of
   the reading menu (a tinted track, the active one on a surface pill). It
   scrolls sideways when the names do not fit, without dragging the sheet. */
/* Under the place, the tabs take the header's rule below them. */
.commentary-head.has-nav {
  padding-bottom: 0.5rem;
  border-bottom: 0;
}

.commentary-nav-wrap {
  padding: 0 1rem 0.6rem 1.25rem;
  border-bottom: 1px solid color-mix(in srgb, var(--color-text-primary) 8%, transparent);
}

.commentary-nav {
  display: flex;
  gap: 0.25rem;
  padding: 0.125rem;
  overflow-x: auto;
  scrollbar-width: none;
  touch-action: pan-x;
  border-radius: var(--radius-btn);
  background-color: color-mix(in srgb, var(--color-text-primary) 6%, transparent);
}

.commentary-nav::-webkit-scrollbar {
  display: none;
}

.commentary-tab {
  display: inline-flex;
  flex: 1 0 auto;
  align-items: baseline;
  justify-content: center;
  gap: 0.35rem;
  min-height: 2.25rem;
  padding: 0.4rem 0.85rem;
  border-radius: var(--radius-segment);
  font-size: 0.85rem;
  font-weight: 600;
  white-space: nowrap;
  color: var(--color-text-secondary);
  transition:
    background-color 0.2s ease,
    color 0.2s ease,
    box-shadow 0.2s ease;
}

.commentary-tab.is-active {
  background-color: var(--color-surface);
  color: var(--color-primary);
  box-shadow: var(--shadow-card);
}

.commentary-tab:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: -2px;
}

.commentary-tab-count {
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  opacity: 0.75;
}

@media (prefers-reduced-motion: reduce) {
  .commentary-tab {
    transition: none;
  }
}

/* Le corps du volet défile (BottomSheet) : ici, la marge du texte seulement. */
.commentary-body {
  padding: 1rem 1.25rem 1.5rem;
}

/* Each commentator opens with its name, a full-width rule above it after
   the first: Rashi and Tossafot read as two parts. */
.commentary-group + .commentary-group {
  margin-top: 1.5rem;
  padding-top: 1.25rem;
  border-top: 1px solid var(--color-line-strong);
}

.commentary-source {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  font-size: 1.05rem;
  font-weight: 700;
  color: var(--color-text-primary);
}

/* One comment (a dibbour hamat'hil and what follows), then a fine rule
   before the next: a long Rashi no longer reads as a single block. */
.commentary-item {
  padding: 0.85rem 0;
}

.commentary-item + .commentary-item {
  border-top: 1px solid var(--color-line);
}

.commentary-item:last-child {
  padding-bottom: 0;
}

/* The commentary follows the reading size: it is a text one studies, not a
   label. One step below the verse of the reader (1.5 rem), and justified
   like it. */
.commentary-text {
  font-size: calc(1.25rem * var(--reading-scale, 1));
  line-height: 1.8;
  text-align: justify;
  color: var(--color-text-primary);
}

/* The words of the verse being commented: what the eye looks for first, in
   the theme color like the verse numbers. */
.commentary-lead {
  font-weight: 700;
  color: var(--color-primary);
}

/* The comment's own number (seif katan), written like a verse number in the
   reader: the same small figure, in the theme color. */
.commentary-number {
  margin-inline-end: 0.4em;
  font-family: var(--font-sans);
  font-size: max(0.75rem, 0.55em);
  font-weight: 600;
  color: var(--color-primary);
  user-select: none;
}

/* The translation under its comment: the reading font, one step below the
   Hebrew, in the secondary color like the translation under a verse. */
.commentary-tr {
  margin-top: 0.5rem;
  font-family: var(--font-reading);
  font-size: calc(1rem * var(--reading-scale, 1));
  line-height: 1.65;
  text-align: justify;
  text-align-last: left;
  hyphens: auto;
  color: var(--color-text-secondary);
}

.commentary-translation {
  display: grid;
  gap: 0.25rem;
  margin-bottom: 1rem;
}

.commentary-note,
.commentary-hint {
  font-size: 0.85rem;
  line-height: 1.5;
  color: var(--color-text-secondary);
}

.commentary-hint {
  margin-top: 1.25rem;
}
</style>
