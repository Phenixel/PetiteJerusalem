<template>
  <footer class="mt-auto px-6 py-8 text-text-secondary transition-colors" role="contentinfo">
    <!-- Le temps d'une fête, ses ornements ouvrent le pied de page. -->
    <p v-if="activeHolidayTheme" class="mb-6 flex justify-center text-primary" aria-hidden="true">
      <HolidayOrnaments :theme="activeHolidayTheme.id" class="text-[2.5rem]" />
    </p>
    <nav
      class="mx-auto mb-4 flex flex-wrap items-center justify-center gap-x-5 text-sm"
      :aria-label="t('footer.discover')"
    >
      <RouterLink class="foot-link" to="/share-reading">{{ t("common.shareReading") }}</RouterLink>
      <RouterLink class="foot-link" to="/bibliotheque">{{ t("study.title") }}</RouterLink>
      <RouterLink class="foot-link" to="/chiourim">{{ t("common.chiourim") }}</RouterLink>
      <RouterLink class="foot-link" :to="localePath('horaires')">{{
        t("zmanim.navTitle")
      }}</RouterLink>
      <!-- Le pied de page a la place d'écrire « Calendrier des fêtes » en
           entier, là où le bandeau et l'onglet de l'app disent « Calendrier ». -->
      <RouterLink class="foot-link" :to="localePath('calendrier')">{{
        t("calendar.link")
      }}</RouterLink>
      <RouterLink class="foot-link" :to="localePath('finirLeChass')">{{
        t("footer.finishChass")
      }}</RouterLink>
      <RouterLink class="foot-link" :to="localePath('partageTehilim')">{{
        t("footer.shareTehilim")
      }}</RouterLink>
      <RouterLink class="foot-link" to="/tehilim">{{ t("footer.tehilimIntentions") }}</RouterLink>
    </nav>

    <!-- The app, offered on the site only. The visitor's home page ends on it
         already, one line above: not twice in the same screen. -->
    <AppDownloadButton v-if="!appOfferedAbove" class="mb-6" />

    <div
      class="mx-auto grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-4 items-center text-center md:text-left"
    >
      <div class="justify-self-center md:justify-self-start">
        <a
          class="hover:text-primary transition-colors font-medium"
          href="https://phenixel.fr"
          target="_blank"
          rel="noopener noreferrer"
          :aria-label="t('footer.madeBy') + ' Phenixel (' + t('footer.about') + ')'"
        >
          {{ t("footer.madeBy") }} <strong>Phenixel</strong> 🐦‍🔥
        </a>
      </div>

      <!-- The links stand in rows and wrap, on a phone as on a tablet: one
           per line made half a screen of them, too close for a finger. -->
      <nav
        class="flex flex-wrap items-center justify-center gap-x-5 md:gap-x-4"
        :aria-label="t('footer.about')"
      >
        <RouterLink class="foot-link" to="/informations">
          {{ t("announcements.title") }}
        </RouterLink>
        <RouterLink class="foot-link" to="/aide">
          {{ t("help.title") }}
        </RouterLink>
        <RouterLink class="foot-link" :to="localePath('aPropos')">
          {{ t("footer.about") }}
        </RouterLink>
        <RouterLink class="foot-link" :to="localePath('mentionsLegales')">
          {{ t("footer.legal") }}
        </RouterLink>
        <RouterLink class="foot-link" :to="localePath('conditions')">
          {{ t("footer.terms") }}
        </RouterLink>
        <RouterLink class="foot-link" :to="localePath('confidentialite')">
          {{ t("footer.privacy") }}
        </RouterLink>
        <button class="foot-link" type="button" @click="openFeedback()">
          {{ t("footer.reportIssue") }}
        </button>
        <button class="foot-link" type="button" @click="reopen">
          {{ t("footer.manageCookies") }}
        </button>
      </nav>

      <div
        class="justify-self-center md:justify-self-end flex gap-1 items-center"
        :aria-label="t('footer.social')"
      >
        <LanguageSelector variant="compact" dropup />
        <a
          class="flex items-center justify-center w-11 h-11 opacity-80 hover:opacity-100 transition-opacity text-text-secondary hover:text-text-primary"
          href="https://github.com/Phenixel/PetiteJerusalem"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="GitHub"
          title="GitHub"
        >
          <AppIcon name="github" :size="20" />
        </a>
        <a
          class="flex items-center justify-center w-11 h-11 opacity-80 hover:opacity-100 transition-opacity text-text-secondary hover:text-text-primary"
          href="https://x.com/Real_Phenixel"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="X"
          title="X"
        >
          <AppIcon name="x-twitter" :size="18" />
        </a>
      </div>
    </div>
  </footer>
</template>

<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { useLocalePath } from "../composables/useLocalePath";
import AppDownloadButton from "./AppDownloadButton.vue";
import LanguageSelector from "./LanguageSelector.vue";
import AppIcon from "./icons/AppIcon.vue";
import { useConsent } from "../composables/useConsent";
import { openFeedback } from "../composables/useFeedback";
import { useHolidayTheme } from "../composables/useHolidayTheme";
import HolidayOrnaments from "./holiday/HolidayOrnaments.vue";

/** The page already ends on the app and its two stores (the visitor's home). */
defineProps<{ appOfferedAbove?: boolean }>();

const { t } = useI18n();
const { activeHolidayTheme } = useHolidayTheme();
// Les pages traduites suivent l'espace de langue de l'URL ouverte.
const { localePath } = useLocalePath();
// Réouvre la bannière de consentement (retrait du consentement possible à tout moment).
const { reopen } = useConsent();
</script>

<style scoped>
/* A quiet link, with 44 px under the finger. */
.foot-link {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  transition: color var(--motion-mid) ease;
}
.foot-link:hover {
  color: var(--color-primary);
}
@media (pointer: fine) {
  .foot-link {
    min-height: 32px;
  }
}
</style>
