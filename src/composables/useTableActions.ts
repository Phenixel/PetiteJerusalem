import { useI18n } from "vue-i18n";
import { analyticsService } from "../services/analyticsService";
import { useConfirm } from "./useConfirm";
import { clearTable, removeFromTable, restoreOnTable, useReadingTable } from "./useReadingTable";
import type { TableText } from "./useReadingTable";
import { useToast } from "./useToast";

/**
 * What one does to the books set aside, the same from the table's sheet
 * (ReadingTableSheet) and from the tab of the study desk (StudyTable).
 */
export function useTableActions() {
  const { t } = useI18n();
  const toast = useToast();
  const { confirm } = useConfirm();
  const { texts } = useReadingTable();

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

  return { remove, clearAll };
}
