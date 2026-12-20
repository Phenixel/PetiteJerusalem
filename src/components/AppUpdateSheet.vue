<script setup lang="ts">
/**
 * The window at the foot of the screen that offers a minor update when the
 * app opens: « Mettre à jour » or « Plus tard » (composables/useUpdatePrompt.ts
 * decides when, services/updatePrompt.ts holds the rule).
 *
 * Two forms:
 * - `available` (iOS, or Android when Google cannot show its own sheet): the
 *   button opens the store listing;
 * - `ready` (Android): the update accepted in Google's sheet has downloaded,
 *   the button restarts the app to install it.
 *
 * Closing it any other way (the cross, the veil, a swipe down, back) counts
 * as « Plus tard ». The banner at the head of the app stays as it is.
 */
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { answerUpdateLater, answerUpdateNow, updateSheet } from "../composables/useUpdatePrompt";
import BottomSheet from "./parcours/BottomSheet.vue";

const { t } = useI18n();

const ready = computed(() => updateSheet.value === "ready");
</script>

<template>
  <BottomSheet
    :open="updateSheet !== null"
    :label="ready ? t('appUpdate.readyTitle') : t('appUpdate.sheetTitle')"
    @close="answerUpdateLater"
  >
    <p class="font-display text-[26px] font-bold leading-tight">
      {{ ready ? t("appUpdate.readyTitle") : t("appUpdate.sheetTitle") }}
    </p>
    <p class="mt-1.5 text-[15px] leading-normal text-text-secondary">
      {{ ready ? t("appUpdate.readyText") : t("appUpdate.sheetText") }}
    </p>
    <button type="button" class="btn btn-primary update-now" @click="answerUpdateNow">
      {{ ready ? t("appUpdate.restart") : t("appUpdate.action") }}
    </button>
    <button type="button" class="btn btn-soft update-later" @click="answerUpdateLater">
      {{ t("appUpdate.later") }}
    </button>
  </BottomSheet>
</template>

<style scoped>
.update-now,
.update-later {
  width: 100%;
  min-height: 48px;
  font-size: 15px;
  font-weight: 700;
}

.update-now {
  margin-top: 20px;
}

.update-later {
  margin-top: 10px;
}
</style>
