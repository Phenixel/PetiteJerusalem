<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import TabIcon, { type TabIconName } from "./icons/tab/TabIcon.vue";
import SkyClockIcon from "./icons/tab/SkyClockIcon.vue";
import { analyticsService } from "../services/analyticsService";
import { authService } from "../services/authService";
import { setRevealOrigin } from "../composables/useRevealOrigin";
import { closePageSheet, pageSheetUnder } from "../router/pageSheet";
import { refreshSupportUnread, useSupportUnread } from "../composables/useSupportUnread";
import { useHolidayTheme } from "../composables/useHolidayTheme";
import HolidayFabShape from "./holiday/HolidayFabShape.vue";
import { useLocalePath } from "../composables/useLocalePath";
import { isSectionPath } from "../content/seoLocales";
import { SIDOUR_PATH, STUDY_PATH, isSidourPath, isStudyPath } from "../config/navSections";
import { HUMP_HEIGHT, HUMP_WIDTH, humpPoints } from "../composables/tabBarHump";
import { useSideRail } from "../composables/useSideRail";
import { prefersReducedMotion } from "../composables/useMotion";
import { useNow } from "../composables/useNow";
import { useZmanimLocation } from "../composables/useZmanimLocation";
import { skyPhaseAt } from "../services/skyPhase";

const { t } = useI18n();

// The tabs stand along one side of the screen instead of lying at the bottom
// on a screen held in landscape, and where the system keeps a column of its
// own, on a foldable iPhone (see useSideRail, and the rail's styles further
// down).
const { sideRail, onSystemBar } = useSideRail();

/** The bump of the bar over the round button: its fill, and its edge. */
const hump = (() => {
  // The flat edge lies on the bar's top border, which the bump continues;
  // the fill goes on under it, hiding the border where the bump rises.
  const points = humpPoints(HUMP_HEIGHT + 0.5);
  const line = points.map(([x, y]) => `${x},${y.toFixed(2)}`).join(" L");
  return {
    edge: `M${line}`,
    fill: `M${line} L${HUMP_WIDTH},${HUMP_HEIGHT + 3} L0,${HUMP_HEIGHT + 3} Z`,
  };
})();
const route = useRoute();
const router = useRouter();

// Sans compte, l'onglet profil s'annonce « Réglages », icône engrenage :
// c'est ce que la page offre alors (langue, thème, polices), et personne
// n'irait chercher des réglages sous un onglet « Profil » déconnecté.
const isLoggedIn = ref(false);
let unsubscribeAuth: (() => void) | null = null;

// Nous écrire : une réponse de l'équipe pas encore lue se compte sur l'onglet
// du profil, là où mène la ligne « Nous écrire ». Relu à chaque compte qui
// arrive et au retour dans l'app (la réponse a pu arriver entre-temps), et
// seulement si l'appareil a déjà écrit ou qu'un compte est connecté.
const { unread: supportUnread } = useSupportUnread();
let checkedFor: string | null | undefined;
let removeResume: (() => void) | null = null;
onMounted(() => {
  unsubscribeAuth = authService.onAuthChanged((user) => {
    isLoggedIn.value = user != null;
    const id = user?.id ?? null;
    if (id !== checkedFor) {
      checkedFor = id;
      void refreshSupportUnread(user != null);
    }
  });
  void import("@capacitor/app")
    .then(({ App }) => App.addListener("resume", () => void refreshSupportUnread(isLoggedIn.value)))
    .then((handle) => (removeResume = () => void handle.remove()))
    .catch(() => {});
});
onUnmounted(() => {
  unsubscribeAuth?.();
  removeResume?.();
});

/**
 * Les chemins traduits (accueil, horaires) dans l'espace de langue où l'on
 * est : un chemin écrit en dur ferait sortir de l'espace anglais au premier
 * appui, sans même que l'onglet se reconnaisse actif.
 */
const { localePath } = useLocalePath();

// `isActive`: the addresses that light the tab. RouterLink's `active-class`
// is not enough, it compares the declared routes and not the addresses:
// /bibliotheque/tehilim and /bibliotheque are two routes, so the tab went out
// as soon as a corpus was opened. And the texts of the liturgy, though they
// live under /bibliotheque, light the Sidour, not Study (config/navSections).
type Tab = {
  to: string;
  icon: TabIconName;
  labelKey: string;
  isActive: (path: string) => boolean;
};
const tabs = computed<Tab[]>(() => {
  // L'accueil est traduit (/, /en, /he) : l'onglet suit l'espace de langue,
  // comme le bouton des horaires plus bas.
  const home = localePath("home");
  return [
    { to: home, icon: "home", labelKey: "common.home", isActive: (p) => p === home },
    // A book with its ribbon for the Sidour, a scroll for Study: the names of
    // the closed tabs are not shown, so the two must not look alike.
    {
      to: SIDOUR_PATH,
      icon: "sidour",
      labelKey: "common.sidour",
      isActive: isSidourPath,
    },
    // Study brings together the library, the chiourim and sharing, linked by
    // the tabs at the top of their pages (PageTabs).
    {
      to: STUDY_PATH,
      icon: "study",
      labelKey: "common.study",
      isActive: isStudyPath,
    },
    // The profile's sub-pages (/profile/appearance...) are routes of their
    // own, and so is the help center it opens: the tab stays lit there.
    {
      to: "/profile",
      icon: isLoggedIn.value ? "profile" : "settings",
      labelKey: isLoggedIn.value ? "common.profile" : "profile.guestTitle",
      isActive: (p) =>
        p === "/profile" || p.startsWith("/profile/") || p === "/aide" || p.startsWith("/aide/"),
    },
  ];
});

const zmanimPath = computed(() => localePath("horaires"));

// During a holiday, the round button takes the shape of one of its objects
// (the apple of Roch Hachana, the soucca), the clock staying in the middle:
// it is the one button everybody touches every day, so the holiday shows
// there first (see useHolidayTheme, HolidayFabShape).
const { activeHolidayTheme } = useHolidayTheme();

// The clock of the round button: its hands give the time of the phone, its
// dial the sky of that hour where the times are computed.
const now = useNow();
const { place } = useZmanimLocation();
const skyPhase = computed(() => skyPhaseAt(place.value, now.value));

/** How many times each tab was touched: each touch plays its icon (TabIcon). */
const beats = ref<Record<string, number>>({});
function playIcon(to: string) {
  if (to === "/profile") {
    analyticsService.capture("profile_opened", { source: "bottom_bar" });
  }
  beats.value[to] = (beats.value[to] ?? 0) + 1;
}

// The tab just touched opens at once, without waiting for its page: the first
// visit loads the page's code, and the icon answers the finger. The address
// decides again as soon as the navigation is over, done or refused.
const touched = ref<string | null>(null);
const isLit = (tab: Tab) => (touched.value ? touched.value === tab.to : tab.isActive(route.path));
const stopTouched = router.afterEach((to, _from, failure) => {
  // Given up for another tab touched meanwhile: that one is still on its way.
  if (failure && to.path !== touched.value) return;
  touched.value = null;
});
// A page whose code could not be fetched (offline) ends in an error, which
// never reaches `afterEach`: we have not moved, so neither has the lit tab.
const stopTouchedError = router.onError(() => (touched.value = null));
onUnmounted(() => {
  stopTouched();
  stopTouchedError();
});

/**
 * Toucher l'onglet de la page où l'on est déjà la remonte en haut, comme sur
 * iOS et Android. Il ne faisait rien : 129 appuis sur « Accueil » depuis
 * l'accueil en septembre 2026 (docs/audit-usage-posthog-2026-10.md, 2.7).
 * Depuis une sous-page (un corpus de la bibliothèque), le lien ramène à la
 * page de l'onglet, comme avant.
 */
function onTabClick(tab: Tab) {
  playIcon(tab.to);
  if (route.path !== tab.to) {
    touched.value = tab.to;
    return;
  }
  window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
}

// The times behave as an overlay (see App.vue): the round button opens them
// in a circle from itself, and closes them when they are already there. From
// a page other than home they are a window over that page (PageSheet), and
// closing goes back to the page underneath, whichever tab of the window was
// visited.
const onZmanim = computed(() => isSectionPath(route.path, "horaires"));
const zmanimWindowOpen = computed(() => pageSheetUnder.value !== null);
// Either way a second touch closes them, and the cross says so.
const zmanimOpen = computed(() => onZmanim.value || zmanimWindowOpen.value);

function toggleZmanim(event: MouseEvent) {
  if (zmanimWindowOpen.value) {
    analyticsService.capture("zmanim_closed", { source: "bottom_bar" });
    closePageSheet(router);
    return;
  }
  if (onZmanim.value) {
    analyticsService.capture("zmanim_closed", { source: "bottom_bar" });
    // Refermer, c'est revenir sur la page que la surcouche recouvrait.
    // Ouverte par lien direct (widget) : rien derrière, on rend l'accueil.
    if (router.options.history.state.back != null) router.back();
    else void router.replace("/");
    return;
  }
  analyticsService.capture("zmanim_opened", { source: "bottom_bar" });
  setRevealOrigin(event.currentTarget as HTMLElement);
  void router.push(zmanimPath.value);
}
</script>

<!-- The navigation bar of the native app (it replaces the site's hamburger
     menu). Pinned at the bottom, above the gesture area (safe area), or
     standing in the side rail (a screen held in landscape, a foldable
     iPhone): same tabs, same order, read from top to bottom.
     In the middle, a round button for the times of the day: it is what
     people come to check most often, and always in a hurry. -->
<template>
  <nav
    class="fixed z-50 bg-surface border-black/5 dark:border-white/10 pb-[var(--safe-bottom)]"
    :class="
      sideRail
        ? [
            'tab-rail inset-y-0',
            onSystemBar ? 'tab-rail-system' : '',
            sideRail === 'left' ? 'left-0 border-r' : 'right-0 border-l',
          ]
        : 'bottom-0 edge-x border-t'
    "
    :data-rail="sideRail ?? undefined"
    :aria-label="t('navbar.mainMenu')"
  >
    <!-- The white of the bar rises over the round button rather than the
         button sticking out of it; the reading progress line rides over the
         same bump (tabBarHump). -->
    <svg
      v-if="!sideRail"
      class="tab-hump"
      :width="HUMP_WIDTH"
      :height="HUMP_HEIGHT + 3"
      :viewBox="`0 0 ${HUMP_WIDTH} ${HUMP_HEIGHT + 3}`"
      aria-hidden="true"
    >
      <path :d="hump.fill" class="fill-surface" />
      <path :d="hump.edge" class="tab-hump-edge stroke-black/5 dark:stroke-white/10" />
    </svg>
    <div class="tab-list relative flex items-stretch" :class="{ 'h-14': !sideRail }">
      <template v-for="(tab, index) in tabs" :key="tab.to">
        <!-- The room kept for the round button, halfway through the tabs -->
        <span
          v-if="!sideRail && index === tabs.length / 2"
          class="w-16 shrink-0"
          aria-hidden="true"
        ></span>
        <RouterLink
          :to="tab.to"
          class="tab-item"
          :class="[
            isLit(tab) ? 'tab-item-active' : '',
            index >= tabs.length / 2 ? 'tab-item-after' : '',
          ]"
          :aria-current="tab.isActive(route.path) ? 'page' : undefined"
          exact-active-class="tab-item-noop"
          active-class="tab-item-noop"
          @click="onTabClick(tab)"
        >
          <span class="tab-icon">
            <TabIcon :name="tab.icon" :open="isLit(tab)" :beat="beats[tab.to]" />
            <span
              v-if="tab.to === '/profile' && supportUnread > 0"
              class="tab-badge"
              :aria-label="t('support.unreadCount', { n: supportUnread }, supportUnread)"
            >
              {{ supportUnread > 9 ? "9+" : supportUnread }}
            </span>
          </span>
          <span class="tab-label text-[11px] font-medium leading-none">{{ t(tab.labelKey) }}</span>
        </RouterLink>
      </template>

      <!-- `zmanim-fab` is also how the window of the times finds the button
           it grows out of (PageSheet.vue). -->
      <button
        type="button"
        class="zmanim-fab"
        :class="{
          'zmanim-fab-active': zmanimOpen,
          'zmanim-fab-shaped': activeHolidayTheme,
        }"
        :aria-label="zmanimOpen ? t('common.close') : t('zmanim.title')"
        :title="zmanimOpen ? t('common.close') : t('zmanim.title')"
        :aria-pressed="zmanimOpen"
        @click="toggleZmanim"
      >
        <HolidayFabShape v-if="activeHolidayTheme" :theme="activeHolidayTheme.id" />
        <SkyClockIcon
          class="relative"
          :phase="skyPhase"
          :time="now"
          :close="zmanimOpen"
          :size="activeHolidayTheme ? 26 : 30"
        />
      </button>
    </div>
  </nav>
</template>

<style scoped>
.tab-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  color: var(--color-text-secondary);
  transition: color 0.2s ease;
}
.tab-item-active {
  color: var(--color-primary);
}
/* Only the open tab shows its name: the others keep their icon alone, in the
   middle of the bar, and their name for screen readers (the text stays, it is
   not hidden from them). The name and its gap take 15 px: the icon comes down
   by half of it. Only transforms and opacities move. */
.tab-icon {
  position: relative;
  display: inline-flex;
  transform: translateY(7.5px);
  transition: transform var(--motion-mid) var(--ease-enter);
}
.tab-label {
  opacity: 0;
  transform: translateY(4px);
  transition:
    opacity var(--motion-exit-mid) ease,
    transform var(--motion-mid) var(--ease-enter);
}
.tab-item-active .tab-icon {
  transform: none;
}
.tab-item-active .tab-label {
  opacity: 1;
  transform: none;
}

/* Une réponse de l'équipe pas encore lue (Nous écrire) : le compte, sur la
   teinte du thème, à cheval sur le coin de l'icône du profil, détaché d'un
   liseré de la couleur de la barre. */
.tab-badge {
  position: absolute;
  top: -5px;
  inset-inline-end: -9px;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: 9999px;
  background: var(--color-brand);
  color: var(--color-on-brand);
  box-shadow: 0 0 0 2px var(--color-surface);
  font-size: 10px;
  font-weight: 700;
  line-height: 17px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

/* The bump over the round button: centered on it, its foot over the bar's
   top border. */
.tab-hump {
  position: absolute;
  bottom: calc(100% - 2px);
  left: 50%;
  transform: translateX(-50%);
  pointer-events: none;
}
.tab-hump-edge {
  fill: none;
  stroke-width: 1px;
}

/* The round button in the middle of the bar: it rises a little above the
   tabs to stand apart, the white of the bar's bump around it. */
.zmanim-fab {
  position: absolute;
  left: 50%;
  bottom: 0.6rem;
  transform: translateX(-50%);
  width: 3.25rem;
  height: 3.25rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  background-color: var(--color-brand);
  color: var(--color-on-brand);
  box-shadow: 0 6px 18px color-mix(in srgb, var(--color-brand) 55%, transparent);
  transition:
    transform 0.2s ease,
    box-shadow 0.2s ease;
}
.zmanim-fab:active {
  transform: translateX(-50%) scale(0.92);
}
.zmanim-fab-active {
  box-shadow:
    0 6px 18px color-mix(in srgb, var(--color-primary) 45%, transparent),
    0 0 0 3px color-mix(in srgb, var(--color-primary) 28%, transparent);
}
/* The side rail: the bar stands along one side of the screen, as wide as the
   page leaves it (`--rail-*`, main.css), the tabs gathered in the middle of
   its height, the round button in their middle as it is at the bottom. */
.tab-rail {
  width: var(--rail-right);
}
.tab-rail[data-rail="left"] {
  width: var(--rail-left);
}
/* Next to the buttons of Android, where it stands them on that side. */
:global(.native-android .tab-rail[data-rail="left"]) {
  padding-left: var(--safe-left);
}
:global(.native-android .tab-rail[data-rail="right"]) {
  padding-right: var(--safe-right);
}
.tab-rail .tab-list {
  flex-direction: column;
  justify-content: center;
  gap: 0.625rem;
  height: 100%;
}
/* In the column the system keeps on a foldable iPhone, its own items (camera,
   clock, status icons) hold the top: the tabs gather in what is left under
   them. The system gives the width of its column, not the height of what it
   puts there: the clearance is ours, measured on the tallest case (the closed
   phone, camera included). */
.tab-rail-system .tab-list {
  padding-top: 9.5rem;
}
.tab-rail .tab-item {
  flex: 0 0 3.625rem;
}
.tab-rail .tab-item-after {
  order: 2;
}
.tab-rail .zmanim-fab {
  position: relative;
  left: auto;
  bottom: auto;
  order: 1;
  flex: none;
  align-self: center;
  margin-block: 0.125rem;
  transform: none;
}
.tab-rail .zmanim-fab:active {
  transform: scale(0.92);
}
/* A low screen (the closed phone held on its side): no room for the names,
   and the tabs gather in the middle of the column. The camera sits at one
   end of it, the top or the bottom depending on which way the phone was
   turned, and nothing says which: the middle is clear of both. The icons
   keep a 44 px target. */
@media (max-height: 520px) {
  .tab-rail .tab-list {
    gap: 0.125rem;
    padding-top: 0;
  }
  .tab-rail .tab-item {
    flex-basis: 2.75rem;
  }
  .tab-rail .tab-label {
    display: none;
  }
  .tab-rail .tab-icon {
    transform: none;
  }
  .tab-rail .zmanim-fab {
    width: 2.75rem;
    height: 2.75rem;
  }
}

/* Le temps d'une fête, le rond s'efface derrière la forme de l'objet
   (HolidayFabShape), qui porte l'ombre à sa place ; l'état ouvert se lit
   alors par un halo autour de la forme, l'anneau du rond n'ayant plus de
   rond à entourer. */
.zmanim-fab-shaped {
  background-color: transparent;
  box-shadow: none;
}
.zmanim-fab-shaped.zmanim-fab-active :deep(.fab-shape) {
  filter: drop-shadow(0 6px 10px color-mix(in srgb, var(--color-primary) 45%, transparent))
    drop-shadow(0 0 3px color-mix(in srgb, var(--color-primary) 55%, transparent));
}

:root.perf-lite .tab-icon,
:root.perf-lite .tab-label {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .tab-icon,
  .tab-label {
    transition: none;
  }
}
</style>
