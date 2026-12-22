<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { authService } from "../services/authService";
import { analyticsService } from "../services/analyticsService";
import { isAdminEmail } from "../config/admin";
import { isNativeApp } from "../composables/useNativeApp";
import { useScrollFrame } from "../composables/useScrollFrame";
import { useLocalePath } from "../composables/useLocalePath";
import { useOverlay } from "../composables/useOverlayStack";
import { useFocusTrap } from "../composables/useFocusTrap";
import { useHolidayTheme } from "../composables/useHolidayTheme";
import LanguageSelector from "./LanguageSelector.vue";
import AppIcon from "./icons/AppIcon.vue";
import HolidayOrnaments from "./holiday/HolidayOrnaments.vue";

const router = useRouter();
const { t } = useI18n();
const username = ref<string | null>(null);
// Lien vers le backoffice, affiché uniquement pour le compte admin (garde
// UX : la vraie protection reste la garde de route + les rules Firebase).
const isAdmin = ref(false);
const isMobileMenuOpen = ref(false);
let unsubscribeAuth: (() => void) | null = null;

// Le bandeau est collant (top-0) : les barres collantes des pages doivent
// s'arrêter juste en dessous, sinon elles passent dessous et sont coupées.
// On publie sa hauteur réelle (elle change avec le retour à la ligne du titre
// ou la largeur d'écran) plutôt que de la figer dans le CSS.
const header = ref<HTMLElement | null>(null);
let headerObserver: ResizeObserver | null = null;

function publishHeaderHeight(height: number) {
  document.documentElement.style.setProperty("--navbar-height", `${Math.round(height)}px`);
}

// Le bandeau est transparent tant qu'on est en tête de page, téléphone
// compris : un fond beige plein s'y voyait comme une bande posée sur le mur de
// pierre du fond, avec une démarcation nette là où il s'arrêtait. Dès que le
// contenu passe dessous, il prend un fond translucide et flouté, sans quoi les
// titres de la page se liraient à travers les liens. Le seuil est court : le
// fond arrive au premier geste de défilement, pas à mi-page.
const scroll = useScrollFrame();
const isScrolled = computed(() => scroll.value.scrollY > 4);

// L'accueil et les horaires ont une adresse par langue : les liens suivent
// l'espace où l'on est, sinon un visiteur venu d'un résultat anglais en sort
// au premier clic.
const { localePath } = useLocalePath();

// Le temps d'une fête, ses ornements à côté du nom du site.
const { activeHolidayTheme } = useHolidayTheme();

const navLinks = computed(() => [
  { to: localePath("home"), labelKey: "common.home", exact: true },
  // Le Sidour : les tefilot, les brahot et les textes des fêtes, qui
  // vivaient dans la bibliothèque (voir SidourPage).
  { to: "/sidour", labelKey: "common.sidour", exact: true },
  { to: "/share-reading", labelKey: "common.shareReading", exact: true },
  { to: "/bibliotheque", labelKey: "study.title", exact: true },
  { to: "/chiourim", labelKey: "common.chiourim", exact: true },
  { to: localePath("horaires"), labelKey: "zmanim.navTitle", exact: true },
  // Le calendrier des fêtes n'avait qu'un lien discret sous le titre des
  // horaires, que personne ne trouvait. L'app en fait un onglet (PageTabs),
  // le site une entrée de bandeau.
  { to: localePath("calendrier"), labelKey: "calendar.navTitle", exact: true },
]);

function toggleMobileMenu() {
  isMobileMenuOpen.value = !isMobileMenuOpen.value;
}

function closeMobileMenu() {
  isMobileMenuOpen.value = false;
}

// Android's back closes the menu before it navigates (see useOverlayStack).
useOverlay(isMobileMenuOpen, closeMobileMenu);

// The menu covers the page: the keyboard stays in it, Escape closes it.
const menuPanel = ref<HTMLElement | null>(null);
useFocusTrap(isMobileMenuOpen, menuPanel, { onEscape: closeMobileMenu, initial: "root" });

// D'où les utilisateurs ouvrent leur profil (navbar desktop / menu mobile /
// bottom bar native) : sert à comparer l'usage des points d'entrée.
function trackProfileOpened(source: "navbar" | "navbar_mobile") {
  analyticsService.capture("profile_opened", { source });
  if (source === "navbar_mobile") closeMobileMenu();
}

onMounted(() => {
  unsubscribeAuth = authService.onAuthChanged((user) => {
    username.value = user ? user.name || t("common.anonymousUser") : null;
    isAdmin.value = isAdminEmail(user?.email);
  });

  // App native : pas de bandeau rendu, la variable reste à 0.
  if (!header.value) return;
  publishHeaderHeight(header.value.getBoundingClientRect().height);
  if (typeof ResizeObserver === "undefined") return;
  // getBoundingClientRect plutôt que contentRect : ce dernier exclut le
  // padding vertical du bandeau (py-4).
  headerObserver = new ResizeObserver(([entry]) => {
    publishHeaderHeight(entry.target.getBoundingClientRect().height);
  });
  headerObserver.observe(header.value);
});

onUnmounted(() => {
  if (unsubscribeAuth) {
    unsubscribeAuth();
  }
  headerObserver?.disconnect();
  document.documentElement.style.removeProperty("--navbar-height");
});

async function logout() {
  await authService.logout();
  username.value = null;
  closeMobileMenu();
  void router.push("/");
}
function goToLogin() {
  const currentPath = router.currentRoute.value.path;
  void router.push(`/login?redirect=${encodeURIComponent(currentPath)}`);
  closeMobileMenu();
}
</script>

<template>
  <!-- App native : pas de bandeau de site (effet « site web embarqué ») ; la
       navigation passe par la bottom bar (BottomTabBar dans App.vue). -->
  <header
    v-if="!isNativeApp"
    ref="header"
    class="sticky top-0 z-50 flex items-center justify-between gap-4 px-4 py-2.5 md:px-6 md:py-4 transition-colors duration-300"
    :class="
      isScrolled
        ? 'bg-bg-beige/95 dark:bg-gray-900/95 [@media(pointer:fine)]:bg-bg-beige/85 [@media(pointer:fine)]:backdrop-blur-md dark:[@media(pointer:fine)]:bg-gray-900/85'
        : 'bg-transparent'
    "
  >
    <!-- Pas un h1 : chaque page a le sien, le bandeau en doublait le titre
         sur tout le site (deux h1 par page pour les lecteurs d'écran et le
         référencement). -->
    <RouterLink :to="localePath('home')" class="group min-w-0">
      <p
        class="flex items-center gap-3 font-display text-xl md:text-3xl font-bold tracking-tight text-primary"
      >
        <span class="truncate">{{ $t("navbar.title") }}</span>
        <!-- Le temps d'une fête, ses ornements à côté du nom (voir HolidayOrnaments). -->
        <HolidayOrnaments
          v-if="activeHolidayTheme"
          :theme="activeHolidayTheme.id"
          class="shrink-0 text-[1.6em]"
        />
      </p>
      <!-- La baseline coûte une ligne : sur un téléphone, elle passe après le
           reste, le bandeau y gagne la hauteur qu'elle prenait. -->
      <p
        class="hidden md:block text-sm text-text-secondary mt-1 group-hover:text-primary transition-colors"
      >
        {{ $t("navbar.subtitle") }}
      </p>
    </RouterLink>

    <!-- The three-line button. The menu it opens has its own cross: this one
         stays behind the veil. -->
    <button
      type="button"
      @click="toggleMobileMenu"
      class="tap-area flex flex-col justify-around w-7 h-5 shrink-0 bg-transparent border-none cursor-pointer p-0 xl:hidden text-text-primary"
      :aria-label="$t('navbar.mainMenu')"
      aria-haspopup="dialog"
      :aria-expanded="isMobileMenuOpen"
    >
      <span v-for="line in 3" :key="line" class="w-full h-[2.5px] bg-current rounded-pill"></span>
    </button>

    <!-- Navigation desktop. Sept entrées depuis l'arrivée du Sidour : elles ne
         tiennent sur une ligne, avec le nom du site et la connexion, qu'à
         partir de 1280 px ; en dessous, le menu (voir docs/design.md, « Le
         bandeau de navigation »). -->
    <nav class="hidden xl:flex items-center gap-8">
      <div class="flex gap-2 items-center">
        <RouterLink
          v-for="link in navLinks"
          :key="link.to"
          :to="link.to"
          class="nav-link"
          exact-active-class="nav-link-active"
          >{{ $t(link.labelKey) }}</RouterLink
        >
      </div>
      <div class="flex items-center gap-3">
        <button v-if="!username" @click="goToLogin" class="btn btn-soft">
          {{ $t("common.login") }}
        </button>
        <div v-else class="flex items-center gap-2 font-medium text-text-primary">
          <RouterLink v-if="isAdmin" to="/admin" class="btn btn-soft">
            <AppIcon name="settings" :size="15" />
            {{ $t("admin.title") }}
          </RouterLink>
          <RouterLink
            to="/profile"
            class="ph-sensitive flex items-center gap-2 px-3 py-2 rounded-btn hover:bg-black/5 transition-colors dark:hover:bg-white/10"
            @click="trackProfileOpened('navbar')"
          >
            <AppIcon name="user" :size="16" />
            <span data-ph-mask>{{ username }}</span>
          </RouterLink>
          <button
            @click="logout"
            class="icon-btn shrink-0"
            :aria-label="$t('common.logout')"
            :title="$t('common.logout')"
          >
            <AppIcon name="logout" :size="18" />
          </button>
        </div>
      </div>
    </nav>
  </header>

  <!-- Menu mobile et overlay -->
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="isMobileMenuOpen"
        @click="closeMobileMenu"
        class="fixed inset-0 bg-black/40 z-[9998]"
      ></div>
    </Transition>

    <Transition name="slide-menu">
      <nav
        v-if="isMobileMenuOpen"
        ref="menuPanel"
        tabindex="-1"
        role="dialog"
        aria-modal="true"
        :aria-label="$t('navbar.mainMenu')"
        class="fixed top-0 start-0 w-[85vw] max-w-[320px] h-dvh z-[9999] overflow-y-auto bg-surface shadow-pop outline-none"
      >
        <!-- The sign-in block stays at the bottom of the menu while the links
             scroll behind it: on a small phone, or with larger text, it was
             below the screen and nothing said so. -->
        <div class="relative flex flex-col min-h-full p-6 pb-0">
          <div class="mb-6 flex items-center justify-between gap-3">
            <h2
              class="flex items-center gap-3 font-display text-xl font-bold tracking-tight text-primary"
            >
              <span>{{ $t("navbar.title") }}</span>
              <HolidayOrnaments
                v-if="activeHolidayTheme"
                :theme="activeHolidayTheme.id"
                class="text-[1.6em]"
              />
            </h2>
            <button
              type="button"
              class="icon-btn tap-area shrink-0 -me-2"
              :aria-label="$t('common.close')"
              @click="closeMobileMenu"
            >
              <AppIcon name="x" :size="20" />
            </button>
          </div>
          <div class="flex flex-col gap-1">
            <RouterLink
              v-for="link in navLinks"
              :key="link.to"
              :to="link.to"
              @click="closeMobileMenu"
              class="mobile-link"
              exact-active-class="mobile-link-active"
            >
              {{ $t(link.labelKey) }}
            </RouterLink>
          </div>

          <!-- Language selector in mobile menu -->
          <div class="mt-6">
            <p class="text-xs text-text-secondary mb-2 px-1">
              {{ $t("common.language") }}
            </p>
            <LanguageSelector />
          </div>

          <div
            class="sticky bottom-0 -mx-6 mt-auto bg-surface px-6 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]"
          >
            <div class="space-y-2">
              <button v-if="!username" @click="goToLogin" class="btn btn-soft w-full">
                <AppIcon name="login" :size="16" />
                {{ $t("common.login") }}
              </button>
              <template v-else>
                <RouterLink
                  v-if="isAdmin"
                  to="/admin"
                  @click="closeMobileMenu"
                  class="btn btn-soft w-full !justify-start"
                >
                  <AppIcon name="settings" :size="16" />
                  {{ $t("admin.title") }}
                </RouterLink>
                <RouterLink
                  to="/profile"
                  @click="trackProfileOpened('navbar_mobile')"
                  class="ph-sensitive btn btn-soft w-full !justify-start"
                >
                  <AppIcon name="user" :size="16" />
                  <span class="truncate" data-ph-mask>{{ username }}</span>
                </RouterLink>
                <button
                  @click="logout"
                  class="btn w-full !justify-start text-text-secondary hover:text-text-primary"
                  :aria-label="$t('common.logout')"
                  :title="$t('common.logout')"
                >
                  <AppIcon name="logout" :size="16" />
                  {{ $t("common.logout") }}
                </button>
              </template>
            </div>
          </div>
        </div>
      </nav>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* Desktop links: quiet text, the active page gets a short underline bar
   instead of a pill background. */
.nav-link {
  position: relative;
  padding: 0.5rem 0.75rem;
  white-space: nowrap;
  font-weight: 500;
  color: var(--color-text-secondary);
  transition: color 0.2s ease;
}
.nav-link:hover {
  color: var(--color-text-primary);
}
.nav-link::after {
  content: "";
  position: absolute;
  left: 0.75rem;
  right: 0.75rem;
  bottom: 0.1rem;
  height: 2px;
  border-radius: 2px;
  background: var(--color-primary);
  transform: scaleX(0);
  transform-origin: left center;
  transition: transform 0.25s ease;
}
.nav-link-active {
  color: var(--color-text-primary);
}
.nav-link-active::after {
  transform: scaleX(1);
}

/* Mobile links: flat rows, active = primary tint. */
.mobile-link {
  padding: 0.7rem 1rem;
  border-radius: var(--radius-btn);
  font-weight: 500;
  color: var(--color-text-primary);
  transition:
    background-color 0.2s ease,
    color 0.2s ease;
}
.mobile-link:hover {
  background-color: color-mix(in srgb, var(--color-text-primary) 6%, transparent);
}
.mobile-link-active {
  color: var(--color-primary);
  background-color: color-mix(in srgb, var(--color-primary) 10%, transparent);
  font-weight: 600;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.slide-menu-enter-active {
  transition: transform 0.4s var(--ease-enter);
}

.slide-menu-leave-active {
  transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.slide-menu-enter-from,
.slide-menu-leave-to {
  transform: translateX(-100%);
}
/* It comes from the side where the line starts. */
[dir="rtl"] .slide-menu-enter-from,
[dir="rtl"] .slide-menu-leave-to {
  transform: translateX(100%);
}

.slide-menu-enter-to,
.slide-menu-leave-from {
  transform: translateX(0);
}
</style>
