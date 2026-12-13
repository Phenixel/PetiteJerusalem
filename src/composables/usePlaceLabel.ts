import { useI18n } from "vue-i18n";
import type { TextStudyJsonEntry } from "../models/models";
import { placeLabel as describePlace, type TextContent } from "../services/textService";
import { useTextLabels } from "./useTextLabels";

/**
 * A place in a library text, in words: "Chapitre 2 (ב) · 3e montée ·
 * verset 14"; in the Mishna, "Chapitre 2 (ב) · michna 3"; in halakha,
 * "Siman 242 · séif 1". The same words for the reader and for the book read
 * next to it (StudyBeside).
 */
export function usePlaceLabel() {
  const { t } = useI18n();
  const { headingLabel } = useTextLabels();

  return function placeLabel(
    entry: TextStudyJsonEntry | null,
    content: TextContent | null,
    section: number | null,
    line: number,
  ): string {
    const type = String(entry?.type);
    return describePlace(
      content?.sections ?? [],
      section,
      line,
      (n) =>
        type === "Mishna"
          ? t("textReading.mishnaN", { n })
          : type === "Halakha"
            ? t("textReading.seifN", { n })
            : t("textReading.verseN", { n }),
      headingLabel,
      (n) => t("textReading.passageN", { n }),
    );
  };
}
