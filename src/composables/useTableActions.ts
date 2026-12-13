import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import { analyticsService } from "../services/analyticsService";
import { useConfirm } from "./useConfirm";
import {
  clearTable,
  openFromTable,
  removeFromTable,
  restoreOnTable,
  useReadingTable,
} from "./useReadingTable";
import type { TableText } from "./useReadingTable";
import { useToast } from "./useToast";

export const LIBRARY_PATH = "/bibliotheque";

/** Where a book was touched, and on the desk, the side it opens on. */
type OpenedFrom = { from: "bar" | "table" } | { from: "desk"; side: "text" | "volet" };

/**
 * What one does to the books set aside, the same from the table's sheet
 * (ReadingTableSheet) and from the tab of the study desk (StudyTable); the
 * bar (ReadingTableBar) opens them too.
 */
export function useTableActions() {
  const { t } = useI18n();
  const toast = useToast();
  const { confirm } = useConfirm();
  const router = useRouter();
  const { texts, openKey } = useReadingTable();

  function captureOpened(text: TableText, where: OpenedFrom): void {
    analyticsService.capture("reading_table_text_opened", {
      text_id: text.key,
      corpus: text.corpus,
      texts_count: texts.value.length,
      was_open: text.key === openKey.value,
      ...where,
    });
  }

  /** Opens a book in the reader, at the page it was left at. */
  function open(text: TableText, where: OpenedFrom): void {
    captureOpened(text, where);
    openFromTable(text.key, router);
  }

  /** To the library, to look for another text. */
  function goToLibrary(): void {
    analyticsService.capture("reading_table_library_opened", { texts_count: texts.value.length });
    void router.push(LIBRARY_PATH);
  }

  /**
   * Taken off at a touch, without asking: the message that says so carries
   * « Annuler » for a few seconds, which puts the text back at its place.
   */
  function remove(text: TableText): void {
    const index = texts.value.findIndex((one) => one.key === text.key);
    analyticsService.capture("reading_table_text_removed", {
      text_id: text.key,
      texts_count: texts.value.length - 1,
    });
    removeFromTable(text.key);
    toast.undoable(t("common.removedNamed", { name: text.title }), () => {
      restoreOnTable(text, index);
      analyticsService.capture("removal_undone", { what: "reading_table_text" });
    });
  }

  async function clearAll(): Promise<void> {
    const accepted = await confirm({
      title: t("readingTable.clearTitle"),
      message: t("readingTable.clearMessage"),
      confirmLabel: t("readingTable.clearConfirm"),
    });
    if (!accepted) return;
    analyticsService.capture("reading_table_cleared", { texts_count: texts.value.length });
    clearTable();
  }

  return { open, captureOpened, remove, clearAll, goToLibrary };
}
