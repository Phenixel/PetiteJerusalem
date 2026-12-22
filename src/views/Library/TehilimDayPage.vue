<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { localeMessagesReady } from "../../i18n";
import { appendHebrewNumeral } from "../../services/hebrewNumerals";
import { pageTitle, seoService } from "../../services/seoService";
import { isNativeApp } from "../../composables/useNativeApp";
import { loadText } from "../../services/textService";
import { psalmsLabel, useTehilimDay } from "../../composables/useTehilimDay";
import { analyticsService } from "../../services/analyticsService";
import { useReadingPinch } from "../../composables/useReadingPinch";
import { useAutoScroll } from "../../composables/useAutoScroll";
import { useKeepAwake } from "../../composables/useKeepAwake";
import { useEntriesTranslation } from "../../composables/useEntriesTranslation";
import AppIcon from "../../components/icons/AppIcon.vue";
import BookEncadrement from "../../components/BookEncadrement.vue";
import ReadingMenu from "../../components/ReadingMenu.vue";
import ReadingProgressBar from "../../components/ReadingProgressBar.vue";
import ReadingSizeControl from "../../components/ReadingSizeControl.vue";
import DailyReadingItem from "./DailyReadingItem.vue";
import { SITE_URL } from "../../config/site";
import { readDeviceState } from "../../services/parcours/deviceStore";

/**
 * The Tehilim of the day: the psalms of the monthly cycle, one under the other.
 *
 * The library announced them with a row of numbers, each leading to its page:
 * reading the fifteen psalms of the 5th of the month took fifteen round trips.
 * They are read in one go, like the chnei mikra, and this page gives them in
 * one go. The library keeps its catalog.
 *
 * The day is the day of the Hebrew month, computed on the device: the page has
 * nothing to load to know what to show.
 *
 * It is the library's reading. For someone who follows the Tehilim of the
 * day in Mon parcours, « Marquer comme lu » waits at the bottom, where the
 * reading ends (TehilimDayMark); they are otherwise read and marked psalm by
 * psalm in the daily book (`/bibliotheque/lecture-du-jour`).
 */

const { t, locale } = useI18n();
// App native : pincer dans la page agrandit le texte lu, pas la page.
useReadingPinch();

/**
 * Le jour hébraïque (il bascule à la chkia du lieu des horaires), relu quand
 * la page revient à l'écran : une app qu'on laisse ouverte et qu'on rouvre le
 * lendemain proposerait sinon les psaumes de la veille. Pendant la lecture,
 * en revanche, rien ne change sous les yeux (`live: false`) : le jour ne
 * bascule qu'entre deux passages.
 */
const { cycle } = useTehilimDay({ live: false });
/** The psalms' translation: its setting in the reading menu. */
const translation = useEntriesTranslation(() => cycle.value.entries);

// Double appui sur le texte : la page descend toute seule, à l'allure choisie
// dans la pastille du bas (AutoScrollPill).
useAutoScroll(() => cycle.value.entries.length > 0);

// L'écran ne s'éteint pas tant que les Tehilim du jour sont à l'écran.
useKeepAwake(() => cycle.value.entries.length > 0);

/**
 * All the psalms are in one file: they are drawn together, once it is there.
 * Each drawn as it came, the first ones pushed the next ones down the screen.
 * A file that does not come is said by the psalms themselves.
 */
const bookReady = ref(false);
const [firstPsalm] = cycle.value.entries;
if (firstPsalm) {
  void loadText(firstPsalm)
    .catch(() => null)
    .finally(() => (bookReady.value = true));
}

const rangeLabel = computed(() => psalmsLabel(cycle.value.psalms, t));

/**
 * The mark at the bottom, for who follows the Tehilim of the day: loaded on
 * demand, and only then (the device says so without loading Mon parcours).
 */
const TehilimDayMark = defineAsyncComponent(
  () => import("../../components/parcours/TehilimDayMark.vue"),
);
const followsTehilim = Object.values(readDeviceState().data.objectives).some(
  (objective) =>
    objective.kind === "cycle" &&
    objective.cycle === "tehilim-month" &&
    objective.deletedAt === undefined,
);
const psalmIds = computed(() => cycle.value.entries.map((entry) => Number(entry.id)));

function applySeoMeta() {
  seoService.setMeta({
    title: pageTitle(`${t("tehilimDay.title")} · ${rangeLabel.value}`),
    description: t("tehilimDay.pageDescription"),
    canonical: SITE_URL + "/bibliotheque/tehilim-du-jour",
  });
}

// Rejoué au changement de langue : les messages en et he arrivent par import
// dynamique, parfois après le montage.
watch([rangeLabel, locale, localeMessagesReady], applySeoMeta, { immediate: true });

onMounted(() => {
  analyticsService.capture("tehilim_day_page_viewed", {
    day: cycle.value.day,
    psalms_count: cycle.value.psalms.length,
  });
});
</script>

<template>
  <!-- On the website, the footer waits below the screen while the text comes. -->
  <main class="mx-auto px-6 py-12" :class="{ 'min-h-screen': !isNativeApp }">
    <div class="max-w-3xl mx-auto">
      <RouterLink to="/bibliotheque/tehilim" class="back-link tap-area mb-4">
        <AppIcon name="arrow-left" :size="14" class="rtl:rotate-180" />
        {{ t("study.types.tehilim") }}
      </RouterLink>

      <h1 class="text-3xl md:text-4xl font-bold text-text-primary tracking-tight pb-1">
        {{ t("tehilimDay.title") }}
      </h1>
      <p class="mt-2 text-text-secondary">{{ t("tehilimDay.hint") }}</p>

      <template v-if="cycle.entries.length">
        <div class="mt-8 flex items-end justify-between gap-3">
          <div class="min-w-0">
            <p class="truncate text-xl font-bold text-text-primary">{{ rangeLabel }}</p>
            <p class="text-sm text-text-secondary">
              {{ t("tehilimDay.dayOfMonth", { day: cycle.day }) }}
            </p>
          </div>

          <!-- Taille du texte (même réglage que le lecteur de la bibliothèque) -->
          <ReadingSizeControl />
        </div>

        <!-- Ce qu'on dit avant de lire des Tehilim : une fois, en tête des
             psaumes du jour (voir EncadrementPlace). Ce qui se dit après les
             attend en bas de page, là où la lecture se termine. -->
        <BookEncadrement corpus="tehilim" part="before" class="mt-6" />

        <!-- Le jour a basculé pendant que la page était de côté : on remonte
             des composants neufs plutôt que de recycler ceux de la veille,
             marque-pages compris. -->
        <div v-if="!bookReady" class="skeleton mt-8 min-h-screen space-y-4" aria-hidden="true">
          <div
            v-for="n in 6"
            :key="n"
            class="h-5 w-full rounded bg-black/10 dark:bg-white/10"
          ></div>
        </div>
        <div v-else :key="cycle.day" class="mt-8 space-y-10">
          <section v-for="entry in cycle.entries" :key="entry.id">
            <h2 class="mb-4 text-lg font-bold text-text-primary">
              {{ appendHebrewNumeral(entry.name) }}
            </h2>
            <DailyReadingItem :entry="entry" in-memory source="library_tehilim_day" />
          </section>
        </div>

        <!-- Le dernier psaume dit, ce qui se dit après la lecture. -->
        <BookEncadrement corpus="tehilim" part="after" class="mt-10" />

        <!-- Followed in Mon parcours: the day is marked read where it ends. -->
        <TehilimDayMark v-if="followsTehilim" :psalms="psalmIds" class="mt-10" />
      </template>

      <p v-else class="mt-10 text-text-secondary">{{ t("tehilimDay.unavailable") }}</p>
    </div>

    <!-- Comme les autres textes de la bibliothèque : le menu de lecture et la
         progression au bas de l'écran. -->
    <ReadingMenu
      :translation-langs="translation.langs.value"
      :translation-lang="translation.lang.value"
    />
    <ReadingProgressBar />
  </main>
</template>
