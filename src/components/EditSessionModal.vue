<script setup lang="ts">
import { ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { Session } from "../models/models";
import type { SessionEditData } from "../composables/useSessionEditing";
import { useToast } from "../composables/useToast";
import { deadlineDayOf } from "../services/dateService";
import { isNichmat } from "../services/nichmatChain";
import AppModal from "./AppModal.vue";
import BusyIcon from "./icons/BusyIcon.vue";
import AppDateField from "./AppDateField.vue";
import ToggleSwitch from "./ToggleSwitch.vue";

const { t } = useI18n();
const toast = useToast();

interface Props {
  show: boolean;
  session: Session | null;
  /**
   * The save itself, given by the host screen: the window waits for it and
   * only closes on a success. Before, it emitted an event and closed at
   * once: the write failed into the void, what was typed was lost with it,
   * and the "Sauvegarde..." state never showed.
   */
  save: (data: SessionEditData) => Promise<boolean>;
}

interface Emits {
  (e: "update:show", value: boolean): void;
}

const props = defineProps<Props>();
const emit = defineEmits<Emits>();

const editForm = ref<SessionEditData>({
  name: "",
  description: "",
  dateLimit: "",
  guestEmailRequired: false,
});

const isLoading = ref(false);

// The cross, the veil, Escape and Android's back button all come through
// here (AppModal): none of them closes the window while it is saving.
const closeModal = () => {
  if (isLoading.value) return;
  emit("update:show", false);
};

const saveSession = async () => {
  if (isLoading.value) return;

  if (!editForm.value.name.trim()) {
    toast.error(t("editModal.sessionNameRequired"));
    return;
  }

  if (!editForm.value.dateLimit) {
    toast.error(t("editModal.dateLimitRequired"));
    return;
  }

  isLoading.value = true;
  try {
    const saved = await props.save({
      name: editForm.value.name.trim(),
      description: editForm.value.description.trim(),
      dateLimit: editForm.value.dateLimit,
      guestEmailRequired: editForm.value.guestEmailRequired,
    });
    // En cas d'échec, l'hôte a déjà prévenu ; la modale garde la saisie pour
    // un nouvel essai.
    if (saved) emit("update:show", false);
  } finally {
    isLoading.value = false;
  }
};

// Le formulaire repart de la session à chaque ouverture, et à chaque
// changement de session : une modification abandonnée ne doit pas réapparaître.
const resetForm = () => {
  const session = props.session;
  if (!session) return;
  editForm.value = {
    name: session.name,
    description: session.description || "",
    // Le jour choisi par le créateur (deadlineDayOf), jamais toISOString ni
    // l'instant relu dans le fuseau de l'appareil : la date limite se décalait
    // d'un jour à chaque enregistrement, même pour une correction du titre.
    dateLimit: deadlineDayOf(session),
    guestEmailRequired: session.guestEmailRequired === true,
  };
};

watch([() => props.session, () => props.show], resetForm, { immediate: true });
</script>

<template>
  <AppModal
    :open="show"
    :title="t('editModal.title')"
    :close-disabled="isLoading"
    panel-class="modal-panel !max-w-lg animate-[scaleIn_0.3s_ease]"
    @close="closeModal"
  >
    <form @submit.prevent="saveSession" class="space-y-4">
      <div>
        <label class="block text-sm font-semibold text-text-primary mb-2"
          >{{ t("editModal.sessionName") }} *</label
        >
        <input
          v-model="editForm.name"
          class="field"
          type="text"
          required
          maxlength="300"
          :placeholder="t('editModal.sessionNamePlaceholder')"
        />
      </div>

      <div>
        <label class="block text-sm font-semibold text-text-primary mb-2">{{
          t("common.description")
        }}</label>
        <textarea
          v-model="editForm.description"
          class="field resize-y"
          maxlength="5000"
          :placeholder="t('editModal.descriptionPlaceholder')"
          rows="3"
        ></textarea>
      </div>

      <!-- Nichmat 40 ends with its forty days: its deadline is not edited. -->
      <div v-if="!isNichmat(session)">
        <label class="block text-sm font-semibold text-text-primary mb-2"
          >{{ t("common.dateLimit") }} *</label
        >
        <!-- A day, not a time: the last day counts whole, whatever the hour
             stored (see endOfLocalDay). The datetime-local field let one pick
             an hour that had no effect. -->
        <AppDateField v-model="editForm.dateLimit" :label="t('common.dateLimit')" />
      </div>

      <div>
        <!-- A yes or no of the session: the switch of the settings, not a
               browser checkbox. -->
        <label class="flex cursor-pointer items-start justify-between gap-3">
          <span>
            <span class="block text-sm font-semibold text-text-primary">
              {{ t("newSession.requireGuestEmail") }}
            </span>
            <span class="block text-xs text-text-secondary mt-0.5">
              {{ t("newSession.requireGuestEmailHint") }}
            </span>
          </span>
          <ToggleSwitch v-model="editForm.guestEmailRequired" class="mt-0.5" />
        </label>
      </div>

      <div class="flex gap-3 justify-end pt-2">
        <button type="button" @click="closeModal" class="btn btn-soft" :disabled="isLoading">
          {{ t("common.cancel") }}
        </button>
        <button type="submit" class="btn btn-primary" :disabled="isLoading">
          <BusyIcon :busy="isLoading" />
          {{ isLoading ? t("common.saving") : t("common.save") }}
        </button>
      </div>
    </form>
  </AppModal>
</template>
