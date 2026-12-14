<script setup lang="ts">
import { useI18n } from "vue-i18n";
import MockPinch from "../mock/MockPinch.vue";
import MockReadingMenu from "../mock/MockReadingMenu.vue";
import MockAutoScroll from "../mock/MockAutoScroll.vue";

/**
 * The last page: the gestures of the reader. None of them can be guessed,
 * hence the screenshots that show them being made (each one is a drawn piece
 * of the app, see components/mock, so it follows the chosen theme and
 * language).
 *
 * The texts are those of the reader's tips (`tips.reading.*`): the same
 * gestures must be told the same way. Whoever skips this page finds them
 * there, while reading.
 */

const { t } = useI18n();

const gestures = [
  { component: MockReadingMenu, key: "menu" },
  { component: MockPinch, key: "pinch" },
  { component: MockAutoScroll, key: "autoScroll" },
] as const;
</script>

<template>
  <div>
    <h1 class="mb-3 text-3xl font-bold text-text-primary sm:text-4xl">
      {{ t("onboarding.gestures.title") }}
    </h1>
    <p class="mb-8 text-lg text-text-secondary">
      {{ t("onboarding.gestures.intro") }}
    </p>

    <figure v-for="gesture in gestures" :key="gesture.key" class="mb-8 last:mb-0">
      <component :is="gesture.component" />
      <figcaption class="mt-3">
        <span class="block font-semibold text-text-primary">
          {{ t(`tips.reading.${gesture.key}.title`) }}
        </span>
        <span class="mt-0.5 block text-sm text-text-secondary">
          {{ t(`tips.reading.${gesture.key}.text`) }}
        </span>
      </figcaption>
    </figure>
  </div>
</template>
