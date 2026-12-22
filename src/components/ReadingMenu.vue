<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { APP_SITE_URL } from "../config/environment";
import { useRoute } from "vue-router";
import AppIcon from "./icons/AppIcon.vue";
import SwapIcon from "./icons/SwapIcon.vue";
import { PAGE_FORM_LABELS, readingModeOptions } from "../composables/usePageForm";
import SegmentedControl from "./SegmentedControl.vue";
import {
  scrollPeek,
  scrollPointed,
  setScrollPeek,
  setScrollPointed,
} from "../composables/useScrollPointing";
import ReadingSizeControl from "./ReadingSizeControl.vue";
import ReadingQuickSettings, { type QuickSetting } from "./ReadingQuickSettings.vue";
import ShareModal from "./ShareModal.vue";
import ToggleSwitch from "./ToggleSwitch.vue";
import FeatureTour, { type TourExit, type TourStep } from "./FeatureTour.vue";
import { useReadingSize, useReadingSizeControl } from "../composables/useReadingSize";
import { useColorScheme } from "../composables/useColorScheme";
import { authService } from "../services/authService";
import { detectStores, type StoreKey } from "../composables/useAppDownload";
import { useMiniPlayerVisible } from "../composables/audioPlayerState";
import { TABLE_BAR_REM } from "../composables/useBottomChrome";
import { tableBarVisible } from "../composables/useReadingTable";
import { openFeedback } from "../composables/useFeedback";
import { isNativeApp } from "../composables/useNativeApp";
import {
  addReadingMenu,
  readingScrubbing,
  readingSections,
  removeReadingMenu,
  scrollToBlockAnchor,
  useSectionPosition,
} from "../composables/useReadingNav";
import { useScrollFrame } from "../composables/useScrollFrame";
import { selectedPassageKey } from "../composables/useReadingSelection";
import { sideBySide } from "../composables/useSideBySide";
import { useOverlay } from "../composables/useOverlayStack";
import { tipsOffered } from "../composables/useFeatureTips";
import type { BookState } from "../composables/useBookDownload";
import { kotelCompassOffered, openKotelCompass } from "../composables/useKotelCompass";
import { openTefilinMirror, tefilinMirrorOffered } from "../composables/useTefilinMirror";
import { moonFinderOffered, openMoonFinder } from "../composables/useMoonFinder";
import {
  autoScrollEnabled,
  isAutoScrolling,
  restoreAutoScrollFromDevice,
  setAutoScrollEnabled,
  toggleAutoScrollFromQuickSettings,
} from "../composables/useAutoScroll";
import {
  halakhotHidden,
  restoreHalakhotHiddenFromDevice,
  setHalakhotHidden,
} from "../composables/useHalakhot";
import { sansTahanoun, setSansTahanoun } from "../composables/useSansTahanoun";
import { useChneiMikraOptions } from "../composables/useChneiMikraOptions";
import {
  restoreTranslationFromDevice,
  setTranslationLang,
  setTranslationShown,
  translationShown,
} from "../composables/useTranslation";
import type { ReadingNavSection } from "../composables/useReadingNav";
import { analyticsService } from "../services/analyticsService";

/**
 * Le menu de lecture, le même sur tous les textes de la bibliothèque : à la
 * place du bouton « remonter en haut », un bouton rond d'où surgit un petit
 * panneau. Il porte toujours la taille du texte et le retour en haut de
 * page, sans faire remonter jusqu'à la barre d'outils ; les textes qui se
 * divisent y listent leurs repères (sections d'un office, montées d'une
 * paracha, dafim d'une guemara), qui mènent au passage cherché sans faire
 * défiler trois écrans.
 *
 * Le panneau s'ouvre AU-DESSUS du bouton rond, qui reste en place et devient
 * la croix qui le referme : ce qu'on a touché pour ouvrir est ce qu'on touche
 * pour fermer, au même endroit, sans chercher la croix dans le panneau. Un
 * second bouton rond paraît à sa droite, celui des réglages de lecture : il
 * fait passer le panneau du sommaire aux réglages (le défilement automatique,
 * « sans tahanoun » sur une tefila). Les deux boutons échangent alors leurs
 * rôles : celui de gauche ramène au sommaire, celui de droite, à la place des
 * réglages, devient la croix qui quitte. La croix est toujours sur le bouton
 * qu'on vient de toucher en dernier.
 *
 * Contrairement au bouton de remontée, le menu reste affiché tout au long de
 * la lecture : c'est un repère permanent, pas un raccourci de passage. Il ne
 * s'efface qu'une fois tout en bas de la page, où la fin du texte porte ses
 * propres boutons ; une page trop courte pour défiler ne le montre donc pas,
 * sa barre d'outils étant restée sous les yeux.
 *
 * A text whose table of contents would hold nothing but the text size and
 * the way back to the top (`settingsOnly`) keeps a single round button, the
 * settings one: a menu button that only leads to the top of the page, next
 * to the settings, was one button too many. The settings then take in the
 * text size and « Haut de page ».
 *
 * La page peut aussi lui confier deux commandes de sa barre d'outils, pour
 * qu'elles restent à portée en pleine lecture : la bascule hébreu /
 * phonétique (`phonetic`, null quand le texte ne se translittère pas), avec
 * la forme de la page quand le texte en a une (`pageForm`, voir
 * pageForm.ts), et,
 * dans l'app native, le téléchargement du texte (`downloadState`, "none"
 * quand il n'y a rien à télécharger). Une tefila (`tefila`) y ajoute le
 * réglage « sans tahanoun », qui n'a de sens que devant un office, et un
 * texte qui porte des consignes de loi (`halakhot`), celui qui les masque.
 * Un texte traduit (`translationLangs`) y porte la traduction sous l'hébreu,
 * et le choix de sa langue quand il en a deux. The chnei mikra page
 * (`chneiMikra`) puts its two options there: each verse written twice, and
 * Rashi's commentary (useChneiMikraOptions).
 *
 * Les réglages portent enfin trois commandes qui n'étaient qu'ailleurs :
 * partager le texte lu, écrire au support, et, sur le site, télécharger
 * l'app. On les cherchait au pied de page ou dans l'onglet À propos, c'est-à-
 * dire loin de la lecture, là où l'idée vient.
 */
const props = withDefaults(
  defineProps<{
    sections?: ReadingNavSection[];
    phonetic?: boolean | null;
    /** La forme de la page que le texte propose (page du daf, Sefer Torah), ou null. */
    pageForm?: "daf" | "scroll" | null;
    /** La forme de la page est celle qui s'affiche. */
    pageFormActive?: boolean;
    downloadState?: BookState;
    tefila?: boolean;
    /** Le texte porte des halakhot : le réglage qui les masque a prise. */
    halakhot?: boolean;
    /** The chnei mikra: its options (verse written twice, Rashi) are offered. */
    chneiMikra?: boolean;
    /** Les langues dans lesquelles le texte se lit traduit (vide : aucune). */
    translationLangs?: string[];
    /** Celle de la traduction affichée, ou qui le serait. */
    translationLang?: string | null;
    /** Le nom sous lequel le texte lu se partage. */
    shareTitle?: string;
    /** L'adresse publique du texte ; à défaut, celle de la page ouverte. */
    shareUrl?: string;
    /**
     * A panel of the page takes the bottom of the screen (the study panel)
     * or its right side (the panel on a wide screen), where the round
     * buttons sit: they step aside while it is open. The commands of a
     * chosen passage need no prop: the menu hides behind them by itself
     * (passageSheetOpen).
     */
    concealed?: boolean;
    /** Le texte peut se mettre de côté sur la table d'étude (useReadingTable). */
    setAside?: boolean;
  }>(),
  {
    sections: () => [],
    phonetic: null,
    pageForm: null,
    pageFormActive: false,
    downloadState: "none",
    tefila: false,
    halakhot: false,
    chneiMikra: false,
    translationLangs: () => [],
    translationLang: null,
    shareTitle: "",
    shareUrl: "",
    concealed: false,
    setAside: false,
  },
);

const emit = defineEmits<{
  (e: "update:phonetic", value: boolean): void;
  (e: "update:pageFormActive", value: boolean): void;
  (e: "download"): void;
  (e: "set-aside"): void;
}>();

const { t } = useI18n();

const open = ref(false);
/** Ce que le panneau montre : le sommaire, ou les réglages de lecture. */
const view = ref<"menu" | "settings">("menu");
const isMiniPlayerVisible = useMiniPlayerVisible();

/**
 * Le menu suit la taille de lecture, à moitié. Qui agrandit le texte le fait
 * parce qu'il le lit mal : lui laisser un sommaire en petits caractères, c'est
 * lui rendre illisible le seul endroit d'où l'on rejoint un passage. À moitié,
 * parce qu'un menu n'est pas un texte : le réglage le plus fort (×1,6) le
 * rendrait plus grand que ce qu'il sert à atteindre, et le panneau ne tiendrait
 * plus dans l'écran.
 */
const readingSize = useReadingSize();
const menuScale = computed(() => 1 + (readingSize.scale.value - 1) * 0.5);

// Mêmes règles de placement que ScrollToTop, qu'il remplace : au-dessus du
// mini-lecteur et, dans l'app, de la bottom bar. La distance au bas de
// l'écran est aussi ce que le panneau retranche de sa hauteur (voir style).
// La barre de la table d'étude, quand un texte y est posé, s'empile encore
// dessous.
const bottomRem = computed(() => {
  const table = tableBarVisible.value ? TABLE_BAR_REM : 0;
  if (isNativeApp) return (isMiniPlayerVisible.value ? 11 : 7) + table;
  return (isMiniPlayerVisible.value ? 9 : 5) + table;
});

// Tout en bas de l'office : le menu s'efface (panneau ouvert excepté). La
// mesure vient de l'image partagée (useScrollFrame) : plus de lecture de
// scrollHeight à chaque événement de défilement.
const scrollFrame = useScrollFrame();
const atBottom = computed(() => scrollFrame.value.atBottom);

/**
 * On a phone, the commands of a chosen passage (ReadingSelectionMenu) rise in
 * a bottom sheet, right where the round buttons sit: in the app the menu
 * button landed on « Marque-page ». The menu steps aside while the sheet is
 * up, on every page that reads passages (chnei mikra, Tehilim of the day,
 * daily reading, shared session), not only on the ones that remembered to
 * pass `concealed`. On a wide screen the commands are a bubble on the
 * passage itself, which leaves the corner free.
 */
const passageSheetOpen = computed(() => !sideBySide.value && selectedPassageKey.value !== null);

/**
 * A text with landmarks names the one being read in its button, as soon as
 * one scrolls: the round button grows to the left around the title, then
 * shrinks back once the page stands still. Whoever sees « Amida » appear
 * there understands that the button leads to the passages, and that another
 * one is a touch away. Not while the page scrolls by itself (the title would
 * then never leave the text), nor with the panel open, which lists them all.
 */
const { current: currentSection } = useSectionPosition(() => props.sections);
const PEEK_MS = 1800;
const peeking = ref(false);
/** The last title shown: it stays in the button while it shrinks. */
const peekLabel = ref("");
let peekTimer: ReturnType<typeof setTimeout> | undefined;

watch(
  () => scrollFrame.value.scrollY,
  (y, before) => {
    if (!props.sections.length || open.value || isAutoScrolling.value) return;
    if (Math.abs(y - before) < 2) return;
    peeking.value = true;
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => (peeking.value = false), PEEK_MS);
  },
);

const peekShown = computed(() => peeking.value && !open.value && currentSection.value !== null);
watch(currentSection, (section) => {
  if (section) peekLabel.value = section.label;
});

// The progress bar shows the same titles while it is dragged.
watch(
  () => props.sections,
  (sections) => (readingSections.value = sections),
  { immediate: true },
);

function close() {
  open.value = false;
  view.value = "menu";
  // Le panneau parti, le rond des réglages qu'éclairait l'astuce n'est plus là.
  tour.value?.finish("lost");
}

// Le bouton retour d'Android ferme le panneau avant de quitter la page.
useOverlay(open, close);

/** Dénominateur des sauts : ouvertures du panneau, saut ou non derrière. */
function trackNavOpened() {
  analyticsService.capture("tefila_nav_opened", { sections_count: props.sections.length });
}

function openMenu() {
  peeking.value = false;
  open.value = true;
  view.value = "menu";
  trackNavOpened();
}

function showSettings() {
  view.value = "settings";
  // Les interrupteurs peuvent n'exister que dans les préférences natives : on
  // les relit avant de les montrer, comme l'écran des réglages.
  void restoreAutoScrollFromDevice();
  void restoreHalakhotHiddenFromDevice();
  void restoreTranslationFromDevice();
  analyticsService.capture("reading_settings_opened", { tefila: props.tefila });
}

/**
 * Le partage du texte lu. L'adresse vient de la page quand elle en donne une
 * (celle du site, publique et indexée) ; sinon celle de la route ouverte,
 * préfixée du domaine : dans l'app native, `location.href` est une adresse
 * locale de webview, que personne d'autre ne saurait ouvrir.
 */
const route = useRoute();
const showShare = ref(false);
const shareUrl = computed(() => props.shareUrl || `${APP_SITE_URL}${route.fullPath}`);
const shareName = computed(() => props.shareTitle || t("textReading.pageTitle"));

function share() {
  close();
  showShare.value = true;
}

/**
 * The chnei mikra options, shared with the daily reading
 * (useChneiMikraOptions). The `source` stays the one the page sent when the
 * options sat above its text.
 */
const { doubleVerses, withRashi } = useChneiMikraOptions();

function setChneiMikraOption(option: "double_verses" | "rashi", enabled: boolean) {
  if (option === "double_verses") doubleVerses.value = enabled;
  else withRashi.value = enabled;
  analyticsService.capture("chnei_mikra_option_toggled", {
    option,
    enabled,
    source: "library_chnei_mikra",
  });
}

/** Le formulaire de support, ouvert depuis la lecture : la fenêtre vit dans App.vue. */
function report() {
  close();
  analyticsService.capture("feedback_opened", { from: "reading_menu" });
  openFeedback();
}

/**
 * Le téléchargement de l'app, sur le site seulement : dans l'app native, elle
 * est déjà là (voir AppDownloadButton, même mesure et mêmes liens).
 */
const stores = isNativeApp ? [] : detectStores();

function trackDownload(store: StoreKey) {
  analyticsService.capture("app_download_clicked", { store, offered: stores.length });
}

/**
 * Le bouton de gauche, celui du menu : il ouvre le panneau, le referme depuis
 * le sommaire, et ramène au sommaire depuis les réglages.
 */
function onMenuButton() {
  if (!open.value) openMenu();
  else if (view.value === "settings") view.value = "menu";
  else close();
}

/**
 * The table of contents would only carry the text size and « Haut de page »:
 * no landmark, no Hebrew / phonetic toggle, nothing to download or set
 * aside, no compass, no mirror. The settings then stand alone, behind a
 * single round button, and take in those two commands (see the header).
 */
const settingsOnly = computed(
  () =>
    !props.sections.length &&
    props.phonetic === null &&
    !props.pageForm &&
    props.downloadState === "none" &&
    !props.setAside &&
    !kotelCompassOffered.value &&
    !tefilinMirrorOffered.value &&
    !moonFinderOffered.value,
);

/** The single round button, when the settings stand alone: it opens them, then closes. */
function onSettingsOnlyButton() {
  if (open.value) {
    close();
    return;
  }
  open.value = true;
  showSettings();
}

const settingsOnlyIcon = computed(() => (open.value ? "x" : "settings"));
const settingsOnlyLabel = computed(() =>
  open.value ? t("common.close") : t("textReading.settings.open"),
);

/** Le bouton de droite : les réglages depuis le sommaire, la croix depuis eux. */
function onSettingsButton() {
  if (view.value === "menu") showSettings();
  else close();
}

const menuButtonIcon = computed(() => {
  if (!open.value) return "list";
  return view.value === "settings" ? "list" : "x";
});
const menuButtonLabel = computed(() => {
  if (!open.value) return t("textReading.navMenu");
  return view.value === "settings" ? t("textReading.settings.backToMenu") : t("common.close");
});
const settingsButtonIcon = computed(() => (view.value === "settings" ? "x" : "settings"));
const settingsButtonLabel = computed(() =>
  view.value === "settings" ? t("common.close") : t("textReading.settings.open"),
);

/**
 * Mettre le texte de côté, en pleine lecture : c'est au milieu d'un chapitre
 * qu'on a besoin d'aller voir un autre livre, loin du bouton de la tête de
 * page. La page s'en charge (elle sait où l'on en est).
 */
function putAside() {
  close();
  emit("set-aside");
}

function goTop() {
  close();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/**
 * Les repères d'un texte (sections d'un office, montées d'une paracha, dafim
 * d'une guemara) n'avaient aucun suivi : on ne savait pas si le menu est
 * trouvé, ni s'il sert vraiment à sauter les trois écrans qu'il est censé
 * épargner. `rank` dit vers quoi on saute : le début du texte, ou un passage
 * que l'on ne trouvait pas en défilant. Les évènements gardent leur nom
 * d'origine (tefila_*), pour ne pas couper la série déjà mesurée.
 */
function trackJump(anchor: string) {
  const rank = props.sections.findIndex((section) => section.anchor === anchor);
  analyticsService.capture("tefila_section_jumped", {
    sections_count: props.sections.length,
    rank: rank >= 0 ? rank + 1 : null,
  });
}

/**
 * La boussole du Kotel, quand le texte lu se dit face à Jérusalem : le titre
 * de la 'Amida la porte déjà, mais il est loin dès qu'on a commencé à lire,
 * et c'est en priant qu'on se demande de quel côté se tourner.
 */
function openKotel() {
  close();
  openKotelCompass("menu");
}

/**
 * Le miroir, quand le texte lu contient la pose des téfilines : le bayit de la
 * tête se place à l'endroit du corps qu'on ne voit pas, et on a rarement une
 * main libre pour remonter chercher le titre du passage.
 */
function openMirror() {
  close();
  openTefilinMirror("menu");
}

/** The moon finder, while Birkat halevana is read: the title is far once reading has begun. */
function openMoon() {
  close();
  openMoonFinder("menu");
}

function goTo(anchor: string) {
  trackJump(anchor);
  close();
  // Le titre de la section vient se poser sous l'en-tête, la lecture dessous.
  scrollToBlockAnchor(anchor, "smooth");
}

const onKeydown = (e: KeyboardEvent) => {
  if (e.key === "Escape" && open.value && !e.defaultPrevented) close();
};

/**
 * L'astuce du menu, à la première lecture (voir FeatureTour) : un bouton rond
 * dans un coin, personne ne sait ce qu'il cache. Le bouton du menu, puis,
 * le panneau ouvert par l'astuce elle-même, le téléchargement du texte
 * quand il se propose (app native : lire hors ligne), puis le second rond
 * des réglages. Toucher un bouton à travers le projecteur fait ce qu'il fait
 * d'habitude, et l'astuce suit.
 */
const tour = ref<InstanceType<typeof FeatureTour> | null>(null);
const menuButton = ref<HTMLElement | null>(null);
const downloadButton = ref<HTMLElement | null>(null);
const settingsButton = ref<HTMLElement | null>(null);
const settingsOnlyButton = ref<HTMLElement | null>(null);

/**
 * The quick settings: a long press on the round button at rest fans out the
 * few settings one changes in the middle of a reading, chosen by sliding the
 * finger to one and letting go (ReadingQuickSettings). Four at most: the
 * background, the scrolling, a larger text, and what the text itself offers
 * (its translation, else its phonetic, else a smaller text).
 */
const quickAnchor = computed(() =>
  settingsOnly.value ? settingsOnlyButton.value : menuButton.value,
);
const { isDark, setColorScheme } = useColorScheme();
const sizeControl = useReadingSizeControl();

/** A quick setting, and what letting go on it does. */
type QuickAction = QuickSetting & { run: () => void | Promise<void> };

async function switchColorScheme(): Promise<void> {
  const user = await authService.getCurrentUser().catch(() => null);
  await setColorScheme(user?.id ?? null, isDark.value ? "light" : "dark");
}

const quickSettings = computed<QuickAction[]>(() => {
  const list: QuickAction[] = [
    {
      id: "scheme",
      icon: isDark.value ? "sun" : "moon",
      label: isDark.value
        ? t("textReading.settings.quick.light")
        : t("textReading.settings.quick.dark"),
      run: switchColorScheme,
    },
    {
      id: "scroll",
      icon: isAutoScrolling.value ? "pause" : "play",
      on: isAutoScrolling.value,
      label: isAutoScrolling.value
        ? t("textReading.settings.quick.scrollStop")
        : t("textReading.settings.quick.scrollStart"),
      run: toggleAutoScrollFromQuickSettings,
    },
    {
      id: "bigger",
      glyph: "A+",
      label: t("textReading.settings.quick.bigger"),
      disabled: !sizeControl.canIncrease.value,
      run: sizeControl.increase,
    },
  ];
  if (props.translationLangs.length) {
    list.push({
      id: "translation",
      icon: "languages",
      on: translationShown.value,
      label: translationShown.value
        ? t("textReading.settings.quick.translationHide")
        : t("textReading.settings.quick.translationShow"),
      run: () => setTranslationShown(!translationShown.value, props.translationLang),
    });
  } else if (props.phonetic !== null) {
    list.push({
      id: "phonetic",
      glyph: props.phonetic ? "א" : "Ab",
      label: props.phonetic
        ? t("textReading.settings.quick.hebrew")
        : t("textReading.settings.quick.phonetic"),
      run: () => emit("update:phonetic", !props.phonetic),
    });
  } else {
    list.push({
      id: "smaller",
      glyph: "A−",
      label: t("textReading.settings.quick.smaller"),
      disabled: !sizeControl.canDecrease.value,
      run: sizeControl.decrease,
    });
  }
  return list;
});

async function onQuickSetting(id: string): Promise<void> {
  analyticsService.capture("reading_quick_setting", { setting: id });
  await quickSettings.value.find((setting) => setting.id === id)?.run();
}

// Hebrew, the form of the page, phonetic, abbreviated here for lack of room.
const modeOptions = computed(() =>
  readingModeOptions(t, {
    pageForm: props.pageForm,
    phonetic: props.phonetic !== null,
    short: true,
  }),
);
const modeValue = computed(() =>
  props.pageFormActive ? "page" : props.phonetic ? "phonetic" : "hebrew",
);
function setMode(id: string): void {
  if (id === "page") emit("update:pageFormActive", true);
  else emit("update:phonetic", id === "phonetic");
}

const menuTip = computed<TourStep[]>(() => {
  // A single button: one step, which says all that it holds.
  if (settingsOnly.value) {
    return [
      {
        key: "settings",
        title: t("tips.reading.settingsAlone.title"),
        text: t("tips.reading.settingsAlone.text"),
        target: () => settingsOnlyButton.value,
        radius: 9999,
      },
    ];
  }
  const steps: TourStep[] = [
    {
      key: "menu",
      title: t("tips.reading.menu.title"),
      text: t("tips.reading.menu.text"),
      target: () => menuButton.value,
      radius: 9999,
    },
  ];
  if (props.downloadState !== "none") {
    steps.push({
      key: "download",
      title: t("tips.reading.download.title"),
      text: t("tips.reading.download.text"),
      target: () => downloadButton.value,
      radius: 9999,
    });
  }
  steps.push({
    key: "settings",
    title: t("tips.reading.settings.title"),
    text: t("tips.reading.settings.text"),
    target: () => settingsButton.value,
    radius: 9999,
  });
  return steps;
});

/** Le panneau a été ouvert par l'astuce, et non par la personne : elle le range. */
let openedByTip = false;

function onTipStep(index: number): void {
  if (index === 0 || open.value) return;
  // Sans passer par openMenu : une ouverture de démonstration n'est pas une
  // ouverture qu'on mesure.
  open.value = true;
  view.value = "menu";
  openedByTip = true;
}

function onTipFinish(via: TourExit): void {
  // La commande touchée reste sur ce qu'elle vient d'ouvrir : on explore.
  if (openedByTip && via !== "target") close();
  openedByTip = false;
}

onMounted(() => {
  addReadingMenu();
  window.addEventListener("keydown", onKeydown);
});

onUnmounted(() => {
  removeReadingMenu();
  clearTimeout(peekTimer);
  // The next page's menu may already have published its own.
  if (readingSections.value === props.sections) readingSections.value = [];
  window.removeEventListener("keydown", onKeydown);
});
</script>

<template>
  <!-- Un clic hors du panneau le referme, sans voile qui assombrit la page. -->
  <div v-if="open" class="fixed inset-0 z-40" @click="close" aria-hidden="true"></div>
  <transition
    enter-active-class="transition duration-300 ease-out"
    enter-from-class="transform translate-y-10 opacity-0"
    enter-to-class="transform translate-y-0 opacity-100"
    leave-active-class="transition duration-200 ease-in"
    leave-from-class="transform translate-y-0 opacity-100"
    leave-to-class="transform translate-y-10 opacity-0"
  >
    <div
      v-show="(!atBottom || open) && !concealed && !passageSheetOpen && !readingScrubbing"
      class="fixed right-[calc(var(--edge-right)+1.5rem)] z-[46]"
      :style="{ '--menu-bottom': `${bottomRem}rem`, bottom: `${bottomRem}rem` }"
    >
      <!-- Le panneau surgit au-dessus des boutons ronds, ancré sur eux : il
           grandit sur place plutôt que d'ouvrir un modal ailleurs. -->
      <transition name="nav-panel">
        <div
          v-if="open"
          class="nav-panel absolute bottom-full right-0 mb-2 flex flex-col overflow-hidden rounded-xl bg-surface shadow-pop"
          :style="{ '--menu-scale': menuScale }"
        >
          <transition name="nav-view" mode="out-in">
            <!-- Le sommaire : la taille du texte, la bascule hébreu /
                 phonétique, le téléchargement, puis les repères. -->
            <div v-if="view === 'menu'" key="menu" class="flex min-h-0 flex-col">
              <div
                class="flex items-center justify-between gap-2 ps-3 pe-3 pt-2.5 pb-1 flex-shrink-0"
              >
                <div class="flex items-center gap-2 min-w-0">
                  <ReadingSizeControl />
                  <!-- Hébreu / forme de la page / phonétique, en abrégé : la place
                       manque pour les mots. -->
                  <SegmentedControl
                    v-if="phonetic !== null || pageForm"
                    size="sm"
                    :options="modeOptions"
                    :model-value="modeValue"
                    :label="`${t('textReading.hebrew')} / ${t('textReading.phonetic')}`"
                    @update:model-value="setMode"
                  >
                    <template #option="{ option }">
                      <template v-if="option.id === 'page' && pageForm">
                        <span class="inline-flex items-center gap-1">
                          <AppIcon :name="PAGE_FORM_LABELS[pageForm].icon" :size="14" />
                          <span
                            v-if="PAGE_FORM_LABELS[pageForm].beta"
                            class="rounded-full bg-primary/10 px-1.5 text-[10px] font-semibold leading-4 text-primary"
                            >{{ t(PAGE_FORM_LABELS[pageForm].beta!) }}</span
                          >
                        </span>
                      </template>
                      <template v-else>{{ option.label }}</template>
                    </template>
                  </SegmentedControl>
                </div>
                <!-- Native app: the text is downloaded without leaving the reading. -->
                <button
                  v-if="downloadState !== 'none'"
                  ref="downloadButton"
                  @click="emit('download')"
                  class="icon-btn flex-shrink-0"
                  :class="downloadState === 'downloaded' ? 'text-primary' : ''"
                  :aria-label="
                    downloadState === 'downloaded' ? t('downloads.delete') : t('downloads.download')
                  "
                  :title="
                    downloadState === 'downloaded' ? t('downloads.delete') : t('downloads.download')
                  "
                >
                  <SwapIcon
                    :name="
                      downloadState === 'downloading'
                        ? 'spinner'
                        : downloadState === 'downloaded'
                          ? 'circle-check'
                          : 'download'
                    "
                    :size="16"
                    :class="{ 'text-primary': downloadState === 'downloading' }"
                  />
                </button>
              </div>
              <nav class="overflow-y-auto px-2 pb-2 min-h-0">
                <button @click="goTop" class="section-item">
                  <AppIcon name="arrow-up" :size="13" class="flex-shrink-0 text-text-secondary" />
                  {{ t("textReading.navTop") }}
                </button>
                <button v-if="setAside" @click="putAside" class="section-item">
                  <AppIcon name="books" :size="13" class="flex-shrink-0 text-text-secondary" />
                  {{ t("readingTable.setAside") }}
                </button>
                <button v-if="kotelCompassOffered" @click="openKotel" class="section-item">
                  <AppIcon name="compass" :size="13" class="flex-shrink-0 text-text-secondary" />
                  {{ t("textReading.kotel.title") }}
                </button>
                <button v-if="tefilinMirrorOffered" @click="openMirror" class="section-item">
                  <AppIcon name="mirror" :size="13" class="flex-shrink-0 text-text-secondary" />
                  {{ t("textReading.mirror.title") }}
                </button>
                <button v-if="moonFinderOffered" @click="openMoon" class="section-item">
                  <AppIcon name="moon" :size="13" class="flex-shrink-0 text-text-secondary" />
                  {{ t("textReading.moon.title") }}
                </button>
                <p v-if="props.sections.length" class="section-heading">
                  {{ t("textReading.navSections") }}
                </p>
                <button
                  v-for="section in props.sections"
                  :key="section.anchor"
                  @click="goTo(section.anchor)"
                  class="section-item"
                >
                  <span class="section-name" :class="{ 'is-unit': section.excerpt }">{{
                    section.label
                  }}</span>
                  <!-- A mishna, a se'if: its opening words, which say more
                       than its number. -->
                  <span v-if="section.excerpt" class="section-excerpt" dir="rtl">{{
                    section.excerpt
                  }}</span>
                  <!-- Le nom hébreu, celui du sidour de papier : c'est souvent lui
                       que l'œil cherche. -->
                  <span v-if="section.hebrew" class="section-he" dir="rtl">{{
                    section.hebrew
                  }}</span>
                </button>
              </nav>
            </div>

            <!-- Les réglages de lecture : des lignes séparées d'un filet, comme
                 l'écran des réglages, chacune avec son interrupteur. -->
            <div v-else key="settings" class="settings-view overflow-y-auto px-3 pt-2.5 pb-2">
              <!-- Alone, the settings carry what the table of contents held:
                   the text size here, the way back to the top below. -->
              <div v-if="settingsOnly" class="flex items-center pb-1">
                <ReadingSizeControl />
              </div>
              <p class="section-heading !px-0">{{ t("textReading.settings.title") }}</p>
              <ul class="flex flex-col divide-y divide-line">
                <li>
                  <label class="setting-row">
                    <span class="min-w-0">
                      <span class="setting-name">{{ t("textReading.settings.autoScroll") }}</span>
                      <span class="setting-hint">
                        {{ t("textReading.settings.autoScrollHint") }}
                      </span>
                    </span>
                    <ToggleSwitch
                      :model-value="autoScrollEnabled"
                      @update:model-value="setAutoScrollEnabled"
                    />
                  </label>
                </li>
                <!-- The chnei mikra: the verse read twice, then Rashi under the
                     Targum. -->
                <template v-if="chneiMikra">
                  <li>
                    <label class="setting-row">
                      <span class="min-w-0">
                        <span class="setting-name">{{ t("chneiMikra.doubleVerses") }}</span>
                        <span class="setting-hint">{{ t("chneiMikra.doubleVersesHint") }}</span>
                      </span>
                      <ToggleSwitch
                        :model-value="doubleVerses"
                        @update:model-value="setChneiMikraOption('double_verses', $event)"
                      />
                    </label>
                  </li>
                  <li>
                    <label class="setting-row">
                      <span class="min-w-0">
                        <span class="setting-name">{{ t("chneiMikra.withRashi") }}</span>
                        <span class="setting-hint">{{ t("chneiMikra.withRashiHint") }}</span>
                      </span>
                      <ToggleSwitch
                        :model-value="withRashi"
                        @update:model-value="setChneiMikraOption('rashi', $event)"
                      />
                    </label>
                  </li>
                </template>
                <!-- Une tefila seulement : le tahanoun n'a pas sa place devant
                     une guemara. -->
                <li v-if="tefila">
                  <label class="setting-row">
                    <span class="min-w-0">
                      <span class="setting-name">{{ t("textReading.settings.sansTahanoun") }}</span>
                      <span class="setting-hint">
                        {{ t("textReading.settings.sansTahanounHint") }}
                      </span>
                    </span>
                    <ToggleSwitch
                      :model-value="sansTahanoun"
                      @update:model-value="setSansTahanoun"
                    />
                  </label>
                </li>
                <!-- Les consignes de loi, là où le texte en porte : qui connaît
                     l'office relit la même règle matin après matin. -->
                <!-- La traduction sous l'hébreu, sur un texte qui en a une ; sa
                     langue quand il en a deux (Tanakh, Michna). -->
                <li v-if="translationLangs.length">
                  <label class="setting-row">
                    <span class="min-w-0">
                      <span class="setting-name">{{ t("textReading.translation.toggle") }}</span>
                      <span class="setting-hint">
                        {{ t("textReading.translation.settingHint") }}
                      </span>
                    </span>
                    <ToggleSwitch
                      :model-value="translationShown"
                      @update:model-value="setTranslationShown($event, translationLang)"
                    />
                  </label>
                  <SegmentedControl
                    v-if="translationShown && translationLangs.length > 1"
                    class="mb-2"
                    size="sm"
                    :options="
                      translationLangs.map((lang) => ({
                        id: lang,
                        label: t(`textReading.translation.langs.${lang}`),
                      }))
                    "
                    :model-value="translationLang ?? ''"
                    :label="t('textReading.translation.toggle')"
                    @update:model-value="setTranslationLang"
                  />
                </li>
                <li v-if="halakhot">
                  <label class="setting-row">
                    <span class="min-w-0">
                      <span class="setting-name">{{ t("textReading.settings.hideHalakhot") }}</span>
                      <span class="setting-hint">
                        {{ t("textReading.settings.hideHalakhotHint") }}
                      </span>
                    </span>
                    <ToggleSwitch
                      :model-value="halakhotHidden"
                      @update:model-value="setHalakhotHidden"
                    />
                  </label>
                </li>
                <!-- Dans la forme du Sefer Torah : les voyelles et les teamim sur
                     la colonne du parchemin, et l'appui long qui passe de
                     l'une à l'autre (useScrollPointing). -->
                <li v-if="pageForm === 'scroll' && pageFormActive">
                  <label class="setting-row">
                    <span class="min-w-0">
                      <span class="setting-name">{{
                        t("textReading.settings.scrollPointed")
                      }}</span>
                      <span class="setting-hint">
                        {{ t("textReading.settings.scrollPointedHint") }}
                      </span>
                    </span>
                    <ToggleSwitch
                      :model-value="scrollPointed"
                      @update:model-value="setScrollPointed"
                    />
                  </label>
                </li>
                <li v-if="pageForm === 'scroll' && pageFormActive">
                  <label class="setting-row">
                    <span class="min-w-0">
                      <span class="setting-name">{{ t("textReading.settings.scrollPeek") }}</span>
                      <span class="setting-hint">
                        {{ t("textReading.settings.scrollPeekHint") }}
                      </span>
                    </span>
                    <ToggleSwitch :model-value="scrollPeek" @update:model-value="setScrollPeek" />
                  </label>
                </li>
              </ul>

              <!-- Sous les interrupteurs, ce qui s'y fait d'un geste plutôt que
                   de se régler : partager le texte, écrire au support, et, sur
                   le site, prendre l'app. -->
              <div class="settings-actions">
                <button v-if="settingsOnly" type="button" class="action-item" @click="goTop">
                  <AppIcon name="arrow-up" :size="13" class="flex-shrink-0 text-text-secondary" />
                  {{ t("textReading.navTop") }}
                </button>
                <button type="button" class="action-item" @click="share">
                  <AppIcon name="share" :size="13" class="flex-shrink-0 text-text-secondary" />
                  {{ t("textReading.settings.share") }}
                </button>
                <button type="button" class="action-item" @click="report">
                  <AppIcon name="message" :size="13" class="flex-shrink-0 text-text-secondary" />
                  {{ t("footer.reportIssue") }}
                </button>
                <!-- Les deux liens quand l'appareil ne se laisse pas deviner
                     (un ordinateur de bureau) : ils portent alors le nom du
                     store, le titre restant au-dessus d'eux. -->
                <p v-if="stores.length > 1" class="section-heading">
                  {{ t("appDownload.title") }}
                </p>
                <a
                  v-for="store in stores"
                  :key="store.key"
                  class="action-item"
                  :href="store.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  :aria-label="t(store.ariaKey)"
                  @click="trackDownload(store.key)"
                >
                  <AppIcon
                    :name="store.icon"
                    :size="13"
                    class="flex-shrink-0 text-text-secondary"
                  />
                  {{ stores.length > 1 ? t(store.labelKey) : t("appDownload.title") }}
                </a>
              </div>
            </div>
          </transition>
        </div>
      </transition>

      <!-- Les boutons ronds : celui du menu, toujours là, et celui des réglages
           qui paraît à sa droite quand le panneau est ouvert. When the
           settings stand alone (settingsOnly), a single round button opens
           them and becomes the cross. -->
      <div class="flex items-center justify-end">
        <button
          v-if="settingsOnly"
          ref="settingsOnlyButton"
          @click="onSettingsOnlyButton"
          class="fab"
          :class="{ 'text-primary': open }"
          :aria-label="settingsOnlyLabel"
          aria-haspopup="menu"
          :aria-expanded="open"
        >
          <transition name="fab-icon" mode="out-in">
            <AppIcon :key="settingsOnlyIcon" :name="settingsOnlyIcon" :size="18" />
          </transition>
        </button>
        <!-- The title being read opens on the left of the icon (peekShown);
             the button keeps its name for screen readers, the title being a
             hint for the eye. -->
        <button
          v-else
          ref="menuButton"
          @click="onMenuButton"
          class="fab fab-menu"
          :aria-label="menuButtonLabel"
          aria-haspopup="menu"
          :aria-expanded="open"
          dir="ltr"
        >
          <span class="fab-peek" :class="{ 'fab-peek-shown': peekShown }" aria-hidden="true">
            <span class="fab-peek-text" dir="auto">{{ peekLabel }}</span>
          </span>
          <span class="fab-menu-icon">
            <transition name="fab-icon" mode="out-in">
              <AppIcon :key="menuButtonIcon" :name="menuButtonIcon" :size="18" />
            </transition>
          </span>
        </button>
        <transition name="fab-second">
          <div v-if="open && !settingsOnly" class="fab-second">
            <button
              ref="settingsButton"
              @click="onSettingsButton"
              class="fab"
              :class="{ 'text-primary': view === 'settings' }"
              :aria-label="settingsButtonLabel"
            >
              <transition name="fab-icon" mode="out-in">
                <AppIcon :key="settingsButtonIcon" :name="settingsButtonIcon" :size="18" />
              </transition>
            </button>
          </div>
        </transition>
      </div>
    </div>
  </transition>

  <!-- The quick settings, on a long press of the round button at rest. -->
  <ReadingQuickSettings
    :anchor="quickAnchor"
    :settings="quickSettings"
    :disabled="open"
    @pick="onQuickSetting"
  />

  <!-- L'astuce du menu, une fois (voir menuTip). -->
  <FeatureTour
    v-if="tipsOffered"
    ref="tour"
    tip="reading-menu"
    :steps="menuTip"
    @step="onTipStep"
    @finish="onTipFinish"
  />

  <!-- La fenêtre de partage vit dans le <body> : le menu s'efface en bas de
       page, et elle s'en irait avec lui. -->
  <Teleport to="body">
    <ShareModal
      v-model:show="showShare"
      :session-name="shareName"
      :share-url="shareUrl"
      title-key="shareModal.titleText"
      message-key="shareModal.inviteText"
      content-type="text"
      :content-id="route.path"
    />
  </Teleport>
</template>

<style scoped>
/* Les boutons ronds : la surface qui porte l'ombre, comme le bouton de
   remontée qu'ils remplacent. */
.fab {
  display: flex;
  width: 2.75rem;
  height: 2.75rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  background-color: var(--color-surface);
  box-shadow: var(--shadow-pop);
  color: var(--color-text-primary);
  transition: color 0.3s ease;
}

.fab:hover {
  color: var(--color-primary);
}

.fab:focus {
  outline: none;
}

.fab:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

/* The menu button can grow to the left around the title being read: its
   width follows the title, the icon keeps its circle at the right end. */
.fab-menu {
  width: auto;
  min-width: 2.75rem;
}

.fab-menu-icon {
  display: flex;
  width: 2.75rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
}

.fab-peek {
  display: block;
  max-width: 0;
  overflow: hidden;
  opacity: 0;
  white-space: nowrap;
  transition:
    max-width 0.3s cubic-bezier(0.3, 1.1, 0.55, 1),
    opacity 0.2s ease,
    padding 0.3s cubic-bezier(0.3, 1.1, 0.55, 1);
}

.fab-peek-shown {
  max-width: min(14rem, calc(100vw - 7rem));
  padding-inline-start: 1rem;
  opacity: 1;
}

.fab-peek-text {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 0.875rem;
  font-weight: 600;
}

/* Le second bouton pousse le premier vers la gauche en prenant sa place :
   sa largeur grandit, le bouton du menu glisse, et l'icône des réglages
   paraît dans l'espace ouvert. */
.fab-second {
  width: 3.25rem;
  padding-inline-start: 0.5rem;
  overflow: visible;
}

.fab-second-enter-active {
  transition:
    width 0.25s cubic-bezier(0.3, 1.1, 0.55, 1),
    padding 0.25s cubic-bezier(0.3, 1.1, 0.55, 1),
    opacity 0.15s ease-out 0.08s,
    transform 0.25s var(--ease-bounce) 0.08s;
}

.fab-second-leave-active {
  transition:
    width 0.15s ease-in,
    padding 0.15s ease-in,
    opacity 0.1s ease-in,
    transform 0.1s ease-in;
}

.fab-second-enter-from,
.fab-second-leave-to {
  width: 0;
  padding-inline-start: 0;
  opacity: 0;
  transform: scale(0.5);
}

/* L'icône du bouton change de rôle (menu, croix, réglages) : elle tourne en
   s'effaçant, la nouvelle arrive dans le même mouvement. */
.fab-icon-enter-active,
.fab-icon-leave-active {
  transition:
    opacity 0.12s ease,
    transform 0.12s ease;
}

.fab-icon-enter-from {
  opacity: 0;
  transform: rotate(-90deg) scale(0.6);
}

.fab-icon-leave-to {
  opacity: 0;
  transform: rotate(90deg) scale(0.6);
}

/* Le panneau grandit avec le réglage de lecture, sans jamais déborder de
   l'écran : c'est la largeur disponible qui a le dernier mot. En hauteur, il
   laisse la place des boutons sous lui et ce qui, sous eux, tient le bas de
   l'écran (mini-lecteur, barre de l'app). */
.nav-panel {
  width: min(calc(20rem * var(--menu-scale, 1)), calc(100vw - 3rem));
  max-height: min(
    calc(30rem * var(--menu-scale, 1)),
    calc(100vh - var(--menu-bottom, 5rem) - 5rem),
    calc(100dvh - var(--menu-bottom, 5rem) - 5rem)
  );
}

.settings-view {
  font-size: calc(0.9rem * var(--menu-scale, 1));
}

/* Les commandes sous les interrupteurs : mêmes lignes que le sommaire, et le
   retrait qui les aligne sur les intitulés des réglages, par-dessus le filet
   qui les en sépare. */
.settings-actions {
  margin: 0.35rem -0.5rem 0;
  padding-top: 0.25rem;
  border-top: 1px solid var(--color-line);
}

.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: calc(0.6rem * var(--menu-scale, 1)) 0;
  cursor: pointer;
}

.setting-name {
  display: block;
  font-weight: 600;
  line-height: 1.35;
  color: var(--color-text-primary);
}

.setting-hint {
  display: block;
  margin-top: 0.1rem;
  font-size: 0.85em;
  line-height: 1.4;
  color: var(--color-text-secondary);
}

/* Une ligne du panneau : un repère du sommaire (`section-item`), ou une
   commande des réglages (`action-item`). */
.section-item,
.action-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  text-align: start;
  padding: calc(0.5rem * var(--menu-scale, 1)) 0.55rem;
  border-radius: var(--radius-sm, 0.5rem);
  font-size: calc(0.9rem * var(--menu-scale, 1));
  line-height: 1.35;
  color: var(--color-text-primary);
  transition:
    background-color 0.15s ease,
    color 0.15s ease;
}

/* The rows follow one another: under a finger each one is given 44 px, a
   mouse keeps them tight. */
@media (pointer: coarse) {
  .section-item,
  .action-item {
    min-height: 2.75rem;
  }
}

/* Le titre traduit prend la place qu'il faut ; l'hébreu garde la sienne au
   bout de la ligne, sans jamais se couper. */
.section-name {
  flex: 1 1 auto;
  min-width: 0;
}

/* Next to the opening words of a mishna, the number keeps its width: the
   words give way and end in an ellipsis. */
.section-name.is-unit {
  flex: none;
}

.section-excerpt {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  font-family: var(--font-hebrew);
  font-size: 0.95em;
  color: var(--color-text-secondary);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.section-item:hover .section-excerpt {
  color: inherit;
}

.section-he {
  flex: 0 0 auto;
  font-family: var(--font-hebrew);
  font-size: 0.95em;
  color: var(--color-text-secondary);
  white-space: nowrap;
}

.section-item:hover .section-he {
  color: inherit;
}

.section-heading {
  padding: 0.5rem 0.55rem 0.15rem;
  font-size: calc(0.78rem * var(--menu-scale, 1));
  font-weight: 600;
  color: var(--color-text-secondary);
}

.section-item:hover,
.action-item:hover {
  background-color: color-mix(in srgb, currentColor 8%, transparent);
  color: var(--color-primary);
}

/* Le panneau surgit du coin des boutons : un léger ressort à l'ouverture, une
   sortie brève et discrète. */
.nav-panel {
  transform-origin: bottom right;
}

.nav-panel-enter-active {
  transition:
    opacity 0.15s ease-out,
    transform 0.3s cubic-bezier(0.3, 1.3, 0.55, 1);
}

.nav-panel-leave-active {
  transition:
    opacity 0.12s ease-in,
    transform 0.12s ease-in;
}

.nav-panel-enter-from,
.nav-panel-leave-to {
  opacity: 0;
  transform: translateY(8px) scale(0.85);
}

/* Le contenu suit d'un souffle : le panneau arrive, la liste se révèle. */
.nav-panel-enter-active nav {
  transition: opacity 0.18s ease-out 0.08s;
}

.nav-panel-enter-from nav {
  opacity: 0;
}

/* Du sommaire aux réglages et retour : un fondu bref, le panneau ne bouge pas. */
.nav-view-enter-active,
.nav-view-leave-active {
  transition: opacity 0.12s ease;
}

.nav-view-enter-from,
.nav-view-leave-to {
  opacity: 0;
}

/* Mouvement réduit : les fondus suffisent. */
@media (prefers-reduced-motion: reduce) {
  .nav-panel-enter-active,
  .nav-panel-leave-active,
  .fab-second-enter-active,
  .fab-second-leave-active,
  .fab-icon-enter-active,
  .fab-icon-leave-active,
  .fab-peek {
    transition: opacity 0.15s ease;
  }

  .nav-panel-enter-from,
  .nav-panel-leave-to,
  .fab-icon-enter-from,
  .fab-icon-leave-to {
    transform: none;
  }

  .fab-second-enter-from,
  .fab-second-leave-to {
    width: 3.25rem;
    padding-inline-start: 0.5rem;
    transform: none;
  }
}
</style>
