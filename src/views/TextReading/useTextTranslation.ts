import { computed, ref, shallowRef, watch, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import {
  linesByDaf,
  loadTranslation,
  translationLangs,
  type TextTranslation,
} from "../../services/textService";
import {
  pickTranslationLang,
  setTranslationShown,
  translationLangChoice,
  translationShown,
} from "../../composables/useTranslation";
import type { OpenText } from "./openText";

/**
 * Under the Hebrew, the translation of the text when it has one (see
 * docs/traductions.md): in the language chosen, failing that the one of the
 * interface, failing that the one there is. Not on a tefila: the sidour is
 * prayed in Hebrew, and its texts have no translation aligned with them.
 *
 * `hidden`: the form of the page (the page of Vilna, the tikoun) shows no
 * translation, and the command is not offered there.
 */
export function useTextTranslation(text: OpenText, hidden: Readonly<Ref<boolean>>) {
  const { t, locale } = useI18n();
  const { textId } = text;

  const langs = ref<string[]>([]);
  // Replaced as a whole, like the content of the text.
  const translation = shallowRef<TextTranslation | null>(null);
  /** The text `translation` is the translation of. */
  const translationTextId = ref<string | null>(null);
  const translationFailed = ref(false);

  const translationLang = computed(() =>
    pickTranslationLang(langs.value, locale.value, translationLangChoice.value),
  );
  const canTranslate = computed(
    () => !text.isLiturgy.value && translationLang.value !== null && !hidden.value,
  );
  const showTranslation = computed(() => canTranslate.value && translationShown.value);

  /** The translated lines of the section read, aligned with `he` (empty without translation). */
  const trLines = computed<string[]>(() => {
    const section = text.section.value;
    const tr = translation.value;
    if (!showTranslation.value || !section || !tr || translationTextId.value !== textId.value) {
      return [];
    }
    return tr.sections.get(section.index) ?? [];
  });

  /** Talmud: the translated lines of each daf, cut like its own. */
  const translationByDaf = computed(() => linesByDaf(text.section.value, trLines.value));

  /**
   * The text is not translated in the reader's language: it is said, before
   * showing the one there is (the Talmud, which is only had in English).
   */
  const translationFallback = computed(() => {
    const lang = translationLang.value;
    const wanted = translationLangChoice.value ?? locale.value;
    if (!showTranslation.value || !lang || lang === wanted) return null;
    if (wanted !== "fr" && wanted !== "en") return null;
    return {
      wanted: t(`textReading.translation.langAdj.${wanted}`),
      shown: t(`textReading.translation.langAdj.${lang}`),
    };
  });

  watch(
    textId,
    async (id) => {
      langs.value = [];
      const entry = text.entry.value;
      if (!entry) return;
      const found = await translationLangs(entry);
      if (textId.value === id) langs.value = found;
    },
    { immediate: true },
  );

  let sequence = 0;
  watch(
    [textId, translationLang, showTranslation],
    async () => {
      const entry = text.entry.value;
      const lang = translationLang.value;
      // Counted even when nothing is left to load: what was asked before (a
      // language left meanwhile, another text) must not land on this choice,
      // nor say its failure over it.
      const asked = ++sequence;
      translationFailed.value = false;
      if (!showTranslation.value || !entry || !lang) return;
      if (translationTextId.value === textId.value && translation.value?.lang === lang) return;
      try {
        const loaded = await loadTranslation(entry, lang);
        if (asked !== sequence) return;
        translation.value = loaded;
        translationTextId.value = String(entry.id);
      } catch {
        if (asked !== sequence) return;
        translationFailed.value = true;
        // The lines of another language would stand under the message, and
        // under the name of the one that did not come.
        translation.value = null;
      }
    },
    { immediate: true },
  );

  /** The languages of the text for the menu, the one of the interface first. */
  const menuTranslationLangs = computed(() =>
    [...langs.value].sort((a, b) => Number(b === locale.value) - Number(a === locale.value)),
  );

  function toggleTranslation() {
    setTranslationShown(!translationShown.value, translationLang.value);
  }

  return {
    translation,
    translationTextId,
    translationFailed,
    translationLang,
    canTranslate,
    showTranslation,
    trLines,
    translationByDaf,
    translationFallback,
    menuTranslationLangs,
    toggleTranslation,
  };
}
