import { computed, watch, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import { useTextLabels } from "../../composables/useTextLabels";
import { APP_SITE_URL } from "../../config/environment";
import {
  hubDescription,
  hubPath,
  hubTitle,
  sectionDescription,
  sectionPath,
  sectionTitle,
  SITE_URL,
} from "../../content/etudeTexts";
import { localeMessagesReady } from "../../i18n";
import { appendHebrewNumeral } from "../../services/hebrewNumerals";
import { pageTitle as siteTitle, seoService } from "../../services/seoService";
import type { OpenText } from "./openText";

/**
 * The name and the address of what is read, for the search engines and for who
 * receives the link. On /bibliotheque (the public, indexable pages): the
 * keyword title and description, and the page is indexed. On /lire (the
 * reading of a chain): the reader's title and noindex, the canonical pointing
 * at the /bibliotheque equivalent.
 */
export function useReadingMeta(text: OpenText, isEtudeRoute: Readonly<Ref<boolean>>) {
  const { entry, section, isSingleSection } = text;
  const { t, locale } = useI18n();
  const { sectionLabel } = useTextLabels();

  /** " · Chapitre 2", for a text in several sections. */
  const sectionSuffix = computed(() =>
    section.value && !isSingleSection.value ? ` · ${sectionLabel(section.value)}` : "",
  );

  const pageTitle = computed(() => {
    const e = entry.value;
    if (!e) return siteTitle(t("textReading.pageTitle"));
    if (isEtudeRoute.value) return section.value ? sectionTitle(e, section.value) : hubTitle(e);
    return siteTitle(`${appendHebrewNumeral(e.name)}${sectionSuffix.value}`);
  });
  const pageDescription = computed(() => {
    const e = entry.value;
    if (!e || !isEtudeRoute.value) return undefined;
    return section.value ? sectionDescription(e, section.value) : hubDescription(e);
  });
  /**
   * The name the text is shared under: its own, and its section when it has
   * several. The title of the page does not do: it carries the name of the site,
   * which the invitation already says.
   */
  const shareTitle = computed(() =>
    entry.value ? `${entry.value.name}${sectionSuffix.value}` : "",
  );

  const canonicalPath = computed(() => {
    const e = entry.value;
    if (!e) return undefined;
    return section.value ? sectionPath(e, section.value.index) : hubPath(e);
  });
  /** The canonical address, the one of production (search engines). */
  const canonicalUrl = computed(() =>
    canonicalPath.value === undefined ? undefined : `${SITE_URL}${canonicalPath.value}`,
  );
  /** The address shared: the one of the site of the environment (config/environment). */
  const shareReadingUrl = computed(() =>
    canonicalPath.value === undefined ? undefined : `${APP_SITE_URL}${canonicalPath.value}`,
  );

  // Played again when the language changes: the messages in en and he come by a
  // dynamic import, sometimes after the page is mounted.
  watch(
    [pageTitle, pageDescription, canonicalUrl, locale, localeMessagesReady],
    ([title, description, canonical]) =>
      seoService.setMeta({
        title,
        description,
        canonical,
        og: canonical ? { url: canonical, type: "article" } : undefined,
        robots: isEtudeRoute.value ? "index, follow" : "noindex, follow",
      }),
    { immediate: true },
  );

  return { shareTitle, shareReadingUrl };
}
