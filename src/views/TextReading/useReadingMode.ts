import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { analyticsService } from "../../services/analyticsService";
import { hasNiqqud } from "../../services/hebrewTransliteration";
import { readingModeOptions, usePageForm } from "../../composables/usePageForm";
import type { OpenText } from "./openText";

/** The display chosen in the toolbar or in the menu. */
export type ReadingMode = "hebrew" | "page" | "phonetic";

/**
 * How the Hebrew is shown: line by line, in the form of its page (pageForm.ts:
 * the page of Vilna for a gemara, the Sefer Torah for a parasha), or in
 * phonetics. The page form is kept on the device (usePageForm); phonetics has
 * no page form, and goes before it as long as it is read.
 */
export function useReadingMode(text: OpenText) {
  const { t } = useI18n();
  const pageForm = usePageForm();

  const showPhonetic = ref(false);
  // Phonetics is a reading aid that shows little: measured, to know whether it
  // is found and used.
  watch(showPhonetic, (enabled) => {
    analyticsService.capture("phonetic_toggled", { enabled });
  });
  const canTransliterate = computed(
    () => text.section.value?.he.some((line) => hasNiqqud(line)) ?? false,
  );

  const pageFormKind = computed<"daf" | "scroll" | null>(() => {
    const section = text.section.value;
    if (!section) return null;
    if (text.content.value?.type === "Talmud Bavli" && section.dafBlocks?.length) return "daf";
    if (section.scrollMarks?.length) return "scroll";
    return null;
  });
  const showPageForm = computed(
    () => pageFormKind.value !== null && pageForm.enabled.value && !showPhonetic.value,
  );
  /** The page of Vilna is on the screen, its commentaries around it. */
  const showDafPage = computed(() => showPageForm.value && pageFormKind.value === "daf");

  const readingMode = computed<ReadingMode>(() =>
    showPhonetic.value ? "phonetic" : showPageForm.value ? "page" : "hebrew",
  );
  const modeOptions = computed(() =>
    readingModeOptions(t, { pageForm: pageFormKind.value, phonetic: canTransliterate.value }),
  );

  function setReadingMode(mode: ReadingMode): void {
    if (mode === readingMode.value) return;
    if (mode === "phonetic") {
      showPhonetic.value = true;
      return;
    }
    showPhonetic.value = false;
    const on = mode === "page";
    if (pageFormKind.value && pageForm.enabled.value !== on) {
      pageForm.set(on);
      // A new form of reading: is it found, and on which corpus does it serve?
      analyticsService.capture("page_form_toggled", {
        enabled: on,
        form: pageFormKind.value,
        text_id: text.entry.value?.id ?? null,
      });
    }
  }

  return {
    showPhonetic,
    canTransliterate,
    pageFormKind,
    showPageForm,
    showDafPage,
    readingMode,
    modeOptions,
    setReadingMode,
  };
}
