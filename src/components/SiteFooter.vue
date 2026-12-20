<template>
  <footer class="mt-auto px-6 py-8 text-text-secondary transition-colors" role="contentinfo">
    <!-- Le temps d'une fête, ses ornements ouvrent le pied de page. -->
    <p v-if="activeHolidayTheme" class="mb-6 flex justify-center text-primary" aria-hidden="true">
      <HolidayOrnaments :theme="activeHolidayTheme.id" class="text-[2.5rem]" />
    </p>
    <nav
      class="mx-auto mb-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm"
      :aria-label="t('footer.discover')"
    >
      <RouterLink class="hover:text-primary transition-colors" to="/share-reading">{{
        t("common.shareReading")
      }}</RouterLink>
      <RouterLink class="hover:text-primary transition-colors" to="/bibliotheque">{{
        t("study.title")
      }}</RouterLink>
      <RouterLink class="hover:text-primary transition-colors" to="/chiourim">{{
        t("common.chiourim")
      }}</RouterLink>
      <RouterLink class="hover:text-primary transition-colors" :to="localePath('horaires')">{{
        t("zmanim.navTitle")
      }}</RouterLink>
      <!-- Le pied de page a la place d'écrire « Calendrier des fêtes » en
           entier, là où le bandeau et l'onglet de l'app disent « Calendrier ». -->
      <RouterLink class="hover:text-primary transition-colors" :to="localePath('calendrier')">{{
        t("calendar.link")
      }}</RouterLink>
      <RouterLink class="hover:text-primary transition-colors" :to="localePath('finirLeChass')">{{
        t("footer.finishChass")
      }}</RouterLink>
      <RouterLink class="hover:text-primary transition-colors" :to="localePath('partageTehilim')">{{
        t("footer.shareTehilim")
      }}</RouterLink>
      <RouterLink class="hover:text-primary transition-colors" to="/tehilim">{{
        t("footer.tehilimIntentions")
      }}</RouterLink>
    </nav>

    <!-- Le téléchargement de l'app : proposé sur le site web seulement. -->
    <AppDownloadButton class="mb-8" />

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

      <!-- From md up the links stand in a row between the signature and the
           languages; they wrap rather than run past the edge of a tablet
           (eight links are wider than its middle column). -->
      <nav
        class="flex flex-col md:flex-row md:flex-wrap gap-2 md:gap-x-4 md:gap-y-1 items-center justify-center"
        :aria-label="t('footer.about')"
      >
        <RouterLink class="hover:text-primary transition-colors" to="/informations">
          {{ t("announcements.title") }}
        </RouterLink>
        <RouterLink class="hover:text-primary transition-colors" to="/aide">
          {{ t("help.title") }}
        </RouterLink>
        <RouterLink class="hover:text-primary transition-colors" :to="localePath('aPropos')">
          {{ t("footer.about") }}
        </RouterLink>
        <RouterLink
          class="hover:text-primary transition-colors"
          :to="localePath('mentionsLegales')"
        >
          {{ t("footer.legal") }}
        </RouterLink>
        <RouterLink class="hover:text-primary transition-colors" :to="localePath('conditions')">
          {{ t("footer.terms") }}
        </RouterLink>
        <RouterLink
          class="hover:text-primary transition-colors"
          :to="localePath('confidentialite')"
        >
          {{ t("footer.privacy") }}
        </RouterLink>
        <button class="hover:text-primary transition-colors" type="button" @click="openFeedback()">
          {{ t("footer.reportIssue") }}
        </button>
        <button class="hover:text-primary transition-colors" type="button" @click="reopen">
          {{ t("footer.manageCookies") }}
        </button>
      </nav>

      <div
        class="justify-self-center md:justify-self-end flex gap-4 items-center"
        :aria-label="t('footer.social')"
      >
        <LanguageSelector variant="compact" dropup />
        <a
          class="flex items-center justify-center w-6 h-6 opacity-80 hover:opacity-100 transition-opacity text-text-secondary hover:text-text-primary"
          href="https://github.com/Phenixel/PetiteJerusalem"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="GitHub"
          title="GitHub"
        >
          <AppIcon name="github" :size="20" />
        </a>
        <a
          class="flex items-center justify-center w-6 h-6 opacity-80 hover:opacity-100 transition-opacity text-text-secondary hover:text-text-primary"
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

const { t } = useI18n();
const { activeHolidayTheme } = useHolidayTheme();
// Les pages traduites suivent l'espace de langue de l'URL ouverte.
const { localePath } = useLocalePath();
// Réouvre la bannière de consentement (retrait du consentement possible à tout moment).
const { reopen } = useConsent();
</script>
