<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { defineAsyncComponent, ref } from "vue";
import { useHolidayTheme } from "../../composables/useHolidayTheme";
import { analyticsService } from "../../services/analyticsService";
import { HanoukkiaLive } from "../home/homeParts";
import { HOLIDAY_ORNAMENTS } from "./ornaments";

const BeignetRecipe = defineAsyncComponent(() => import("./BeignetRecipe.vue"));

// At 'Hanouka the ornament on the right is a live 'hanoukkia: it bears the
// lights of the evening and leads to the text of the lighting. It pulls the
// times engine (sunset decides which evening it is), so it is one of the
// parts the home route loads that week only (homeParts).

/**
 * La fête sur l'accueil : ses ornements de part et d'autre d'un souhait
 * (« Chana tova oumetouka », « Hag saméah »), au-dessus de la salutation.
 *
 * Posé à même le fond, sans carte : ce n'est pas une donnée qu'on vient
 * consulter mais une parure, et une carte de plus au-dessus du tableau de
 * bord se serait disputé le regard avec celles qui répondent à une question
 * (voir docs/design.md, « The frame must be earned »). Absent hors des fêtes, et
 * absent quand le réglage « Thèmes des fêtes » est coupé : la parure va avec
 * les couleurs, pas sans.
 */
const { t } = useI18n();
const { activeHolidayTheme } = useHolidayTheme();

// The doughnut on the left opens its recipe (owner's idea, December 7, 2026).
const recipeOpen = ref(false);
function openRecipe() {
  recipeOpen.value = true;
  analyticsService.capture("holiday_recipe_opened", { theme: "hanouka" });
}
</script>

<template>
  <p
    v-if="activeHolidayTheme"
    class="holiday-greeting flex items-center justify-center gap-4 text-primary md:gap-6"
  >
    <!-- At 'Hanouka the doughnut opens its recipe, a little surprise. -->
    <button
      v-if="activeHolidayTheme.id === 'hanouka'"
      type="button"
      class="beignet block h-11 w-11 shrink-0 md:h-14 md:w-14"
      :aria-label="t('home.holiday.recipeOpen')"
      :title="t('home.holiday.recipeOpen')"
      @click="openRecipe"
    >
      <component :is="HOLIDAY_ORNAMENTS[activeHolidayTheme.id][0]" />
    </button>
    <span v-else class="block h-11 w-11 shrink-0 md:h-14 md:w-14">
      <component :is="HOLIDAY_ORNAMENTS[activeHolidayTheme.id][0]" />
    </span>
    <span class="font-display text-xl font-bold tracking-tight md:text-3xl">
      {{ t(`home.holiday.${activeHolidayTheme.id}`) }}
    </span>
    <span
      v-if="activeHolidayTheme.id === 'hanouka'"
      class="block h-12 w-12 shrink-0 md:h-16 md:w-16"
    >
      <HanoukkiaLive />
    </span>
    <span v-else class="block h-11 w-11 shrink-0 md:h-14 md:w-14">
      <component :is="HOLIDAY_ORNAMENTS[activeHolidayTheme.id][1]" />
    </span>
    <!-- Teleported into <body>: the greeting keeps a single root. -->
    <BeignetRecipe
      v-if="activeHolidayTheme.id === 'hanouka'"
      :open="recipeOpen"
      @close="recipeOpen = false"
    />
  </p>
</template>

<style scoped>
.holiday-greeting {
  opacity: 0;
  animation: holiday-greeting-enter 0.55s ease-out forwards;
}
@keyframes holiday-greeting-enter {
  from {
    opacity: 0;
    transform: translateY(-6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
@media (prefers-reduced-motion: reduce) {
  .holiday-greeting {
    animation: none;
    opacity: 1;
  }
}
</style>
