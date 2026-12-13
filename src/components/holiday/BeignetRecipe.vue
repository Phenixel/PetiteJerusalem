<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { beignetRecipe } from "../../content/beignetRecipe";
import AppModal from "../AppModal.vue";

/**
 * The doughnut recipe, opened by the doughnut drawn on the left of the home
 * page greeting during 'Hanouka (HolidayGreeting.vue): a little surprise,
 * the way the hanukkiah on the right opens the lighting text.
 */
defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: [] }>();

const { t, locale } = useI18n();
const recipe = computed(() => beignetRecipe(locale.value));
</script>

<template>
  <AppModal
    :open="open"
    :title="recipe.title"
    :close-label="t('home.holiday.recipeClose')"
    header-class=""
    panel-class="modal-panel flex max-h-[85dvh] flex-col gap-4 overflow-y-auto animate-[scaleIn_0.3s_ease]"
    @close="emit('close')"
  >
    <p class="-mt-2 text-sm leading-relaxed text-text-secondary">{{ recipe.intro }}</p>

    <section>
      <h4 class="mb-2 text-sm font-bold text-primary">{{ recipe.ingredientsTitle }}</h4>
      <ul class="flex list-disc flex-col gap-1 ps-5 text-sm leading-relaxed text-text-primary">
        <li v-for="item in recipe.ingredients" :key="item">{{ item }}</li>
      </ul>
    </section>

    <section>
      <h4 class="mb-2 text-sm font-bold text-primary">{{ recipe.stepsTitle }}</h4>
      <ol class="flex list-decimal flex-col gap-2 ps-5 text-sm leading-relaxed text-text-primary">
        <li v-for="step in recipe.steps" :key="step">{{ step }}</li>
      </ol>
    </section>
  </AppModal>
</template>
