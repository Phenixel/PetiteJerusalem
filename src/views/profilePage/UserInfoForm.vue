<script setup lang="ts">
import { ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { authService } from "../../services/authService";
import type { User } from "../../services/authService";
import { ModerationError } from "../../services/moderationService";
import { analyticsService } from "../../services/analyticsService";
import AppIcon from "../../components/icons/AppIcon.vue";
import EmailVerification from "./EmailVerification.vue";

const { t } = useI18n();

const props = withDefaults(
  defineProps<{
    user: User;
    /** Le titre de la section. La sous-page de l'app porte déjà le sien. */
    showTitle?: boolean;
  }>(),
  { showTitle: true },
);

// Le parent tient l'utilisateur affiché (le titre de la page en vit) : il
// reçoit celui que Firebase renvoie une fois le nom enregistré.
const emit = defineEmits<{
  (e: "update", user: User): void;
}>();

const isEditing = ref(false);
const isSaving = ref(false);
const successMessage = ref("");
const errorMessage = ref("");
const name = ref(props.user?.name || "");

watch(
  () => props.user,
  (newUser) => {
    if (newUser) {
      name.value = newUser.name;
    }
  },
  { immediate: true },
);

const clearMessages = () => {
  successMessage.value = "";
  errorMessage.value = "";
};

const startEdit = () => {
  clearMessages();
  name.value = props.user?.name || "";
  isEditing.value = true;
};

const cancelEdit = () => {
  clearMessages();
  name.value = props.user?.name || "";
  isEditing.value = false;
};

const save = async () => {
  clearMessages();

  const trimmed = name.value.trim();
  if (!trimmed) {
    errorMessage.value = t("profile.nameRequired");
    return;
  }

  // Rien à enregistrer : on referme sans appeler Firebase.
  if (trimmed === props.user.name) {
    isEditing.value = false;
    return;
  }

  try {
    isSaving.value = true;
    const updated = await authService.updateDisplayName(trimmed);
    analyticsService.capture("profile_name_updated");
    emit("update", updated);
    successMessage.value = t("profile.nameUpdated");
    // Le mode édition ne se referme qu'en cas de succès : sinon la saisie
    // disparaîtrait avec l'échec, sans rien avoir enregistré.
    isEditing.value = false;
  } catch (error) {
    console.error("Erreur lors de la sauvegarde du nom d'affichage:", error);
    // Terme refusé par la modération : son message dit lequel, bien plus
    // utile que le message générique.
    errorMessage.value =
      error instanceof ModerationError ? error.message : t("profile.nameUpdateError");
  } finally {
    isSaving.value = false;
  }
};
</script>

<template>
  <div class="animate-[fadeIn_0.3s_ease]">
    <div
      class="flex items-center gap-3"
      :class="showTitle ? 'justify-between mb-8' : 'justify-end mb-4'"
    >
      <h2 v-if="showTitle" class="text-2xl font-bold text-text-primary">
        {{ t("profile.myInformation") }}
      </h2>
      <button v-if="!isEditing" @click="startEdit" class="btn btn-soft">
        <AppIcon name="pencil" :size="14" /> {{ t("common.edit") }}
      </button>
      <div v-else class="flex gap-2">
        <button @click="save" :disabled="isSaving" class="btn btn-primary disabled:opacity-60">
          {{ isSaving ? t("common.saving") : t("common.save") }}
        </button>
        <button @click="cancelEdit" :disabled="isSaving" class="btn btn-soft disabled:opacity-60">
          {{ t("common.cancel") }}
        </button>
      </div>
    </div>

    <!-- Messages de feedback -->
    <p
      v-if="successMessage"
      class="mb-6 flex items-center gap-2 font-medium text-green-700 dark:text-green-300"
    >
      {{ successMessage }}
    </p>

    <p
      v-if="errorMessage"
      class="mb-6 flex items-center gap-2 font-medium text-red-700 dark:text-red-300"
    >
      {{ errorMessage }}
    </p>

    <div class="card p-6 sm:p-8 max-w-2xl">
      <form @submit.prevent="save" class="space-y-6">
        <div>
          <label
            for="profile-display-name"
            class="block text-sm font-semibold text-text-secondary mb-2"
            >{{ t("profile.displayName") }}</label
          >
          <input
            id="profile-display-name"
            v-model="name"
            :disabled="!isEditing || isSaving"
            class="field disabled:opacity-60"
            type="text"
            autocomplete="name"
            maxlength="60"
          />
        </div>

        <!-- L'adresse et l'identifiant ne se modifient pas : ils se lisent
             comme un texte, pas comme un champ. Encadrés, ils étaient touchés
             à répétition (docs/design.md, « Ce qui ne se modifie pas n'a pas
             l'air d'un champ »). -->
        <div>
          <p class="block text-sm font-semibold text-text-secondary mb-1">
            {{ t("common.emailAddress") }}
          </p>
          <p class="text-text-primary break-all" data-ph-mask>{{ user.email }}</p>
          <p class="text-xs text-text-secondary mt-1">
            {{ t("profile.emailReadOnly") }}
          </p>
          <EmailVerification :user-id="user.id" />
        </div>

        <div>
          <p class="block text-sm font-semibold text-text-secondary mb-1">
            {{ t("profile.userId") }}
          </p>
          <p class="font-mono text-sm text-text-secondary break-all select-all">
            {{ user.id }}
          </p>
        </div>

        <!-- Bouton caché : il donne à la touche Entrée de quoi valider. -->
        <button v-if="isEditing" type="submit" class="hidden" :disabled="isSaving"></button>
      </form>
    </div>
  </div>
</template>
