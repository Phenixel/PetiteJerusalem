import { computed, ref, watch, type ComputedRef, type Ref } from "vue";
import { i18n } from "../i18n";
import { devicePreference } from "../services/devicePreference";
import { largeLandscape, useSideRail, type SideRail } from "./useSideRail";

/**
 * The study desk: a text being read on a large screen held in landscape (an
 * open foldable, a tablet), in the app. The screen is split in the middle,
 * where a foldable folds. The text stands on one side and never moves; on
 * the other, one volet (StudyVolet.vue) with three tabs: the chapters of the
 * book, the commentaries of the passage, the books set aside.
 *
 * Everything the phone lays over the text (the list of chapters on a page of
 * its own, the commentaries in a sheet, the table in another) comes in that
 * volet, one at a time, and each command exists once on the screen.
 *
 * Folded away, the volet leaves the whole width to the text.
 *
 * In portrait, on a phone and on the site, there is no desk: nothing here is
 * ever on. See docs/design.md, "The study desk".
 *
 * The state lives outside the components: the reading page, the table's bar
 * at the bottom of the app (which the third tab replaces) and the table's
 * tab share it, and the volet stays as it was from one book to the next.
 */
export type DeskTab = "chapters" | "comments" | "table";

/** The volet open or folded away: a habit of the device. */
const store = devicePreference(
  "pj-study-volet",
  (raw) => (raw === "open" ? true : raw === "folded" ? false : null),
  (open: boolean) => (open ? "open" : "folded"),
);
const unfolded = ref(store.read() ?? true);
let restored = false;

/** A text that can be studied is on the screen (TextReadingPage). */
const reading = ref(false);
/** The tab asked for; a text without commentaries does not show that one. */
const tab = ref<DeskTab>("chapters");
/** The book of the table read in the volet, next to the one being read. */
const besideKey = ref<string | null>(null);

const onDesk = computed(() => reading.value && largeLandscape.value);
const voletOpen = computed(() => onDesk.value && unfolded.value);

/**
 * The volet stands against the tabs, whichever side they are on: all that is
 * touched on one side of the screen, the text alone on the other. The tabs
 * stand where a line of the interface starts, except on an open foldable
 * iPhone, whose own column is on the right.
 */
const { sideRail } = useSideRail();
const deskSide = computed<SideRail>(
  () =>
    sideRail.value ??
    ((i18n.global.locale as unknown as { value: string }).value === "he" ? "right" : "left"),
);
const voletSide = computed<SideRail | null>(() => (voletOpen.value ? deskSide.value : null));

/** Published on the document: main.css keeps that half from the page. */
watch(
  voletSide,
  (side) => {
    if (typeof document === "undefined") return;
    if (side) document.documentElement.dataset.studyVolet = side;
    else delete document.documentElement.dataset.studyVolet;
  },
  { flush: "sync" },
);

/** The reading page says whether it holds a text to study. */
export function setDeskReading(on: boolean): void {
  reading.value = on;
  if (on && !restored) {
    restored = true;
    if (store.read() === null) {
      void store.restore().then((saved) => {
        if (saved !== null) unfolded.value = saved;
      });
    }
  }
}

export function setVoletOpen(open: boolean): void {
  if (unfolded.value === open) return;
  unfolded.value = open;
  store.write(open);
}

export function showDeskTab(next: DeskTab): void {
  tab.value = next;
}

/** Opens a book of the table in the volet; null closes it. */
export function readBeside(key: string | null): void {
  besideKey.value = key;
}

/** The text is read on the desk: its volet replaces the sheets and the table's bar. */
export const deskShown = onDesk;

export function useStudyDesk(): {
  onDesk: ComputedRef<boolean>;
  voletOpen: ComputedRef<boolean>;
  /** The side of the screen the volet stands on, open or folded away. */
  deskSide: ComputedRef<SideRail>;
  tab: Ref<DeskTab>;
  besideKey: Ref<string | null>;
} {
  return { onDesk, voletOpen, deskSide, tab, besideKey };
}

/** For the tests: back to a first opening. */
export function resetStudyDeskForTests(): void {
  reading.value = false;
  unfolded.value = true;
  tab.value = "chapters";
  besideKey.value = null;
}
