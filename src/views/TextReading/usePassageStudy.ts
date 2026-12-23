import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import {
  clearPassage,
  selectedPassageKey,
  selectPassage,
  usePassageLongPress,
  type CommentarySummary,
} from "../../composables/useReadingSelection";
import { usePassageCommentaries } from "../../composables/usePassageCommentaries";
import type { CommentaryLangPicker } from "../../services/textService";
import { sideBySide } from "../../composables/useSideBySide";
import {
  pickTranslationLang,
  translationLangChoice,
  translationShown,
} from "../../composables/useTranslation";
import { APP_SITE_URL } from "../../config/environment";
import { analyticsService } from "../../services/analyticsService";
import { appendHebrewNumeral } from "../../services/hebrewNumerals";
import type { OpenText } from "./openText";
import type { ReaderScroll } from "./useReaderScroll";

export interface PassageStudyOptions {
  /** The page of Vilna is on the screen: it needs its commentaries at once. */
  showDafPage: Readonly<Ref<boolean>>;
  /** The day of a text in days (the Hochanot), named by the address of a passage. */
  shownDay: Readonly<Ref<{ when: string } | null>>;
  scroll: ReaderScroll;
  /** The path of the chapter open, and the words that say a place in it. */
  readingPath: Readonly<Ref<string>>;
  placeLabel: (section: number | null, line: number) => string;
  isLineBookmarked: (line: number) => boolean;
  toggleBookmarkAt: (line: number) => void;
  /**
   * On the desk, the commentaries come in the volet: opens it, and answers
   * true. False elsewhere: the panel comes over the text.
   */
  showInVolet: () => boolean;
}

/**
 * The passage chosen in the text, and the study of it.
 *
 * A touch on a verse or on a paragraph of an office chooses it, and the bubble
 * of commands comes to rest on it (useReadingSelection): share this passage,
 * read it in phonetics, report a mistake, and the bookmark where the text takes
 * any. The page is what can name a passage and give it an address; the text
 * drawn only knows its line.
 *
 * The study panel, opened from that bubble, then follows the reading: as long
 * as it is open, touching another passage shows its commentaries, without
 * opening a bubble again (see CommentaryPanel.vue and docs/design.md).
 */
export function usePassageStudy(text: OpenText, options: PassageStudyOptions) {
  const { textId, entry, section, sectionParam, positionSection, isLiturgy } = text;
  const { isLineBookmarked, toggleBookmarkAt, placeLabel } = options;
  const { markProgrammaticScroll, verseAt } = options.scroll;
  const { locale } = useI18n();

  // --- The commentaries ---
  // Rashi and Tossafot (gemara), Rashi (parasha) of the chapter open: loaded at
  // the first passage touched or when the page of the daf opens, never before;
  // reading alone does not wait for them (usePassageCommentaries).
  // The translation on: the commentaries that have one (Rashi, the Bartenura)
  // come translated too, in the language the text would take.
  const commentaryLangPicker = computed<CommentaryLangPicker | null>(() => {
    if (!translationShown.value || isLiturgy.value) return null;
    const lang = locale.value;
    const choice = translationLangChoice.value;
    return (available) => pickTranslationLang(available, lang, choice);
  });
  const commentaries = usePassageCommentaries(entry, section, commentaryLangPicker);
  watch(
    () => (options.showDafPage.value ? section.value : null),
    (open) => {
      if (open) void commentaries.ensure();
    },
    { immediate: true },
  );
  const dafMeforshimState = computed<"loading" | "ready" | "error">(() =>
    commentaries.state.value === "ready" || commentaries.state.value === "error"
      ? commentaries.state.value
      : "loading",
  );

  // --- The study panel ---
  /** The line whose commentaries the panel shows; null: closed. */
  const studyLine = ref<number | null>(null);
  let passagesViewed = 0;
  const studyGroups = computed(() =>
    studyLine.value === null ? [] : commentaries.groupsAt(studyLine.value),
  );
  /**
   * The leads of the passage studied, to underline their words in the text:
   * one group per commentator, in the order of his comments (leadRanges).
   */
  const studyLeads = computed(() =>
    studyLine.value === null
      ? null
      : {
          line: studyLine.value,
          leads: studyGroups.value.map((g) => g.comments.map((c) => c.lead).filter(Boolean)),
        },
  );

  /**
   * The bookmark of the passage studied, for the head of the commentaries:
   * while they are open, a touch on a verse no longer brings the bubble that
   * carries it. Null where the text takes none (a tefila is read from the top).
   */
  const studyBookmarked = computed(() => {
    if (studyLine.value === null || isLiturgy.value) return null;
    return isLineBookmarked(studyLine.value);
  });
  function toggleStudyBookmark(): void {
    if (studyLine.value !== null) toggleBookmarkAt(studyLine.value);
  }

  function commentarySummary(line: number): CommentarySummary {
    const state = commentaries.state.value;
    if (state === "error") return { state: "none" };
    if (state !== "ready") return { state: "loading" };
    const counts = commentaries
      .groupsAt(line)
      .map((g) => ({ source: g.source, count: g.comments.length }));
    return counts.length ? { state: "ready", counts } : { state: "none" };
  }

  /**
   * The passage studied stays in view when the panel opens. On a phone, the
   * sheet comes up to half the height: a passage of the lower half would go
   * under it. On a wide screen, the column of text narrows to make room for the
   * commentaries, and the passage, which gets longer, may slip under the bottom
   * of the screen. In both cases it is brought up under the header.
   */
  function keepPassageInView(line: number): void {
    const el = verseAt(line);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    // The top of the sheet, where it really is (in the app, it rests on the tab
    // bar); failing that, half the height.
    const sheetTop =
      document.querySelector(".commentary-panel")?.getBoundingClientRect().top ??
      window.innerHeight * 0.45;
    const visibleBottom = sideBySide.value ? window.innerHeight * 0.9 : sheetTop - 16;
    if (rect.top >= 0 && rect.bottom <= visibleBottom) return;
    markProgrammaticScroll();
    window.scrollBy({ top: rect.top - window.innerHeight * 0.15, behavior: "smooth" });
  }

  function openStudy(line: number): void {
    studyLine.value = line;
    passagesViewed = 1;
    clearPassage();
    // On the desk, the commentaries come in the volet: the text does not move,
    // unless the volet was folded away and takes its half back.
    if (!options.showInVolet()) {
      // After the layout: the column of text may just have narrowed.
      void nextTick(() => requestAnimationFrame(() => keepPassageInView(line)));
    }
    // The commentaries: found, and on which corpus.
    analyticsService.capture("commentaries_opened", {
      corpus: commentaries.corpus.value,
      text_id: entry.value?.id ?? null,
      count: commentaries.groupsAt(line).reduce((n, g) => n + g.comments.length, 0),
    });
  }

  function closeStudy(): void {
    if (studyLine.value === null) return;
    // The panel that follows the reading: does it serve for a passage, or for a
    // whole daf?
    analyticsService.capture("commentaries_closed", { passages_viewed: passagesViewed });
    studyLine.value = null;
  }
  watch([textId, sectionParam], closeStudy);
  onBeforeUnmount(closeStudy);

  // --- The passage chosen ---
  // A long press on a passage is worth a touch: cutting the selection of the
  // system cut the gesture that opened it, and it is given back to the bubble.
  usePassageLongPress();

  /** The passage chosen in the text open, by its line: the text highlights it. */
  const pickedLine = ref<number | null>(null);
  /** The passage highlighted: the one studied, otherwise the one of the bubble. */
  const selectedLine = computed(() => studyLine.value ?? pickedLine.value);
  // Released from elsewhere (a touch out of the text, Escape, the back button):
  // the highlight follows.
  watch(selectedPassageKey, (key) => {
    if (key === null) pickedLine.value = null;
  });
  // A passage of a text is not kept when the next one opens.
  onMounted(clearPassage);
  watch([textId, sectionParam], clearPassage);
  onBeforeUnmount(clearPassage);

  /** The public address that leads back to this passage, and to it alone. */
  function passageUrl(line: number): string {
    // In a text in days, the passage only exists under its day: the address
    // names it, so that who receives it does not fall on another one.
    const day = options.shownDay.value;
    const jour = day ? `&jour=${encodeURIComponent(day.when)}` : "";
    return `${APP_SITE_URL}${options.readingPath.value}?verset=${line}${jour}`;
  }

  /**
   * Where a passage is, in plain words. A book is known by its verse ("Michna
   * Berakhot · Chapitre 2 · verset 14"); an office by the name of its passage, a
   * verse number meaning nothing before a brakha.
   */
  function passagePlace(line: number, label?: string): string {
    const name = entry.value ? appendHebrewNumeral(entry.value.name) : "";
    const where = isLiturgy.value ? (label ?? "") : placeLabel(positionSection.value, line);
    return [name, where].filter(Boolean).join(" · ");
  }

  function pickPassage(passage: { el: HTMLElement; line: number; hebrew: string; label?: string }) {
    // The study panel open follows the reading: the passage touched goes there.
    if (studyLine.value !== null) {
      if (studyLine.value !== passage.line) passagesViewed++;
      studyLine.value = passage.line;
      return;
    }
    const key = `${textId.value}#${positionSection.value ?? 0}#${passage.line}`;
    const withCommentary = commentaries.corpus.value !== null;
    if (withCommentary) void commentaries.ensure();
    selectPassage({
      key,
      el: passage.el,
      hebrew: passage.hebrew,
      place: passagePlace(passage.line, passage.label),
      url: passageUrl(passage.line),
      // A tefila takes no bookmark: it is read from the start.
      bookmarked: isLiturgy.value ? null : isLineBookmarked(passage.line),
      toggleBookmark: () => toggleBookmarkAt(passage.line),
      commentary: withCommentary
        ? { summary: () => commentarySummary(passage.line), open: () => openStudy(passage.line) }
        : undefined,
    });
    // A second touch on the same passage releases it (see selectPassage).
    pickedLine.value = selectedPassageKey.value === key ? passage.line : null;
  }

  /** A verse: its Hebrew text is the line itself. */
  function pickVerse(event: MouseEvent, line: number, hebrew: string) {
    // Right click: the menu of the browser offers to copy, the bubble answers in
    // its place.
    if (event.type === "contextmenu") event.preventDefault();
    pickPassage({ el: event.currentTarget as HTMLElement, line, hebrew });
  }

  return {
    commentaries,
    dafMeforshimState,
    studyLine,
    studyGroups,
    studyLeads,
    studyBookmarked,
    toggleStudyBookmark,
    openStudy,
    closeStudy,
    pickedLine,
    selectedLine,
    passagePlace,
    pickPassage,
    pickVerse,
  };
}

export type PassageStudy = ReturnType<typeof usePassageStudy>;
