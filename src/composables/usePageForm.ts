import { ref } from "vue";
import type { SegmentOption } from "../components/SegmentedControl.vue";
import { devicePreference } from "../services/devicePreference";

/**
 * La forme de la page (voir pageForm.ts) : la guemara dans la page de Vilna,
 * la Torah dans la forme du Sefer Torah. Un seul choix pour les deux : qui
 * lit dans la forme du livre le veut d'un texte à l'autre.
 *
 * Gardé sur l'appareil, comme la taille du texte : la page du daf se lit sur
 * une tablette ou un ordinateur, moins bien sur un petit téléphone ; c'est
 * l'écran qui décide, pas la personne. Deux stockages (devicePreference) :
 * le localStorage pour l'ouvrir dans la bonne forme dès le premier rendu, les
 * préférences natives pour survivre au vidage du cache.
 */
const STORAGE_KEY = "pj-page-form";

const store = devicePreference(
  STORAGE_KEY,
  (raw) => (raw === "1" ? true : raw === "0" ? false : null),
  (on: boolean) => (on ? "1" : "0"),
);

const stored = store.read();
const enabled = ref(stored ?? false);
let restored = stored !== null;

async function restoreFromDevice(): Promise<void> {
  if (restored) return;
  restored = true;
  const saved = await store.restore();
  if (saved !== null) enabled.value = saved;
}

export function usePageForm() {
  void restoreFromDevice();

  function set(on: boolean): void {
    if (enabled.value === on) return;
    enabled.value = on;
    store.write(on);
  }

  return { enabled, set };
}

/**
 * Le nom et l'explication de chaque forme, en clés écrites en clair : le test
 * des clés de traduction (i18nUsage.test.ts) les cherche telles quelles.
 * `beta` : la forme n'est pas encore sûre partout (des pages de Vilna restent
 * à relire), le bouton le dit par une pastille.
 */
export const PAGE_FORM_LABELS = {
  daf: {
    label: "textReading.pageForm.daf",
    hint: "textReading.pageForm.dafHint",
    icon: "book-open",
    beta: "textReading.pageForm.beta",
  },
  scroll: {
    label: "textReading.pageForm.scroll",
    hint: "textReading.pageForm.scrollHint",
    icon: "scroll",
    beta: null,
  },
} as const;

/**
 * Le nom de la forme pour les lecteurs d'écran : la pastille « bêta » est
 * dans le bouton, mais son aria-label la masquerait.
 */
export function pageFormAriaLabel(
  kind: keyof typeof PAGE_FORM_LABELS,
  t: (key: string) => string,
): string {
  const { label, beta } = PAGE_FORM_LABELS[kind];
  return beta ? `${t(label)} (${t(beta)})` : t(label);
}

/**
 * Hebrew, the form of the page, phonetic: three ways to show the same text,
 * one at a time (a SegmentedControl). The toolbar of the reading page writes
 * them out; the reading menu, for lack of room, abbreviates them (`short`)
 * and says the full name on hover.
 */
export function readingModeOptions(
  t: (key: string) => string,
  offered: { pageForm: keyof typeof PAGE_FORM_LABELS | null; phonetic: boolean; short?: boolean },
): SegmentOption[] {
  const { pageForm, phonetic, short } = offered;
  const named = (id: string, name: string, abbreviation: string): SegmentOption =>
    short
      ? { id, label: abbreviation, ariaLabel: name, title: name }
      : { id, label: name, ariaLabel: name };
  const options = [named("hebrew", t("textReading.hebrew"), "א")];
  if (pageForm) {
    // Abbreviated, the form is drawn by its icon alone (the `option` slot).
    options.push({
      id: "page",
      label: short ? "" : t(PAGE_FORM_LABELS[pageForm].label),
      ariaLabel: pageFormAriaLabel(pageForm, t),
      title: short ? pageFormAriaLabel(pageForm, t) : t(PAGE_FORM_LABELS[pageForm].hint),
    });
  }
  if (phonetic) options.push(named("phonetic", t("textReading.phonetic"), "Aa"));
  return options;
}
