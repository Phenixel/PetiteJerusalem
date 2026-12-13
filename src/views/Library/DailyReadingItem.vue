<script setup lang="ts">
import { ref, shallowRef, computed, onMounted, onUnmounted, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { TextStudyJsonEntry } from "../../models/models";
import {
  loadParashaRashi,
  loadText,
  loadTranslation,
  MissingTextFileError,
  placeLabel,
  translationLangs,
  translationLangsOfPath,
  verseNumber,
} from "../../services/textService";
import type {
  RashiComment,
  TextBlock,
  TextContent,
  TextSection,
  TextTranslation,
  TranslationSource,
} from "../../services/textService";
import {
  pickTranslationLang,
  translationLangChoice,
  translationShown,
} from "../../composables/useTranslation";
import TranslationText from "../../components/TranslationText.vue";
import TranslationAiNotice from "../../components/TranslationAiNotice.vue";
import { isEntryAvailableOffline } from "../../services/offlineLibraryService";
import { ensureManifestLoaded } from "../../services/offlineTextStore";
import { useOnline } from "../../composables/useOnline";
import { anchorToElement } from "../../composables/scrollAnchor";
import { useReadingSize } from "../../composables/useReadingSize";
import { useVerseBookmarks } from "../../composables/useVerseBookmarks";
import { useTextLabels } from "../../composables/useTextLabels";
import {
  clearPassage,
  selectedPassageKey,
  selectPassage,
  usePassageLongPress,
} from "../../composables/useReadingSelection";
import type { Bookmark } from "../../services/readingProgressService";
import { hubPath, sectionPath } from "../../content/etudeTexts";
import { APP_SITE_URL } from "../../config/environment";
import { appendHebrewNumeral } from "../../services/hebrewNumerals";
import { analyticsService } from "../../services/analyticsService";
import CollapseTransition from "../../components/CollapseTransition.vue";
import TalmudDafText from "../../components/TalmudDafText.vue";
import { takeLegacyChecks } from "../../composables/useChneiMikraChecks";
import BookmarkRibbon from "../../components/BookmarkRibbon.vue";
import AppIcon from "../../components/icons/AppIcon.vue";
import AliyaCheck from "../../components/AliyaCheck.vue";
import { aliyaAnchor, aliyaChecksShareScreen } from "../../services/parcours/aliyot";

const props = defineProps<{
  entry: TextStudyJsonEntry;
  readSections?: number[];
  /** Chnei mikra : affiche le Targoum Onkelos sous chaque verset. */
  withTargoum?: boolean;
  /** Chnei mikra : écrit chaque verset deux fois (chnayim mikra). */
  doubleVerses?: boolean;
  /** Chnei mikra : affiche les commentaires de Rachi sous le Targoum. */
  withRashi?: boolean;
  /** D'où le texte est lu, pour la mesure d'audience (le chnei mikra a deux entrées). */
  source?: string;
  /**
   * Chnei mikra, une montée par jour : seules ces montées (blocs de la
   * paracha, comptés de 0, `to` exclu) s'affichent.
   */
  blocks?: { from: number; to: number };
  /**
   * Chnei mikra (ChneiMikraPage): the week of the paracha. Each aliyah then
   * carries its check above and below its text (AliyaCheck, swiped right
   * once read; useChneiMikraChecks); the page holds the checks
   * (`checkedAliyot`) and receives `toggle-aliya`.
   */
  aliyaWeek?: string;
  /** Les montées cochées de ce texte, comptées de 0. */
  checkedAliyot?: number[];
  /**
   * Chnei mikra opened from Mon parcours for a single aliyah: the pull at the
   * end of the day's portion (ReaderTaskCard) already checks it, so the
   * aliyah carries no check of its own (the same thing asked twice).
   */
  hideAliyaChecks?: boolean;
  /**
   * Chnei mikra: the rank in the week of this text's first aliyah (7 for the
   * second of a double paracha). Each aliyah title then carries its landmark
   * (aliyaAnchor), where the reading menu scrolls to.
   */
  aliyaBase?: number;
}>();
const emit = defineEmits<{
  "toggle-section": [index: number];
  "sections-loaded": [indexes: number[]];
  /** Une montée de ce texte (comptée de 0) cochée ou décochée ; `label` : son titre. */
  "toggle-aliya": [index: number, done: boolean, label: string];
  /** Les montées cochées sur l'appareil par la version 3.10.11, à reprendre. */
  "legacy-aliyot": [indexes: number[]];
}>();
const { t, locale } = useI18n();
const { sectionLabel, headingLabel } = useTextLabels();
// Taille de lecture partagée avec le lecteur de la bibliothèque (A− / A+).
const readingSize = useReadingSize();
const online = useOnline();

const loading = ref(true);
const error = ref(false);
const missing = ref(false);
// Hors connexion et texte absent de l'appareil : ce n'est pas une erreur, mais
// un texte qui n'a pas été téléchargé, on le dit tel quel.
const notDownloaded = ref(false);
// shallowRef: a whole parsed text, always replaced as a whole (see TextReadingPage).
const content = shallowRef<TextContent | null>(null);

// Reference texts (more than one section) get verse numbers, and so do texts
// cut into titled blocks (the aliyot of a parasha). Tehilim never do, as in
// the library reader, not even psalm 119 with its titled stanzas.
const isTehilim = computed(() => String(props.entry.type) === "Tehilim");
const showVerseNumbers = computed(() => (props.entry.totalSections ?? 1) > 1);
function numbersShown(block: TextBlock): boolean {
  return !isTehilim.value && (showVerseNumbers.value || Boolean(block.label));
}
const isMultiSection = computed(() => (content.value?.sections.length ?? 0) > 1);

const readSet = computed(() => new Set(props.readSections ?? []));

// --- Marque-pages : même stockage que le lecteur de la bibliothèque, donc un
// marque-page posé ici se retrouve là-bas (et inversement), dans l'espace
// « daily ». Un verset se repère par "section#ligne" : le livre entier est
// sur la page. ---
// Sections lues (repliées) rouvertes temporairement pour voir un marque-page.
const peekedSections = ref<Set<number>>(new Set());

/** Section telle que stockée dans un marque-page (null pour un texte entier). */
function storeSection(sectionIndex: number): number | null {
  return isMultiSection.value ? sectionIndex : null;
}

/** Le libellé enregistré avec un marque-page : le texte, et son chapitre. */
function sectionOf(section: number | null): TextSection | null {
  return content.value?.sections.find((s) => s.index === section) ?? null;
}

const {
  bookmarks,
  highlighted: highlightedVerse,
  refresh: refreshBookmarks,
  isBookmarked,
  toggleBookmark,
  scrollTo,
} = useVerseBookmarks<string>({
  scope: "daily",
  textId: () => String(props.entry.id),
  entry: () => props.entry,
  keyOf: (section, line) => `${section ?? 0}#${line}`,
  pathFor: (section) =>
    section !== null ? sectionPath(props.entry, section) : hubPath(props.entry),
  labelFor: (section) => {
    const chapter = section !== null ? sectionOf(section) : null;
    return chapter
      ? `${appendHebrewNumeral(props.entry.name)} · ${chapter.label}`
      : appendHebrewNumeral(props.entry.name);
  },
  source: props.source ?? "daily_reading",
});

function verseKey(sectionIndex: number, line: number): string {
  return `${storeSection(sectionIndex) ?? 0}#${line}`;
}

function isVerseBookmarked(sectionIndex: number, line: number): boolean {
  return isBookmarked(storeSection(sectionIndex), line);
}

function toggleBookmarkAt(sectionIndex: number, line: number) {
  toggleBookmark(storeSection(sectionIndex), line);
}

// --- Le passage choisi (voir useReadingSelection) ---
//
// Le même geste que dans le lecteur de la bibliothèque : un appui sur un
// verset le choisit, la bulle de commandes se pose dessus. La lecture du jour
// pose plusieurs textes sur une page, d'où l'identifiant du texte dans la clé
// du passage : un seul est choisi à la fois, quel que soit le livre.

// L'appui long ouvre la bulle comme l'appui bref (écouteurs comptés : la page
// pose un lecteur par texte, ils ne sont posés qu'une fois).
usePassageLongPress();

/** Ce qui distingue ce verset de tous les autres de la page. */
function passageKey(sectionIndex: number, line: number): string {
  return `daily:${props.entry.id}#${verseKey(sectionIndex, line)}`;
}

function isVerseSelected(sectionIndex: number, line: number): boolean {
  return selectedPassageKey.value === passageKey(sectionIndex, line);
}

/** L'adresse publique qui ramène à ce verset, et à lui seul. */
function passageUrl(sectionIndex: number, line: number): string {
  const section = storeSection(sectionIndex);
  const path = section !== null ? sectionPath(props.entry, section) : hubPath(props.entry);
  return `${APP_SITE_URL}${path}?verset=${line}`;
}

function pickVerse(event: MouseEvent, sectionIndex: number, line: number, hebrew: string) {
  // Clic droit : le menu du navigateur propose de copier, c'est la bulle qui
  // répond à sa place.
  if (event.type === "contextmenu") event.preventDefault();
  const section = storeSection(sectionIndex);
  selectPassage({
    key: passageKey(sectionIndex, line),
    el: event.currentTarget as HTMLElement,
    hebrew,
    place: [
      appendHebrewNumeral(props.entry.name),
      placeLabel(
        content.value?.sections ?? [],
        section,
        line,
        (n) => t("textReading.verseN", { n }),
        headingLabel,
      ),
    ]
      .filter(Boolean)
      .join(" · "),
    url: passageUrl(sectionIndex, line),
    bookmarked: isVerseBookmarked(sectionIndex, line),
    toggleBookmark: () => toggleBookmarkAt(sectionIndex, line),
  });
}

/** "Chapitre 2 (ב) · 3e montée · verset 14" pour un marque-page. */
function bookmarkPlace(b: Bookmark): string {
  return placeLabel(
    content.value?.sections ?? [],
    b.section,
    b.line,
    (n) => t("textReading.verseN", { n }),
    headingLabel,
  );
}

function goToBookmark(b: Bookmark) {
  // Section repliée (déjà lue) : on la rouvre le temps de la consultation.
  if (b.section !== null && readSet.value.has(b.section)) {
    peekedSections.value = new Set([...peekedSections.value, b.section]);
  }
  const key = `${b.section ?? 0}#${b.line}`;
  scrollTo(b.section, b.line, () => root.value?.querySelector(`[data-verse="${key}"]`));
  analyticsService.capture("reading_resumed", {
    text_id: props.entry.id,
    source: `${props.source ?? "daily_reading"}_bookmark`,
  });
}

// --- Chnei mikra: each aliyah is checked off above and below its text (see aliyaWeek) ---
/** The aliyot carry their check (AliyaCheck), unless the reading's end marks it all. */
const aliyaChecks = computed(() => Boolean(props.aliyaWeek) && !props.hideAliyaChecks);
/** The rank of an aliyah in the text (counted from 0), as the week counts it. */
function aliyaIndex(section: TextSection, block: TextBlock): number {
  return section.blocks?.indexOf(block) ?? 0;
}
function isAliyaChecked(section: TextSection, block: TextBlock): boolean {
  return props.checkedAliyot?.includes(aliyaIndex(section, block)) ?? false;
}
/**
 * An aliyah short enough for its two checks to be on the screen together
 * keeps only the one at its end, and its plain title above its text: the
 * same check twice in one glance was one too many (docs/design.md). Measured
 * on the text alone, which this choice does not change, so the page never
 * flips between the two; again when the text resizes (text size, verses
 * written twice, Rashi) and when the window does.
 */
const shortAliyot = ref<ReadonlySet<string>>(new Set());
const aliyaTexts = new Map<string, HTMLElement>();
let aliyaResize: ResizeObserver | null = null;
let measureFrame = 0;
const aliyaKey = (section: TextSection, block: TextBlock): string =>
  `${section.index}:${block.offset}`;
function isShortAliya(section: TextSection, block: TextBlock): boolean {
  return shortAliyot.value.has(aliyaKey(section, block));
}
function measureAliyot(): void {
  measureFrame = 0;
  const next = new Set<string>();
  for (const [key, el] of aliyaTexts) {
    if (aliyaChecksShareScreen(el.offsetHeight, window.innerHeight)) next.add(key);
  }
  const before = shortAliyot.value;
  if (next.size !== before.size || [...next].some((key) => !before.has(key))) {
    shortAliyot.value = next;
  }
}
function scheduleAliyaMeasure(): void {
  if (!measureFrame) measureFrame = requestAnimationFrame(measureAliyot);
}
/** The ref of an aliyah's text: followed while it is on the page. */
function aliyaTextRef(section: TextSection, block: TextBlock) {
  const key = aliyaKey(section, block);
  return (el: unknown) => {
    const known = aliyaTexts.get(key);
    if (known === el) return;
    if (known) aliyaResize?.unobserve(known);
    if (el instanceof HTMLElement) {
      aliyaTexts.set(key, el);
      if (!aliyaResize && typeof ResizeObserver !== "undefined") {
        aliyaResize = new ResizeObserver(scheduleAliyaMeasure);
      }
      aliyaResize?.observe(el);
    } else {
      aliyaTexts.delete(key);
    }
    scheduleAliyaMeasure();
  };
}
function setAliya(section: TextSection, block: TextBlock, done: boolean): void {
  if (!props.aliyaWeek || done === isAliyaChecked(section, block)) return;
  emit("toggle-aliya", aliyaIndex(section, block), done, block.label);
}
// Les coches de la version d'avant, sur l'appareil : reprises une fois, à
// l'arrivée du texte, qui seul sait où commencent ses montées.
watch(
  () => [content.value, props.aliyaWeek] as const,
  ([loaded, week]) => {
    const blocks = loaded?.sections.find((section) => section.blocks)?.blocks;
    if (!week || !blocks) return;
    const taken = takeLegacyChecks(
      week,
      props.entry.id,
      blocks.map((block) => block.offset),
    );
    if (taken.length > 0) emit("legacy-aliyot", taken);
  },
  { immediate: true },
);

/** Les blocs d'une section (chapitres, montées), réduits aux montées demandées. */
function blocksOf(section: TextSection): TextBlock[] {
  const blocks = section.blocks ?? [{ label: "", lines: section.he, offset: 0 }];
  const range = props.blocks;
  return range ? blocks.filter((_, index) => index >= range.from && index < range.to) : blocks;
}

function isSectionVisible(sectionIndex: number): boolean {
  return !readSet.value.has(sectionIndex) || peekedSections.value.has(sectionIndex);
}

/** Ligne de Targoum Onkelos alignée sur le verset (chnei mikra). */
function targumLine(section: TextSection, line: number): string {
  if (!props.withTargoum) return "";
  return section.targum?.[line] ?? "";
}

// --- Traduction : le réglage du lecteur de la bibliothèque (useTranslation)
// vaut ici aussi. Qui lit le Tanakh avec sa traduction l'attend dans sa
// lecture du jour ; elle se charge à part, après l'hébreu, et seulement si
// le réglage est allumé.
const translation = ref<TextTranslation | null>(null);
let translationSequence = 0;

watch(
  [translationShown, () => content.value !== null, locale, translationLangChoice],
  async () => {
    const sequence = ++translationSequence;
    if (!translationShown.value || !content.value) return;
    const lang = pickTranslationLang(
      await translationLangs(props.entry),
      locale.value,
      translationLangChoice.value,
    );
    if (sequence !== translationSequence) return;
    if (!lang) {
      translation.value = null;
      return;
    }
    if (translation.value?.lang === lang) return;
    const loaded = await loadTranslation(props.entry, lang).catch(() => null);
    if (sequence === translationSequence) translation.value = loaded;
  },
  { immediate: true },
);

/** La traduction d'une ligne de la section, ou rien. */
function trLine(section: TextSection, line: number): string {
  if (!translationShown.value) return "";
  return translation.value?.sections.get(section.index)?.[line] ?? "";
}

/** Talmud : les lignes traduites de chaque daf de la section, ou null. */
function trByDaf(section: TextSection): Map<string, string[]> | null {
  const lines = translationShown.value ? translation.value?.sections.get(section.index) : null;
  if (!lines?.length) return null;
  const byDaf = new Map<string, string[]>();
  let offset = 0;
  for (const block of section.dafBlocks ?? []) {
    byDaf.set(block.daf, lines.slice(offset, offset + block.lines.length));
    offset += block.lines.length;
  }
  return byDaf;
}

// --- Rachi (option du chnei mikra) : fichier séparé de la paracha, chargé
// seulement quand l'option est active, pour que la paracha seule reste
// légère. Aligné ligne à ligne sur `he` (voir textService.loadParashaRashi). --
const rashiLines = ref<RashiComment[][] | null>(null);
/** Les sources de la traduction de Rachi, pour l'avertissement d'une version IA. */
const rashiSources = ref<TranslationSource[]>([]);
const rashiFailed = ref(false);
let rashiLoading = false;

async function loadRashi() {
  if (rashiLoading || rashiLines.value) return;
  rashiLoading = true;
  rashiFailed.value = false;
  try {
    // Rachi traduit quand la traduction est allumée et qu'il en a une.
    const lang = translationShown.value
      ? pickTranslationLang(
          await translationLangsOfPath(`/texts/rashi/${props.entry.id}.json`),
          locale.value,
          translationLangChoice.value,
        )
      : null;
    const rashi = await loadParashaRashi(props.entry, lang);
    rashiLines.value = rashi.lines;
    rashiSources.value = rashi.sources;
  } catch {
    // Hors ligne, ou entrée sans fichier Rachi (Na"kh) : la lecture continue
    // sans le commentaire, un mot le dit sur les parachiot.
    rashiFailed.value = true;
  } finally {
    // Un échec ne condamne pas l'option : désactiver puis réactiver réessaie.
    rashiLoading = false;
  }
}

watch(
  () => props.withRashi && content.value !== null,
  (wanted) => {
    if (wanted) void loadRashi();
  },
  { immediate: true },
);

// La traduction allumée ou éteinte, ou une autre langue choisie : Rachi se
// recharge avec ou sans elle.
watch([translationShown, translationLangChoice], () => {
  if (!rashiLines.value) return;
  rashiLines.value = null;
  if (props.withRashi && content.value) void loadRashi();
});

/** Les sources des traductions affichées : celle du texte, et celle de Rachi. */
const shownTranslationSources = computed<TranslationSource[]>(() =>
  translationShown.value
    ? [...(translation.value?.sources ?? []), ...(props.withRashi ? rashiSources.value : [])]
    : [],
);

function rashiComments(line: number): RashiComment[] {
  if (!props.withRashi) return [];
  return rashiLines.value?.[line] ?? [];
}

// Marquer un chapitre lu le replie : on garde son titre en vue pour que la
// lecture continue au chapitre suivant, sans saut de scroll.
function onToggleSection(section: TextSection, evt: MouseEvent) {
  const willRead = !readSet.value.has(section.index);
  // Une consultation temporaire (marque-page) ne survit pas au changement d'état.
  peekedSections.value = new Set([...peekedSections.value].filter((i) => i !== section.index));
  emit("toggle-section", section.index);
  if (willRead) {
    anchorToElement((evt.currentTarget as HTMLElement).closest("section"));
  }
}

async function load() {
  loading.value = true;
  error.value = false;
  missing.value = false;
  notDownloaded.value = false;
  content.value = null;
  try {
    // Hors ligne, un texte qui n'est pas sur l'appareil ne viendra pas du
    // réseau : on l'annonce au lieu d'attendre l'échec.
    await ensureManifestLoaded();
    if (!online.value && !isEntryAvailableOffline(props.entry)) {
      notDownloaded.value = true;
      return;
    }
    content.value = await loadText(props.entry);
    // Le parent a besoin des index réels pour savoir quand tout est lu.
    emit(
      "sections-loaded",
      content.value.sections.map((s) => s.index),
    );
  } catch (e) {
    if (!online.value) notDownloaded.value = true;
    else if (e instanceof MissingTextFileError) missing.value = true;
    else error.value = true;
  } finally {
    loading.value = false;
  }
}

// Connexion revenue : un texte resté sur son message « pas téléchargé » (ou en
// erreur réseau) se charge enfin, sans que l'utilisateur ait à quitter la page.
watch(online, (isOnline) => {
  if (isOnline && (notDownloaded.value || error.value)) void load();
});

/*
 * Chargement à la visibilité, pas au montage : chaque entrée charge le fichier
 * COMPLET de son livre (jusqu'à ~1,8 Mo pour un traité du Talmud). Une liste de
 * lecture de 3 traités tirait ~5 Mo en parallèle à l'ouverture du profil, y
 * compris pour les textes repliés (v-show) ou sous la ligne de flottaison. On
 * n'hydrate qu'à l'approche du viewport (marge de 200 px pour précharger juste
 * avant l'arrivée du lecteur).
 */
const root = ref<HTMLElement | null>(null);
let observer: IntersectionObserver | null = null;

onMounted(() => {
  refreshBookmarks();
  window.addEventListener("resize", scheduleAliyaMeasure);
  if (typeof IntersectionObserver === "undefined" || !root.value) {
    void load();
    return;
  }
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer?.disconnect();
        observer = null;
        void load();
      }
    },
    { rootMargin: "200px" },
  );
  observer.observe(root.value);
});

onUnmounted(() => {
  observer?.disconnect();
  window.removeEventListener("resize", scheduleAliyaMeasure);
  aliyaResize?.disconnect();
  cancelAnimationFrame(measureFrame);
  // Un passage de CE texte ne survit pas à son retrait de la page (un chapitre
  // marqué lu se replie) ; celui d'un texte voisin, si.
  if (selectedPassageKey.value?.startsWith(`daily:${props.entry.id}#`)) clearPassage();
});
</script>

<template>
  <div ref="root" :style="{ '--reading-scale': readingSize.scale.value }">
    <div v-if="loading" class="animate-pulse space-y-3 py-2">
      <div class="h-5 bg-black/10 rounded w-full dark:bg-white/10"></div>
      <div class="h-5 bg-black/10 rounded w-5/6 dark:bg-white/10"></div>
      <div class="h-5 bg-black/10 rounded w-2/3 dark:bg-white/10"></div>
    </div>

    <p v-else-if="notDownloaded" class="py-2 text-sm text-text-secondary flex items-center gap-1.5">
      {{ t("dailyReading.offline.notDownloaded") }}
    </p>

    <p
      v-else-if="missing || error"
      class="py-2 text-sm text-text-secondary flex items-center gap-1.5"
    >
      {{ t("dailyReading.loadError") }}
      <button @click="load" class="ml-2 text-primary hover:underline">
        {{ t("textReading.retry") }}
      </button>
    </p>

    <div v-else-if="content" class="space-y-6">
      <!-- Marque-pages posés dans cette lecture : retour direct au verset -->
      <div v-if="bookmarks.length" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span class="inline-flex items-center gap-1.5 text-text-secondary">
          {{ t("textReading.bookmarks") }}
        </span>
        <button
          v-for="b in bookmarks"
          :key="b.id"
          @click="goToBookmark(b)"
          class="text-primary hover:underline"
        >
          {{ bookmarkPlace(b) }}
        </button>
      </div>

      <!-- Une traduction affichée (le texte, ou Rachi) faite par IA : on le dit. -->
      <TranslationAiNotice :sources="shownTranslationSources" />

      <!-- Option Rachi active mais fichier introuvable (hors ligne, par exemple) -->
      <p
        v-if="withRashi && rashiFailed"
        class="text-sm text-text-secondary flex items-center gap-1.5"
      >
        {{ t("chneiMikra.rashiUnavailable") }}
      </p>

      <section v-for="section in content.sections" :key="section.index">
        <!-- Chaptered texts: per-chapter header with its own "mark read". -->
        <div v-if="isMultiSection" class="mb-3 flex items-center justify-between gap-3">
          <p
            class="text-sm font-semibold"
            :class="
              readSet.has(section.index)
                ? 'text-text-secondary/60'
                : 'text-primary/80 dark:text-primary'
            "
          >
            {{ sectionLabel(section) }}
          </p>
          <button
            @click="onToggleSection(section, $event)"
            :class="[
              'inline-flex items-center gap-1.5 text-xs font-medium transition-colors shrink-0',
              readSet.has(section.index)
                ? 'text-green-600 dark:text-green-400'
                : 'text-text-secondary hover:text-primary',
            ]"
          >
            <AppIcon v-if="readSet.has(section.index)" name="circle-check" :size="14" />
            <span v-else class="w-3 h-3 rounded-full border-2 border-current shrink-0"></span>
            {{
              readSet.has(section.index)
                ? t("dailyReading.sectionRead")
                : t("dailyReading.sectionMarkRead")
            }}
          </button>
        </div>

        <!-- Une section lue se retire du rendu (`v-if`) : un livre entier est
             sur la page, ses chapitres déjà lus n'ont pas à peser dans le DOM.
             Celles qui restent se rendent à l'approche de l'écran
             (content-visibility, voir le style). -->
        <CollapseTransition>
          <div v-if="isSectionVisible(section.index)" class="daily-section">
            <!-- Talmud: continuous text with a marker at each daf change -->
            <TalmudDafText
              v-if="content.type === 'Talmud Bavli'"
              :blocks="section.dafBlocks ?? []"
              variant="daily"
              :translation-by-daf="trByDaf(section)"
            />

            <!-- Verses / mishnayot / psalm lines: each on its own line, flowing on
                 the background, with a marker at each chapter / montée block -->
            <template v-else>
              <template v-for="block in blocksOf(section)" :key="block.offset">
                <!-- Chnei mikra: the aliyah's check takes the place of its title,
                     to check it off without scrolling to its end; not on an
                     aliyah so short that its end check is already in sight. -->
                <AliyaCheck
                  v-if="block.label && aliyaChecks && !isShortAliya(section, block)"
                  class="mt-8 mb-4 first:mt-4"
                  :done="isAliyaChecked(section, block)"
                  :name="headingLabel(block.heading, block.label)"
                  :data-block-anchor="aliyaAnchor((aliyaBase ?? 0) + aliyaIndex(section, block))"
                  @toggle="(done: boolean) => setAliya(section, block, done)"
                />
                <p
                  v-else-if="block.label"
                  :data-block-anchor="
                    aliyaWeek
                      ? aliyaAnchor((aliyaBase ?? 0) + aliyaIndex(section, block))
                      : undefined
                  "
                  class="my-4 text-xs font-semibold text-primary/70 dark:text-primary text-center"
                >
                  {{ headingLabel(block.heading, block.label) }}
                </p>
                <p
                  :ref="block.label && aliyaChecks ? aliyaTextRef(section, block) : undefined"
                  dir="rtl"
                  class="font-hebrew text-text-primary daily-he"
                >
                  <template v-for="(line, index) in block.lines" :key="block.offset + index">
                    <BookmarkRibbon v-if="isVerseBookmarked(section.index, block.offset + index)" />
                    <span
                      :data-verse="verseKey(section.index, block.offset + index)"
                      @click="pickVerse($event, section.index, block.offset + index, line)"
                      @contextmenu="pickVerse($event, section.index, block.offset + index, line)"
                      class="reading-pick rounded transition-colors duration-500 box-decoration-clone px-0.5 -mx-0.5"
                      :class="{
                        'bg-primary/10':
                          highlightedVerse === verseKey(section.index, block.offset + index),
                        'reading-selected':
                          isVerseSelected(section.index, block.offset + index) &&
                          highlightedVerse !== verseKey(section.index, block.offset + index),
                      }"
                    >
                      <span
                        v-if="numbersShown(block)"
                        class="text-xs align-super text-primary/60 select-none"
                      >
                        {{ verseNumber(section, block.offset + index, block.offset) }}&#8201;</span
                      >{{ line }}</span
                    >
                    <!-- Chnayim mikra : le verset se lit deux fois, on l'écrit deux fois -->
                    <span v-if="doubleVerses && withTargoum" dir="rtl" class="block">{{
                      line
                    }}</span>
                    <!-- Chnei mikra : le Targoum Onkelos du verset, en dessous -->
                    <span
                      v-if="targumLine(section, block.offset + index)"
                      dir="rtl"
                      class="block mb-2 font-hebrew leading-relaxed text-text-secondary daily-tl"
                    >
                      {{ targumLine(section, block.offset + index) }}
                    </span>
                    <!-- La traduction du verset, sous lui (réglage Traduction) -->
                    <span
                      v-if="trLine(section, block.offset + index)"
                      dir="ltr"
                      class="block mt-1 mb-3 text-text-secondary daily-tr"
                    >
                      <TranslationText :text="trLine(section, block.offset + index)" />
                    </span>
                    <!-- Option Rachi : les commentaires du verset, dibbour hamat'hil en avant -->
                    <span
                      v-if="rashiComments(block.offset + index).length"
                      dir="rtl"
                      class="block mb-3 daily-rashi"
                    >
                      <span
                        v-for="(comment, commentIndex) in rashiComments(block.offset + index)"
                        :key="commentIndex"
                        class="block font-hebrew text-text-secondary"
                      >
                        <span v-if="comment.lead" class="font-semibold text-text-primary/85">{{
                          comment.lead
                        }}</span>
                        {{ comment.text }}
                        <span v-if="comment.tr" dir="ltr" class="block mt-1 mb-2 daily-tr">
                          <TranslationText :text="comment.tr" />
                        </span>
                      </span>
                    </span>
                    <br
                      v-if="
                        !targumLine(section, block.offset + index) &&
                        !rashiComments(block.offset + index).length &&
                        !trLine(section, block.offset + index)
                      "
                    />
                  </template>
                </p>
                <!-- Chnei mikra: and where it ends, for whoever has just read it. -->
                <AliyaCheck
                  v-if="block.label && aliyaChecks"
                  class="mt-4"
                  :done="isAliyaChecked(section, block)"
                  :name="headingLabel(block.heading, block.label)"
                  @toggle="(done: boolean) => setAliya(section, block, done)"
                />
              </template>
            </template>
          </div>
        </CollapseTransition>
      </section>
    </div>
  </div>
</template>

<style scoped>
/* Un chapitre hors écran n'est ni mis en page ni peint tant qu'on n'en
   approche pas ; la taille estimée garde une barre de défilement stable. */
.daily-section {
  content-visibility: auto;
  contain-intrinsic-size: auto 40rem;
}
/* Sizes follow the A− / A+ control (useReadingSize), as in the reader.
   The Hebrew line height is deliberately tighter than leading-loose: enough
   air for the vowels and the cantillation marks, without stretching the
   reading. Justified, like the reader: the text fills the width of the
   screen, the Targum and Rashi under each verse included. */
.daily-he {
  font-size: calc(1.25rem * var(--reading-scale, 1));
  line-height: 1.7;
  text-align: justify;
}
.daily-tl {
  font-family: var(--font-reading);
  font-size: calc(1rem * var(--reading-scale, 1));
}
/* The translation of a verse or of a Rashi comment: the Latin reading font,
   justified from the left, under the Hebrew it translates. */
.daily-tr {
  font-family: var(--font-reading);
  font-size: calc(0.95rem * var(--reading-scale, 1));
  line-height: 1.6;
  text-align: justify;
  text-align-last: left;
  hyphens: auto;
}
/* Rachi : sous le Targoum, plus petit et en retrait derrière un filet
   (côté droit : le texte est en hébreu). */
.daily-rashi {
  font-size: calc(0.95rem * var(--reading-scale, 1));
  line-height: 1.65;
  padding-inline-start: 0.75rem;
  border-inline-start: 2px solid color-mix(in srgb, var(--color-primary) 35%, transparent);
}
</style>
