import { computed, nextTick, onBeforeUnmount, ref, watch, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import type { RouteLocationNormalizedLoaded } from "vue-router";
import type { DeskChapter } from "../../components/studyDesk/StudyChapters.vue";
import type { TextStudyJsonEntry } from "../../models/models";
import {
  incipit,
  scrollToBlockAnchor,
  setReadingHeader,
  useSectionPosition,
  type ReadingNavSection,
} from "../../composables/useReadingNav";
import {
  readBeside,
  setVoletOpen,
  showDeskTab,
  useStudyDesk,
  type DeskTab,
} from "../../composables/useStudyDesk";
import { useDeskWidth } from "../../composables/useStudyWidth";
import { useTextLabels } from "../../composables/useTextLabels";
import { latinName } from "../../content/etudeTexts";
import { analyticsService } from "../../services/analyticsService";
import type { OpenText } from "./openText";
import type { PassageStudy } from "./usePassageStudy";
import type { ReaderScroll } from "./useReaderScroll";

export interface StudyVoletOptions {
  route: RouteLocationNormalizedLoaded;
  scroll: ReaderScroll;
  study: PassageStudy;
  /** The page of Vilna is on the screen, its commentaries already around it. */
  showDafPage: Readonly<Ref<boolean>>;
  /** The divisions of the chapter open, as in the reading menu. */
  navSections: Readonly<Ref<ReadingNavSection[]>>;
  /** The texts of the same kind, in the order of the catalog. */
  siblings: Readonly<Ref<TextStudyJsonEntry[]>>;
  goToSection: (index: number, replace: boolean) => void;
  goToText: (target: TextStudyJsonEntry) => void;
}

/**
 * What the first tab lists: the chapters of a book read chapter by chapter;
 * the psalms; otherwise the divisions of a text that holds on one page (the
 * aliyot of a parasha, the chapters of a prophet), or, when it has none, the
 * texts next to it.
 */
type ChapterKind = "sections" | "landmarks" | "texts";

/**
 * The volet of the study desk (useStudyDesk), on a large screen held in
 * landscape: its three tabs, the chapters, the commentaries and the books set
 * aside; its edge, which is pulled; and the title of the book, which stays at
 * the top of the text beside it.
 */
export function useStudyVolet(text: OpenText, options: StudyVoletOptions) {
  const { textId, entry, content, section, sectionParam, positionSection } = text;
  const { navSections, study } = options;
  const { commentaries, studyLine } = study;
  const { markProgrammaticScroll, firstVisibleVerse } = options.scroll;
  const { t } = useI18n();
  const { sectionLabel } = useTextLabels();
  const { onDesk, voletOpen, tab: deskTab, besideKey } = useStudyDesk();

  /** The text has commentaries, and not already around it (the page of Vilna). */
  const hasCommentaries = computed(
    () => commentaries.corpus.value !== null && !options.showDafPage.value,
  );
  /** The tab shown: a text without commentaries falls back on its chapters. */
  const voletTab = computed<DeskTab>(() =>
    deskTab.value === "comments" && section.value && !hasCommentaries.value
      ? "chapters"
      : deskTab.value,
  );

  // --- The chapters ---
  const isTehilim = computed(() => String(entry.value?.type) === "Tehilim");
  const chapterKind = computed<ChapterKind>(() =>
    !text.isSingleSection.value
      ? "sections"
      : !isTehilim.value && navSections.value.length > 1
        ? "landmarks"
        : "texts",
  );
  const neighbors = computed(() =>
    isTehilim.value
      ? options.siblings.value
      : options.siblings.value.filter((one) => one.livre === entry.value?.livre),
  );
  /** The first words of a chapter, without the point or the comma they stop on. */
  const opening = (line: string | undefined): string =>
    incipit(line ?? "", 4).replace(/[\s.,:;…]+$/u, "");
  const chapterItems = computed<DeskChapter[]>(() => {
    if (!content.value) return [];
    if (chapterKind.value === "sections") {
      return content.value.sections.map((one) => ({
        id: String(one.index),
        label: sectionLabel(one),
        excerpt: opening(one.he[0]),
      }));
    }
    if (chapterKind.value === "landmarks") {
      const lines = section.value?.he ?? [];
      return navSections.value.map((one) => ({
        id: one.anchor,
        label: one.label,
        excerpt: opening(lines[one.offset]),
      }));
    }
    return neighbors.value.map((one) => ({ id: String(one.id), label: latinName(one) }));
  });
  const { current: currentLandmark } = useSectionPosition(() =>
    voletOpen.value && chapterKind.value === "landmarks" ? navSections.value : [],
  );
  const currentChapter = computed(() =>
    chapterKind.value === "sections"
      ? (sectionParam.value?.toString() ?? null)
      : chapterKind.value === "landmarks"
        ? (currentLandmark.value?.anchor ?? navSections.value[0]?.anchor ?? null)
        : textId.value,
  );
  const chaptersLabel = computed(() => {
    if (isTehilim.value) return t("studyDesk.psalms");
    const kinds =
      chapterKind.value === "sections" ? content.value?.sections : section.value?.blocks;
    const heading = kinds?.[0]?.heading?.kind;
    // The book still on its way: the name it will have, rather than one that changes.
    if (!content.value && (entry.value?.totalSections ?? 1) > 1) return t("studyDesk.chapters");
    if (heading === "chapter" || heading === "chapterDaf") return t("studyDesk.chapters");
    return t("studyDesk.contents");
  });

  /** A chapter touched in the volet: the text changes, the volet stays. */
  function pickChapter(id: string) {
    if (id === currentChapter.value && chapterKind.value !== "landmarks") return;
    if (chapterKind.value === "sections") {
      options.goToSection(Number(id), true);
    } else if (chapterKind.value === "landmarks") {
      scrollToBlockAnchor(id);
    } else {
      const target = neighbors.value.find((one) => String(one.id) === id);
      if (target) options.goToText(target);
    }
  }

  // --- The tabs, and the volet folded away ---
  const voletTabs = computed(() => [
    { id: "chapters", label: chaptersLabel.value },
    ...(hasCommentaries.value
      ? [{ id: "comments", label: t("textReading.commentaries.title") }]
      : []),
    { id: "table", label: t("studyDesk.table") },
  ]);

  function pickDeskTab(next: DeskTab) {
    if (next !== deskTab.value) analyticsService.capture("study_desk_tab_opened", { tab: next });
    showDeskTab(next);
  }

  /**
   * Folds the volet away, or brings it back. The text takes the whole width,
   * or leaves half of it: the verse at the top of the screen stays there.
   */
  function unfoldVolet(open: boolean): void {
    if (open === voletOpen.value) return;
    const keep = holdVerse();
    setVoletOpen(open);
    void nextTick(keep);
  }
  /** Takes the verse at the top of the screen; called, puts it back there. */
  function holdVerse(): () => void {
    const verse = window.scrollY > 0 ? firstVisibleVerse() : null;
    const top = verse?.getBoundingClientRect().top ?? 0;
    return () => {
      if (!verse?.isConnected) return;
      const shift = verse.getBoundingClientRect().top - top;
      if (Math.abs(shift) < 1) return;
      markProgrammaticScroll();
      window.scrollBy({ top: shift });
    };
  }
  function toggleVolet(open: boolean) {
    analyticsService.capture("study_volet_toggled", { open });
    unfoldVolet(open);
  }

  /** The book just set aside: the list of the books, open. */
  function showTable() {
    readBeside(null);
    pickDeskTab("table");
    unfoldVolet(true);
  }

  // The edge of the volet pulled: the lines of the text wrap anew under the
  // finger, around the same verse from one end of the gesture to the other.
  const deskWidth = useDeskWidth();
  let keepVerse: (() => void) | null = null;
  function resizeVolet(width: number) {
    keepVerse ??= holdVerse();
    deskWidth.preview(width);
    keepVerse();
  }
  function voletResized() {
    keepVerse = null;
    deskWidth.commit();
    captureVoletWidth();
  }
  function resetVoletWidth() {
    const keep = holdVerse();
    deskWidth.reset();
    keep();
    captureVoletWidth();
  }
  function captureVoletWidth() {
    analyticsService.capture("study_volet_resized", {
      width: deskWidth.chosen.value,
      viewport_width: window.innerWidth,
    });
  }

  // --- The commentaries ---
  /** The commentaries are the tab in view: the text is studied passage by passage. */
  const studying = computed(() => voletOpen.value && voletTab.value === "comments");
  /** The last passage studied, to come back to it from another tab. */
  let lastStudied: { place: string; line: number } | null = null;
  const studyPlace = () => `${textId.value}#${positionSection.value ?? 0}`;
  watch(studyLine, (line) => {
    if (line !== null) lastStudied = { place: studyPlace(), line };
  });

  // The tab opened by hand, or a chapter that arrives while it is in view: the
  // commentaries are those of the passage left there, of the one the address
  // names, of the first verse on the screen otherwise. The tab left, or the
  // volet folded away, a touch on a verse opens its commands again.
  watch(
    [studying, section],
    ([on, open]) => {
      if (!on) {
        if (onDesk.value) study.closeStudy();
        return;
      }
      if (!open || studyLine.value !== null || !text.isLoaded()) return;
      void commentaries.ensure();
      const named = Number(options.route.query.verset ?? Number.NaN);
      study.openStudy(
        lastStudied?.place === studyPlace()
          ? lastStudied.line
          : Number.isInteger(named) && named >= 0 && named < open.he.length
            ? named
            : Number(firstVisibleVerse()?.dataset.line ?? 0),
      );
    },
    { flush: "post", immediate: true },
  );
  // The device turned to landscape with the commentaries in their sheet: they
  // go on in the volet.
  watch(onDesk, (desk) => {
    if (desk && studyLine.value !== null) {
      showDeskTab("comments");
      setVoletOpen(true);
    }
  });
  // The book read in the volet opened on the text's side: one copy is enough.
  watch(textId, (id) => {
    if (besideKey.value === id) readBeside(null);
  });

  // --- The title over the text ---
  // It stays at the top, over what scrolls: what has to come to rest under it
  // must know its height.
  const head = ref<HTMLElement | null>(null);
  let headSizes: ResizeObserver | null = null;
  watch(
    [head, onDesk],
    ([el, desk]) => {
      headSizes?.disconnect();
      headSizes = null;
      // Elsewhere than on the desk, it goes by with the text.
      if (!el || !desk) {
        setReadingHeader(null);
        return;
      }
      // Its height, and the system area it rests under when it is stuck.
      const measure = () =>
        setReadingHeader(el.offsetHeight + (parseFloat(getComputedStyle(el).top) || 0) + 8);
      measure();
      if (typeof ResizeObserver !== "undefined") {
        headSizes = new ResizeObserver(measure);
        headSizes.observe(el);
      }
    },
    { flush: "post" },
  );
  onBeforeUnmount(() => {
    headSizes?.disconnect();
    setReadingHeader(null);
  });

  return {
    head,
    voletTab,
    voletTabs,
    pickDeskTab,
    chapterItems,
    chaptersLabel,
    currentChapter,
    pickChapter,
    unfoldVolet,
    toggleVolet,
    showTable,
    resizeVolet,
    voletResized,
    resetVoletWidth,
    studying,
  };
}
