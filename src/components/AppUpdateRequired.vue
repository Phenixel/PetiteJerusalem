<script setup lang="ts">
/**
 * The screen of a major update: it covers the app with only « Mettre à
 * jour », which opens the store (composables/useUpdatePrompt.ts decides when,
 * on Android after Google's immediate flow could not run or was left). It
 * has no way out on purpose: a major version is required (the owner's rule,
 * services/updatePrompt.ts).
 */
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { useFocusTrap } from "../composables/useFocusTrap";
import { answerRequiredUpdate } from "../composables/useUpdatePrompt";

const { t } = useI18n();

// The keyboard stays on the one button; Escape does nothing, by the same rule.
const screen = ref<HTMLElement | null>(null);
useFocusTrap(ref(true), screen);
</script>

<template>
  <div
    ref="screen"
    tabindex="-1"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="app-update-required-title"
    aria-describedby="app-update-required-text"
    class="fixed inset-0 edge-pad z-[10000] flex flex-col items-center justify-center bg-bg-beige px-8 text-center outline-none dark:bg-gray-900"
  >
    <p id="app-update-required-title" class="font-display text-[28px] font-bold leading-tight">
      {{ t("appUpdate.requiredTitle") }}
    </p>
    <p
      id="app-update-required-text"
      class="mt-3 max-w-sm text-[15px] leading-normal text-text-secondary"
    >
      {{ t("appUpdate.requiredText") }}
    </p>
    <button type="button" class="btn btn-primary update-required" @click="answerRequiredUpdate">
      {{ t("appUpdate.action") }}
    </button>
  </div>
</template>

<style scoped>
.update-required {
  width: 100%;
  max-width: 24rem;
  min-height: 48px;
  margin-top: 28px;
  font-size: 15px;
  font-weight: 700;
}
</style>
