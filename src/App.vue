<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from "vue";
import { useRouter } from "vue-router";
import Navbar from "./components/NavbarComponents.vue";
import StoneWallBackground from "./components/StoneWallBackground.vue";
import SiteFooter from "./components/SiteFooter.vue";
import ScrollToTop from "./components/ScrollToTop.vue";
import ToastContainer from "./components/ToastContainer.vue";
import ConfirmDialog from "./components/ConfirmDialog.vue";
import ConsentBanner from "./components/ConsentBanner.vue";
// Loaded on demand, with the messages the first load leaves out
// (withMessages, src/i18n.ts): the window that offers the app, on the website
// only, and most of what follows.
const AppDownloadPrompt = defineAsyncComponent(
  withMessages(() => import("./components/AppDownloadPrompt.vue")),
);
import { TABLE_BAR_REM } from "./composables/useBottomChrome";
import ReadingTableBar from "./components/readingTable/ReadingTableBar.vue";
import { tableBarVisible } from "./composables/useReadingTable";
import { track as audioTrack, useMiniPlayerVisible } from "./composables/audioPlayerState";
import { autoScrollRunning } from "./composables/autoScrollState";
import { useOnline } from "./composables/useOnline";
import { isNativeApp } from "./composables/useNativeApp";
import { isOnboardingOpen } from "./composables/useOnboarding";
import { isWhatsNewOpen } from "./composables/useWhatsNew";
import { isFeedbackOpen } from "./composables/useFeedback";
import { readingPassage } from "./composables/useReadingSelection";
import { recordUsageDay, restoreFeedbackNudge } from "./services/feedbackNudge";
import { additionsSheet, useAdditionsPrompt } from "./composables/useAdditionsPrompt";
import { useStoreReviewPrompt } from "./composables/useStoreReviewPrompt";
import { updateRequired, updateSheet, useUpdatePrompt } from "./composables/useUpdatePrompt";
import { useModalKeyboard } from "./composables/useModalKeyboard";
import { useNativeStatusBar } from "./composables/useNativeStatusBar";
import { startSideRail } from "./composables/useSideRail";
import { useLocale } from "./composables/useLocale";
import { withMessages } from "./i18n";
import { RouterView } from "vue-router";
import { authService } from "./services/authService";
import { useTheme } from "./composables/useTheme";
import { useFonts } from "./composables/useFonts";
import { loadColorScheme, loadGuestColorScheme } from "./composables/useColorScheme";
import { loadContrast, loadGuestContrast } from "./composables/useContrast";
import { useHolidayTheme } from "./composables/useHolidayTheme";
import {
  appDrop,
  DROP_TIMING,
  prayerQuiet,
  settleLeftoverPrayer,
} from "./composables/usePrayerQuiet";
import { prefersReducedMotion } from "./composables/useMotion";
import PageTransition from "./components/PageTransition.vue";
import RouteScope from "./components/RouteScope";
import { isHomeRouteName } from "./router/homeRoute";
import { isOverlayPath, pageSheetTouched, pageSheetUnder } from "./router/pageSheet";

const router = useRouter();
const { loadTheme, loadGuestTheme } = useTheme();
const { loadFonts, loadGuestFonts } = useFonts();
const { loadHolidayThemes, loadGuestHolidayThemes } = useHolidayTheme();

// Introduction de première ouverture : chargée seulement pour qui ne l'a pas
// encore vue (son chunk ne pèse rien pour les autres). Elle prend l'écran
// entier et pose elle-même le choix de consentement, d'où la bannière du bas
// mise en sourdine tant qu'elle est ouverte (voir ConsentBanner).
const OnboardingFlow = defineAsyncComponent(
  withMessages(() => import("./components/onboarding/OnboardingFlow.vue")),
);

// App native seulement (barre du bas, bandeau de mise à jour et son service
// Capacitor) ou rarement affiché (avis hors ligne) : chargés à la demande, le
// site web n'en embarque pas une ligne dans son chargement initial.
const BottomTabBar = defineAsyncComponent(
  withMessages(() => import("./components/BottomTabBar.vue")),
);
const StatusBarScrim = defineAsyncComponent(() => import("./components/StatusBarScrim.vue"));
// Le temps d'une fête, ses ornements en filigrane dans les coins de la page
// (voir HolidayBackdrop) : partout où le mur de pierre se voit, sauf sur
// l'accueil, qui porte déjà la fête en tête de page.
const HolidayBackdrop = defineAsyncComponent(
  () => import("./components/holiday/HolidayBackdrop.vue"),
);
const AppUpdateBanner = defineAsyncComponent(
  withMessages(() => import("./components/AppUpdateBanner.vue")),
);
// The window at the foot of the screen that offers a minor update when the
// app opens (useUpdatePrompt), mounted once it has something to say.
const AppUpdateSheet = defineAsyncComponent(
  withMessages(() => import("./components/AppUpdateSheet.vue")),
);
// The one that offers what joined the downloaded books (useAdditionsPrompt).
const AdditionsSheet = defineAsyncComponent(
  withMessages(() => import("./components/AdditionsSheet.vue")),
);
const AppUpdateRequired = defineAsyncComponent(
  withMessages(() => import("./components/AppUpdateRequired.vue")),
);
// The video of what changed, once after an update (useWhatsNew).
const WhatsNewVideo = defineAsyncComponent(
  withMessages(() => import("./components/WhatsNewVideo.vue")),
);
// App native : the reminders of Mon parcours name what is left to do, which
// only a component can say (useParcoursViews). A component without a face
// plans them, mounted once the first screen is drawn.
const ParcoursReminderScheduler = defineAsyncComponent(
  withMessages(() => import("./components/parcours/ParcoursReminderScheduler.vue")),
);
const schedulerMounted = ref(false);
if (isNativeApp) {
  void router.isReady().then(() => setTimeout(() => (schedulerMounted.value = true), 1500));
}
const OfflineNotice = defineAsyncComponent(
  withMessages(() => import("./components/OfflineNotice.vue")),
);
const PageSheet = defineAsyncComponent(() => import("./components/PageSheet.vue"));

// Native Android app: when a tefila opens, the app goes down and the quiet
// modes of the phone open above it (usePrayerQuiet, PrayerQuietPanel). The
// stage is the wrapper of the whole app; it leaves the panel its room at the
// top (a padding: the page keeps its scrolling, its fixed bars their place),
// and scrolls on under it, as on a split screen.
const PrayerQuietPanel = defineAsyncComponent(() => import("./components/PrayerQuietPanel.vue"));
// A tefila left by closing the app: the phone goes back to how it was before
// it, once the first screen is drawn (unless that screen is a tefila).
if (isNativeApp) {
  void router.isReady().then(() => setTimeout(() => void settleLeftoverPrayer(), 1500));
}
const stageStyle = computed(() =>
  prayerQuiet.open
    ? {
        paddingTop: `${appDrop.offset}px`,
        transition: prefersReducedMotion() ? "none" : `padding-top ${DROP_TIMING}`,
      }
    : undefined,
);

// La bulle de commandes d'un passage de texte (partager, phonétique, signaler
// une erreur, voir useReadingSelection) : posée une fois pour toute l'app, pour
// qu'une page qui pose plusieurs lecteurs (la lecture du jour) n'en ouvre pas
// deux. Son chunk n'arrive qu'au premier passage choisi.
const ReadingSelectionMenu = defineAsyncComponent(
  withMessages(() => import("./components/ReadingSelectionMenu.vue")),
);
// Montée au premier passage choisi, puis laissée en place : sa sortie
// s'anime, et elle ne se recharge pas au passage suivant.
const selectionMounted = ref(false);
watch(readingPassage, (passage) => {
  if (passage) selectionMounted.value = true;
});

// What only shows once something is under way (a lesson playing, the
// automatic scrolling of a reading page) loads on its first appearance, then
// stays mounted so its exit is animated. Before that, none of it weighs on
// the first page. The study table bar stays eager: the flight of the first
// text set aside starts from its watcher, which must already be listening.
const GlobalAudioPlayer = defineAsyncComponent(
  withMessages(() => import("./components/GlobalAudioPlayer.vue")),
);
const audioPlayerMounted = ref(false);
watch(
  audioTrack,
  (loaded) => {
    if (loaded) audioPlayerMounted.value = true;
  },
  { immediate: true },
);
const AutoScrollPill = defineAsyncComponent(
  withMessages(() => import("./components/AutoScrollPill.vue")),
);
const autoScrollPillMounted = ref(false);
watch(autoScrollRunning, (running) => {
  if (running) autoScrollPillMounted.value = true;
});

// Le formulaire de support (pied de page, profil de l'app, bas de l'accueil) :
// son chunk ne se charge qu'à la première ouverture, puis la fenêtre reste
// montée pour que sa fermeture s'anime et rende le clavier à qui l'avait.
const FeedbackModal = defineAsyncComponent(() => import("./components/FeedbackModal.vue"));
const feedbackMounted = ref(false);
watch(isFeedbackOpen, (open) => {
  if (open) feedbackMounted.value = true;
});

// Native app, from home: the times (and their calendar) are laid over the
// page, like a full-screen modal; the round button of the tab bar opens and
// closes them (BottomTabBar). The transition holds the page being left in
// place under the opening circle (useRevealOrigin), and folds the times'
// page into a circle toward the button when it closes. The styles are
// further down; the router delays the scroll reset on its side (see
// router/index.ts).
//
// From any other page, they come as a window over that page (PageSheet):
// the page is not left, so no transition is played on it, and the main view
// keeps drawing it (`pageRoute`) while the address is the times'.
const pageTransition = ref("");
router.afterEach((to, from) => {
  pageTransition.value =
    !isNativeApp || pageSheetTouched() || prefersReducedMotion()
      ? ""
      : isOverlayPath(to.path) && !isOverlayPath(from.path)
        ? "zmanim-open"
        : isOverlayPath(from.path) && !isOverlayPath(to.path)
          ? "zmanim-close"
          : "";
});

const pageRoute = computed(() => pageSheetUnder.value ?? router.currentRoute.value);

// The window's chunk is fetched the first time it opens, then stays mounted
// so that its closing is animated.
const pageSheetMounted = ref(false);
watch(pageSheetUnder, (under) => {
  if (under) pageSheetMounted.value = true;
});

const isHome = computed(() => isHomeRouteName(pageRoute.value.name));

// The footer waits for the first route. Before it, the route has no name:
// the app is not known to be on the home page, and the footer was drawn
// right under the navbar, then pushed a full screen down when the page's
// chunk arrived (the largest layout shift of the site). main.ts already
// holds the first render for the route, one second at most; this covers the
// network slower than that.
const firstRouteReady = ref(false);
void router
  .isReady()
  .catch(() => undefined)
  .then(() => {
    firstRouteReady.value = true;
  });
const isMiniPlayerVisible = useMiniPlayerVisible();

// Pages de lecture (meta.plainBackground) : le mur de pierre disparaît pour
// laisser le texte seul sur le fond uni. v-show plutôt que v-if : le mur n'est
// pas re-généré (re-rasterisé, en mode canvas) à chaque aller-retour.
const showStoneWall = computed(() => !pageRoute.value.meta.plainBackground);

// A page that takes the whole screen (meta.fullPage: the bookmarks). It is
// laid over the bars itself; here, the site's header and footer step aside,
// and the bars fixed at the bottom, hidden under it, leave the keyboard's way.
const fullPage = computed(() => Boolean(pageRoute.value.meta.fullPage));

// Hors ligne : les pages qui dépendent du réseau (sessions, chiourim, profil…)
// affichent un message clair au lieu d'échouer en silence. Les pages marquées
// meta.offlineOk (bibliothèque, lecture, contenus embarqués) restent servies.
const online = useOnline();
const showOfflineNotice = computed(() => !online.value && !pageRoute.value.meta.offlineOk);

// La barre système prend la couleur et le style du fond de l'app (no-op sur le web).
useNativeStatusBar(fullPage);

// In landscape, and on a foldable iPhone, the tabs of the app stand along one
// side (nothing happens on the site).
startSideRail();

// Le clavier logiciel couvre le bas de la fenêtre : les fenêtres modales se
// posent sur ce qui reste visible, et le champ où l'on écrit y est ramené.
useModalKeyboard();

// Applique dir/lang au document dès la racine : dans l'app native, le
// LanguageSelector (navbar/footer) n'est pas monté, personne d'autre ne le fait.
useLocale();

// Keeps the room of the system areas (safe areas: the native app draws edge to
// edge), of the side rail where the tabs stand on a foldable (useSideRail),
// and of the bars pinned to the bottom: the tab bar, the audio mini player.
const chromePadClass = computed(() => {
  if (isNativeApp) {
    const bottom = isMiniPlayerVisible.value
      ? "pb-[calc(var(--tab-bar-height)+5rem+var(--safe-bottom))]"
      : "pb-[calc(var(--tab-bar-height)+var(--safe-bottom))]";
    return `pt-[var(--safe-top)] pl-[var(--edge-left)] pr-[var(--edge-right)] ${bottom}`;
  }
  // Sur téléphone, la barre du lecteur s'ajoute à la zone du geste d'accueil.
  return isMiniPlayerVisible.value ? "pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-24" : "";
});

// Réglages d'appareil appliqués d'entrée, en synchrone : un visiteur sans
// compte retrouve son apparence, son thème et ses polices (réglages de l'app
// native) avant le premier rendu. Pour un compte, l'abonnement juste en
// dessous repasse aux valeurs du compte dans le même tick, avant tout
// affichage.
loadGuestTheme();
loadGuestFonts();
loadGuestColorScheme();
loadGuestContrast();
loadGuestHolidayThemes();

// Le jour d'ouverture, pour la relance du formulaire de support (« Tout se
// passe bien ? », sur l'accueil après quelques jours d'usage). Dans l'app, les
// préférences natives rendent d'abord ce que le localStorage aurait perdu.
if (isNativeApp) {
  void restoreFeedbackNudge().then(() => recordUsageDay());
} else {
  recordUsageDay();
}

// The store's rating window, asked at a good moment for someone who uses the
// app regularly (services/storeReview.ts). App only.
useStoreReviewPrompt(router);

// A minor update offered at the foot of the screen when the app opens
// (services/updatePrompt.ts). App only; the banner at the head stays.
useUpdatePrompt(router);
// Kept once mounted, so that it slides back down when answered.
const updateSheetMounted = ref(false);
watch(updateSheet, (mode) => {
  if (mode) updateSheetMounted.value = true;
});

// The new translations of the books already downloaded, offered once on a calm
// page. App only.
useAdditionsPrompt(router);
const additionsSheetMounted = ref(false);
watch(additionsSheet, (books) => {
  if (books) additionsSheetMounted.value = true;
});

// authService, et non onAuthStateChanged directement : avant le premier
// verdict de Firebase, il rejoue le dernier compte connu, si bien que le
// thème et les polices du compte (servis par leur copie locale) s'appliquent
// dès le premier rendu au lieu d'arriver quelques secondes plus tard.
authService.onAuthChanged((user) => {
  if (user) {
    void loadTheme(user.id);
    void loadFonts(user.id);
    void loadColorScheme(user.id);
    void loadContrast(user.id);
    void loadHolidayThemes(user.id);
  } else {
    // Sans compte (ou déconnecté) : les réglages de l'appareil.
    loadGuestTheme();
    loadGuestFonts();
    loadGuestColorScheme();
    loadGuestContrast();
    loadGuestHolidayThemes();
  }
});
</script>

<template>
  <div :style="stageStyle">
    <!-- The stone wall sits at z-index:-1, so this root div must stay
       transparent (the dark background lives on <body>) or it would hide it. -->
    <div
      class="min-h-screen flex flex-col text-text-primary transition-colors duration-300 dark:text-gray-100"
      :class="chromePadClass"
    >
      <StoneWallBackground v-show="showStoneWall" />
      <HolidayBackdrop v-if="showStoneWall && !isHome" />
      <Navbar v-if="!fullPage" />
      <!-- App native seulement : ne s'affiche que si le binaire installé est
         antérieur à la version publiée sur le store (appUpdateService). -->
      <AppUpdateBanner v-if="isNativeApp" />
      <ParcoursReminderScheduler v-if="schedulerMounted" />
      <OfflineNotice v-if="showOfflineNotice" />
      <!-- Native app only: the Transition carries the overlay of the times.
         The web keeps the bare RouterView (views with several roots do not
         sit well in a Transition, and the overlay is the app's alone). The
         view draws `pageRoute`: the page kept under the window of the times
         while it is open (PageSheet), the address bar's route otherwise. -->
      <RouteScope v-else-if="isNativeApp" :route="pageRoute">
        <RouterView v-slot="{ Component }" :route="pageRoute">
          <PageTransition :name="pageTransition">
            <component :is="Component" />
          </PageTransition>
        </RouterView>
      </RouteScope>
      <RouterView v-else />
      <PageSheet v-if="isNativeApp && pageSheetMounted" />
      <!-- App native : pas de footer de site ; l'essentiel (à propos, mentions
         légales…) vit en bas du profil de l'app. -->
      <SiteFooter v-if="firstRouteReady && !isHome && !isNativeApp && !fullPage" />
      <ScrollToTop />
      <AutoScrollPill v-if="autoScrollPillMounted" />
      <ToastContainer />
      <ConfirmDialog />
      <ConsentBanner />
      <AppDownloadPrompt v-if="!isNativeApp" />
      <OnboardingFlow v-if="isOnboardingOpen" />
      <WhatsNewVideo v-if="isWhatsNewOpen && !isOnboardingOpen" />
      <FeedbackModal v-if="feedbackMounted" />
      <AppUpdateSheet v-if="isNativeApp && updateSheetMounted" />
      <AdditionsSheet v-if="isNativeApp && additionsSheetMounted" />
      <AppUpdateRequired v-if="isNativeApp && updateRequired" />
      <ReadingSelectionMenu v-if="selectionMounted" />
      <!-- La table d'étude : la place de sa barre au bas de la page, pour que
         la fin du texte ne passe pas dessous, puis la barre elle-même. -->
      <div
        v-if="tableBarVisible"
        class="flex-shrink-0"
        :style="{ height: `${TABLE_BAR_REM}rem` }"
        aria-hidden="true"
      ></div>
      <div :inert="fullPage">
        <GlobalAudioPlayer v-if="audioPlayerMounted" />
        <ReadingTableBar />
        <BottomTabBar v-if="isNativeApp" />
      </div>
      <!-- App native : le flou en dégradé qui rend l'heure et la batterie
         lisibles quand la page défile sous elles (l'app reste bord à bord). -->
      <StatusBarScrim v-if="isNativeApp" />
    </div>
  </div>
  <PrayerQuietPanel v-if="prayerQuiet.open" />
</template>

<style scoped>
/* App native : les horaires en surcouche (voir pageTransition dans le script).
   Les classes s'appliquent aux racines des pages : un enfant reçoit aussi
   l'attribut de scope de son parent. La page épinglée reçoit le fond de
   l'app : sans lui, la page d'en dessous transparaîtrait au travers. */
.zmanim-open-enter-active,
.zmanim-close-leave-active {
  position: fixed;
  top: var(--safe-top);
  right: var(--edge-right);
  bottom: 0;
  left: var(--edge-left);
  z-index: 40;
  overflow: hidden;
  background-color: var(--color-bg-beige);
}
:root.dark .zmanim-open-enter-active,
:root.dark .zmanim-close-leave-active {
  background-color: #111827; /* gray-900, le fond sombre du body */
}
/* Ouverture : la page arrive entière, c'est useRevealOrigin qui la dévoile en
   cercle ; l'animation ne sert qu'à l'épingler le temps du cercle, pendant
   que la page quittée reste montée dessous (zmanim-open-leave-active). */
.zmanim-open-enter-active,
.zmanim-open-leave-active {
  animation: zmanim-hold 0.45s;
}
/* Fermeture : le cercle se replie vers le bouton rond de la barre basse,
   la page recouverte réapparaît dessous, défilement retrouvé. */
.zmanim-close-leave-active {
  animation: zmanim-collapse 0.32s cubic-bezier(0.55, 0.06, 0.68, 0.19) forwards;
}
@keyframes zmanim-hold {
  from {
    opacity: 1;
  }
  to {
    opacity: 1;
  }
}
@keyframes zmanim-collapse {
  from {
    clip-path: circle(120vmax at 50% calc(100% - 2.2rem));
  }
  to {
    clip-path: circle(1.6rem at 50% calc(100% - 2.2rem));
    opacity: 0.3;
  }
}
@media (prefers-reduced-motion: reduce) {
  .zmanim-open-enter-active,
  .zmanim-open-leave-active,
  .zmanim-close-leave-active {
    animation: none;
  }
}
</style>
