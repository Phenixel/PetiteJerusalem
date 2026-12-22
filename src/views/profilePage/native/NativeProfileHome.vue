<script setup lang="ts">
/**
 * Le profil de l'app native : une page de réglages rangée comme celles d'un
 * téléphone, et non plus le menu latéral du site posé sur un écran étroit.
 *
 * Sur le site, le profil est un menu à gauche et un panneau à droite : il y a
 * la place, et un clic change de panneau. Dans l'app, ce menu passait en tête
 * de page, le panneau dessous, et chaque onglet faisait défiler jusqu'au
 * contenu. Ici, la page est une liste de lignes rangées par groupe, chacune
 * disant où elle mène et ce qui y est réglé ; un appui ouvre une vraie
 * sous-page (NativeProfileSection), avec son adresse et son retour arrière.
 *
 * Les groupes, dans l'ordre où l'on vient les chercher :
 *  - l'identité (ou, sans compte, l'invitation à en créer un) ;
 *  - mes lectures : les raccourcis vers ce qui vivait autrefois dans le profil ;
 *  - réglages : apparence, langue, notifications, préférences ;
 *  - mon compte : sécurité, déconnexion ;
 *  - aide et informations : ce que le pied de page du site porte.
 *
 * Voir docs/design.md, « The app profile is a list, not a menu ».
 */
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { authService, type User } from "../../../services/authService";
import { analyticsService } from "../../../services/analyticsService";
import { seoService } from "../../../services/seoService";
import { feedbackContext } from "../../../services/feedbackService";
import { SITE_URL } from "../../../config/site";
import { useTheme } from "../../../composables/useTheme";
import { useColorScheme } from "../../../composables/useColorScheme";
import { useLocale } from "../../../composables/useLocale";
import { refreshPermission, useZmanReminders } from "../../../composables/useZmanReminders";
import { useZmanimOpinion } from "../../../composables/useZmanimOpinion";
import { useConsent } from "../../../composables/useConsent";
import { useConfirm } from "../../../composables/useConfirm";
import { useHolidayTheme } from "../../../composables/useHolidayTheme";
import { useSupportUnread } from "../../../composables/useSupportUnread";
import { WHATS_NEW_VERSION } from "../../../composables/useWhatsNew";
import AppIcon from "../../../components/icons/AppIcon.vue";
import type { IconName } from "../../../components/icons/registry";
import HolidayOrnaments from "../../../components/holiday/HolidayOrnaments.vue";
import SettingsGroup from "../../../components/settings/SettingsGroup.vue";
import SettingsRow from "../../../components/settings/SettingsRow.vue";
// Chargée à la demande : Mon parcours tire le calendrier hébraïque.
const ProfileStreakPill = defineAsyncComponent(
  () => import("../../../components/parcours/ProfileStreakPill.vue"),
);
const ProfileParcoursRow = defineAsyncComponent(
  () => import("../../../components/parcours/ProfileParcoursRow.vue"),
);

const { t } = useI18n();

const currentUser = ref<User | null>(null);
const isLoading = ref(true);

const displayName = computed(() => currentUser.value?.name || t("common.anonymousUser"));
/** L'initiale du nom, dans le rond : une lettre, hébreu compris. */
const initial = computed(() => Array.from(displayName.value.trim())[0]?.toUpperCase() ?? "?");

// Le temps d'une fête, ses ornements accompagnent le nom, comme sur le
// bandeau du profil du site.
const { activeHolidayTheme } = useHolidayTheme();

// Ce que le compte apporte : les mêmes entrées que l'invitation du site.
const guestBenefits = computed<{ icon: IconName; label: string }[]>(() => [
  { icon: "users", label: t("profile.guestBenefits.sessions") },
  { icon: "book", label: t("profile.guestBenefits.parcours") },
  { icon: "bell", label: t("profile.guestBenefits.reminders") },
  { icon: "bookmark", label: t("profile.guestBenefits.sync") },
]);

// ---- Ce qui est réglé, lu au bout de chaque ligne --------------------------

const { currentThemeId } = useTheme();
const { currentSchemeId } = useColorScheme();
const appearanceValue = computed(
  () =>
    `${t(`profile.themes.${currentThemeId.value}`)} · ${t(`profile.appearances.${currentSchemeId.value}`)}`,
);

const { currentLocale, availableLocales } = useLocale();
const languageValue = computed(
  () => availableLocales.find((locale) => locale.code === currentLocale.value)?.label ?? "",
);

// Les rappels d'horaires et celui de l'entrée du Chabbat : ceux dont la
// sous-page Notifications fait le compte. Bloquées par le système, elles le
// disent à la place du nombre, qui mentirait.
const { reminders, restEnabled, permission } = useZmanReminders();
const notificationsBlocked = computed(() => permission.value === "denied");
const notificationsValue = computed(() => {
  if (notificationsBlocked.value) return t("profile.native.notificationsBlocked");
  const count = reminders.value.length + (restEnabled.value ? 1 : 0);
  return t("profile.native.notificationsSummary", { n: count }, count);
});

const { opinion } = useZmanimOpinion();
const preferencesValue = computed(() => t(`zmanim.opinions.${opinion.value}.short`));

// ---- Help and information ----------------------------------------------------

// Reopens the consent banner (consent can be withdrawn at any time).
const { reopen: reopenConsent } = useConsent();

const infoPages = [
  { to: "/informations", labelKey: "announcements.title", icon: "bell" },
  { to: "/a-propos", labelKey: "footer.about", icon: "info" },
  { to: "/mentions-legales", labelKey: "footer.legal", icon: "align-left" },
  { to: "/confidentialite", labelKey: "footer.privacy", icon: "eye" },
] as const;

// La version installée, au pied de la page : c'est elle qu'on demande à qui
// écrit pour un bug, et elle se trouve ici sans fouiller le téléphone.
const version = ref<string | null>(null);

// ---- Compte -----------------------------------------------------------------

const { confirm } = useConfirm();

// Sur le site, la déconnexion est un bouton à part ; ici, c'est une ligne
// parmi d'autres, qu'un pouce touche par mégarde en visant sa voisine, et se
// reconnecter demande un mot de passe et le réseau : elle pose la question.
// La page reste ensuite : elle bascule d'elle-même en réglages d'appareil
// (l'abonnement ci-dessous).
const logout = async () => {
  const accepted = await confirm({
    title: t("profile.native.logoutConfirm"),
    message: t("profile.native.logoutConfirmHint"),
    confirmLabel: t("common.logout"),
    danger: true,
  });
  if (accepted) await authService.logout();
};

// Les raccourcis mènent vers ce qui vivait dans le profil : le même suivi
// que sur le site, pour vérifier que les habitués les retrouvent.
const trackShortcut = (shortcut: string) => {
  analyticsService.capture("profile_shortcut_clicked", { shortcut });
};

// Nous écrire : une réponse de l'équipe pas encore lue se voit sur la ligne.
const support = useSupportUnread();
const supportValue = computed(() =>
  support.unread.value > 0
    ? t("support.unreadCount", { n: support.unread.value }, support.unread.value)
    : undefined,
);

let unsubscribeAuth: (() => void) | null = null;

onMounted(() => {
  let checkedFor: string | null | undefined;
  unsubscribeAuth = authService.onAuthChanged((user) => {
    currentUser.value = user;
    isLoading.value = false;
    const id = user?.id ?? null;
    if (id !== checkedFor) {
      checkedFor = id;
      void support.check(!!user);
    }
  });
  // La permission se change dans les réglages du téléphone, hors de l'app :
  // relue à chaque arrivée plutôt que de se fier au dernier état vu.
  void refreshPermission();
  void feedbackContext().then((context) => {
    version.value = context.version;
  });

  const url = SITE_URL + "/profile";
  seoService.setMeta({
    title: t("seo.profileTitle"),
    description: t("seo.profileDescription"),
    canonical: url,
    og: { url },
  });
});

onUnmounted(() => {
  unsubscribeAuth?.();
});
</script>

<template>
  <main class="mx-auto w-full max-w-xl px-4 pt-8 pb-10">
    <!-- While the session's verdict comes: gray shapes stand where the
         round, the name and the first rows will be (no ring, no page jump).
         They wait a moment before showing: a verdict that comes at once
         shows nothing. -->
    <div v-if="isLoading" aria-busy="true">
      <p class="sr-only" role="status">{{ t("profile.loadingProfile") }}</p>
      <div class="skeleton" aria-hidden="true">
        <div class="mb-8 flex flex-col items-center">
          <div class="h-20 w-20 rounded-full bg-black/10 dark:bg-white/10"></div>
          <div class="mt-4 h-7 w-40 rounded-lg bg-black/10 dark:bg-white/10"></div>
          <div class="mt-2.5 h-4 w-52 rounded bg-black/10 dark:bg-white/10"></div>
          <div class="mt-4 h-9 w-36 rounded-btn bg-black/10 dark:bg-white/10"></div>
        </div>
        <div class="space-y-3">
          <div v-for="n in 4" :key="n" class="h-16 rounded-card bg-black/10 dark:bg-white/10"></div>
        </div>
      </div>
    </div>

    <template v-else>
      <!-- Connecté : qui l'on est, d'un coup d'oeil. Le rond porte la couleur
           du thème, c'est la seule touche pleine de la page. -->
      <header v-if="currentUser" class="relative mb-8 flex flex-col items-center text-center">
        <!-- Le rond, et à cheval sur son bas, côté fin, la pastille de la
             lumière de la série et de son compte (la toucher ouvre Mes lumières). -->
        <span class="relative">
          <span
            class="font-display flex h-20 w-20 items-center justify-center rounded-full bg-brand text-4xl text-on-brand"
            aria-hidden="true"
          >
            {{ initial }}
          </span>
          <ProfileStreakPill overlap class="absolute -bottom-2 -end-10" />
        </span>
        <h1 class="mt-4 text-2xl font-bold tracking-tight text-text-primary">
          {{ displayName }}
        </h1>
        <p v-if="currentUser.email" class="mt-1 text-sm text-text-secondary" data-ph-mask>
          {{ currentUser.email }}
        </p>
        <RouterLink to="/profile/account" class="btn btn-soft btn-sm mt-4">
          <AppIcon name="pencil" :size="14" />
          {{ t("profile.native.editProfile") }}
        </RouterLink>
        <HolidayOrnaments
          v-if="activeHolidayTheme"
          :theme="activeHolidayTheme.id"
          class="absolute end-0 top-0 text-[2.25rem] text-primary"
          aria-hidden="true"
        />
      </header>

      <!-- Sans compte : la page est celle des réglages, et le compte se
           propose en tête, sans insister : une carte, deux boutons. -->
      <template v-else>
        <h1 class="mb-6 text-center text-3xl font-bold tracking-tight text-text-primary">
          {{ t("profile.guestTitle") }}
        </h1>
        <section class="card mb-8 p-5">
          <p class="text-sm leading-relaxed text-text-secondary">
            {{ t("profile.guestSettingsHint") }}
          </p>
          <ul class="mt-3 space-y-2 text-sm leading-relaxed text-text-primary">
            <li
              v-for="benefit in guestBenefits"
              :key="benefit.icon"
              class="flex items-start gap-2.5"
            >
              <AppIcon :name="benefit.icon" :size="15" class="mt-1 shrink-0 text-primary" />
              <span>{{ benefit.label }}</span>
            </li>
          </ul>
          <!-- L'un sous l'autre : côte à côte, « Créer un compte » passait
               sur deux lignes dans la moitié d'un téléphone. -->
          <div class="mt-5 flex flex-col gap-2.5">
            <RouterLink to="/login?mode=signup" class="btn btn-primary">
              {{ t("accountCta.signup") }}
            </RouterLink>
            <RouterLink to="/login" class="btn btn-soft">
              {{ t("accountCta.login") }}
            </RouterLink>
          </div>
        </section>
      </template>

      <div class="flex flex-col gap-7">
        <!-- Mon parcours se tient sans compte, sur ce téléphone : sa ligne est
             là pour tous, avec la journée. Les chaînes de lecture, elles,
             suivent le compte. -->
        <SettingsGroup :title="t('profile.native.groups.reading')">
          <ProfileParcoursRow />
          <SettingsRow
            v-if="currentUser"
            icon="users"
            :label="t('home.dashboard.sessionsTitle')"
            to="/share-reading"
            @click="trackShortcut('my_sessions')"
          />
        </SettingsGroup>

        <!-- Without an account the page itself is called « Réglages »: the
             group says where these are kept instead of repeating it. -->
        <SettingsGroup
          :title="
            t(currentUser ? 'profile.native.groups.settings' : 'profile.native.groups.device')
          "
        >
          <SettingsRow
            icon="palette"
            :label="t('profile.tabs.appearance')"
            :value="appearanceValue"
            to="/profile/appearance"
          />
          <SettingsRow
            icon="languages"
            :label="t('profile.languageTitle')"
            :value="languageValue"
            to="/profile/language"
          />
          <SettingsRow
            icon="bell"
            :label="t('profile.tabs.notifications')"
            :value="notificationsValue"
            :warn="notificationsBlocked"
            to="/profile/notifications"
          />
          <SettingsRow
            icon="settings"
            :label="t('profile.tabs.preferences')"
            :value="preferencesValue"
            to="/profile/preferences"
          />
        </SettingsGroup>

        <SettingsGroup v-if="currentUser" :title="t('profile.native.groups.account')">
          <SettingsRow icon="lock" :label="t('security.title')" to="/profile/security" />
          <SettingsRow icon="logout" :label="t('common.logout')" tone="danger" @click="logout" />
        </SettingsGroup>

        <!-- The help center holds the guides, the "what's new" video, the
             introduction and the tips to see again (docs/help-center.md);
             the version's own page, its passages and their questions, is
             one touch away. -->
        <SettingsGroup :title="t('profile.native.groups.help')">
          <SettingsRow icon="help" :label="t('help.title')" to="/aide" />
          <SettingsRow
            icon="play"
            :label="t('help.whatsNew.title', { version: WHATS_NEW_VERSION })"
            :to="`/aide/nouveautes/${WHATS_NEW_VERSION}`"
          />
          <SettingsRow
            icon="message"
            :label="t('footer.reportIssue')"
            :value="supportValue"
            :warn="support.unread.value > 0"
            to="/contact"
          />
        </SettingsGroup>

        <SettingsGroup :title="t('profile.native.groups.info')">
          <SettingsRow
            v-for="page in infoPages"
            :key="page.to"
            :icon="page.icon"
            :label="t(page.labelKey)"
            :to="page.to"
          />
          <SettingsRow icon="cookie" :label="t('footer.manageCookies')" @click="reopenConsent" />
        </SettingsGroup>
      </div>

      <!-- Le pied de page du site, en petit : qui fait l'app, où la suivre,
           et la version installée. -->
      <footer
        class="mt-10 flex flex-col items-center gap-3 text-center text-sm text-text-secondary"
      >
        <a
          class="font-medium transition-colors hover:text-primary"
          href="https://phenixel.fr"
          target="_blank"
          rel="noopener noreferrer"
        >
          {{ t("footer.madeBy") }} <strong>Phenixel</strong> 🐦‍🔥
        </a>
        <div class="flex items-center gap-2">
          <a
            class="icon-btn"
            href="https://github.com/Phenixel/PetiteJerusalem"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="GitHub"
            title="GitHub"
          >
            <AppIcon name="github" :size="19" />
          </a>
          <a
            class="icon-btn"
            href="https://x.com/Real_Phenixel"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="X"
            title="X"
          >
            <AppIcon name="x-twitter" :size="17" />
          </a>
        </div>
        <p v-if="version" class="text-xs tabular-nums">
          {{ t("profile.native.version", { version }) }}
        </p>
      </footer>
    </template>
  </main>
</template>
