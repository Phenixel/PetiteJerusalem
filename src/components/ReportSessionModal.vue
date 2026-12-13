<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { ReportReason, Session } from "../models/models";
import { moderationService } from "../services/moderationService";
import { isPerpetual } from "../services/perpetualChain";
import { useToast } from "../composables/useToast";
import AppModal from "./AppModal.vue";
import BusyIcon from "./icons/BusyIcon.vue";
import ToggleSwitch from "./ToggleSwitch.vue";

/**
 * Signalement d'une session (exigence App Store 1.2) : motif + détails
 * optionnels, avec la possibilité de bloquer le créateur dans la foulée.
 * Les signalements arrivent dans le backoffice ; au 3e signalement distinct
 * la session est masquée automatiquement.
 *
 * La chaîne perpétuelle fait exception (docs/moderation.md) : un signalement
 * y vise un nom, que les précisions nomment ; elle ne se masque pas toute
 * seule, et son créateur, l'équipe, ne se bloque pas.
 */

const { t } = useI18n();
const toast = useToast();

const props = defineProps<{
  show: boolean;
  session: Session | null;
}>();

const emit = defineEmits<{
  (e: "update:show", value: boolean): void;
  (e: "reported"): void;
  (e: "creator-blocked"): void;
}>();

const REASONS: ReportReason[] = ["inappropriate", "offensive", "spam", "other"];

const perpetual = computed(() => isPerpetual(props.session));
const canBlockCreator = computed(
  () => props.session != null && moderationService.canBlockCreator(props.session),
);

const reason = ref<ReportReason>("inappropriate");
const details = ref("");
const blockCreator = ref(false);
const isSubmitting = ref(false);

watch(
  () => props.show,
  (visible) => {
    if (visible) {
      reason.value = "inappropriate";
      details.value = "";
      blockCreator.value = false;
    }
  },
);

const closeModal = () => emit("update:show", false);

const submitReport = async () => {
  const session = props.session;
  if (!session || isSubmitting.value) return;

  try {
    isSubmitting.value = true;
    await moderationService.reportSession(session, reason.value, details.value);

    const blocks = blockCreator.value && canBlockCreator.value && !!session.personId;
    if (blocks) moderationService.blockCreator(session.personId);

    toast.success(t("moderation.reportSuccess"));
    closeModal();
    emit("reported");
    if (blocks) emit("creator-blocked");
  } catch (error) {
    console.error("Erreur lors du signalement:", error);
    toast.errorFromException(error, t("moderation.reportError"));
  } finally {
    isSubmitting.value = false;
  }
};
</script>

<template>
  <AppModal
    :open="show"
    :title="t('moderation.reportTitle')"
    header-class="mb-2"
    panel-class="modal-panel !max-w-md animate-[scaleIn_0.3s_ease]"
    @close="closeModal"
  >
    <p class="text-sm text-text-secondary mb-5">
      {{ perpetual ? t("moderation.reportSubtitlePerpetual") : t("moderation.reportSubtitle") }}
    </p>

    <form @submit.prevent="submitReport" class="space-y-5">
      <fieldset>
        <legend class="block text-sm font-semibold text-text-secondary mb-2">
          {{ t("moderation.reasonLabel") }}
        </legend>
        <div class="space-y-1.5">
          <label
            v-for="reasonOption in REASONS"
            :key="reasonOption"
            class="flex items-center gap-3 px-3 py-2.5 rounded-lg cursor-pointer transition-colors"
            :class="
              reason === reasonOption
                ? 'bg-primary/10 text-text-primary'
                : 'hover:bg-black/[0.03] dark:hover:bg-white/5'
            "
          >
            <input
              type="radio"
              name="report-reason"
              class="w-4 h-4 accent-primary cursor-pointer shrink-0"
              :value="reasonOption"
              v-model="reason"
            />
            <span class="text-sm font-medium">
              {{ t(`moderation.reasons.${reasonOption}`) }}
            </span>
          </label>
        </div>
      </fieldset>

      <div>
        <label for="report-details" class="block text-sm font-semibold text-text-secondary mb-2">
          {{ t("moderation.detailsLabel") }}
          <span class="font-normal text-text-secondary/70"> ({{ t("guestForm.optional") }}) </span>
        </label>
        <textarea
          id="report-details"
          v-model="details"
          class="field resize-y"
          rows="3"
          maxlength="1000"
          :placeholder="
            perpetual
              ? t('moderation.detailsPlaceholderPerpetual')
              : t('moderation.detailsPlaceholder')
          "
        ></textarea>
      </div>

      <!-- Blocking the creator (an App Store requirement: abusive users can
             be blocked): their sessions disappear from this device. Not on
             the perpetual chain: its creator is the team. A yes or no, so
             the switch of the settings. -->
      <label v-if="canBlockCreator" class="flex cursor-pointer items-start justify-between gap-3">
        <span>
          <span class="block text-sm font-semibold text-text-primary">
            {{ t("moderation.blockCreator") }}
          </span>
          <span class="block text-xs text-text-secondary mt-0.5">
            {{ t("moderation.blockCreatorHint") }}
          </span>
        </span>
        <ToggleSwitch v-model="blockCreator" class="mt-0.5" />
      </label>

      <div class="flex gap-3 pt-1">
        <button type="button" @click="closeModal" class="btn btn-soft flex-1">
          {{ t("common.cancel") }}
        </button>
        <button type="submit" class="btn btn-danger flex-1" :disabled="isSubmitting">
          <BusyIcon :busy="isSubmitting" idle="flag" :idle-size="14" />
          {{ isSubmitting ? t("moderation.reporting") : t("moderation.reportButton") }}
        </button>
      </div>
    </form>
  </AppModal>
</template>
