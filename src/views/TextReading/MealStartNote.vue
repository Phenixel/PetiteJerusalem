<script setup lang="ts">
import { useI18n } from "vue-i18n";
import AppIcon from "../../components/icons/AppIcon.vue";

/**
 * At the head of Birkat Hamazon, on an evening when its text depends on when
 * the meal began (useMealStart): which meal the text follows, and the way to
 * ask the question again.
 */
defineProps<{ before: boolean; time: string }>();
const emit = defineEmits<{ change: [] }>();

const { t } = useI18n();
</script>

<template>
  <p class="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-text-secondary">
    <span>{{
      t(before ? "textReading.meal.startedBefore" : "textReading.meal.startedAfter", { time })
    }}</span>
    <button
      type="button"
      class="tap-area inline-flex items-center gap-1.5 font-semibold text-primary"
      aria-haspopup="dialog"
      @click="emit('change')"
    >
      <AppIcon name="pencil" :size="13" />
      {{ t("textReading.meal.change") }}
    </button>
  </p>
</template>
