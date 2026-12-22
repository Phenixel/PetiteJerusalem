<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import { useI18n } from "vue-i18n";
import { authService } from "../../services/authService";
import { authErrorCode, isAuthCancellation, isUnanswered } from "../../services/authErrors";
import { useRouter } from "vue-router";
import AppIcon from "../../components/icons/AppIcon.vue";
import BusyIcon from "../../components/icons/BusyIcon.vue";
import { analyticsService } from "../../services/analyticsService";
import { appPlatform } from "../../config/platform";

withDefaults(
  defineProps<{
    /** Le titre de la section. La sous-page de l'app porte déjà le sien. */
    showTitle?: boolean;
  }>(),
  { showTitle: true },
);

const router = useRouter();
const { t } = useI18n();

const passwordForm = ref({
  currentPassword: "",
  newPassword: "",
  confirmPassword: "",
});

const isChangingPassword = ref(false);
const isDeletingAccount = ref(false);
const showDeleteConfirmation = ref(false);
/**
 * Compte à mot de passe : Firebase exige une connexion de moins de cinq
 * minutes pour supprimer le compte. Le mot de passe saisi ici en tient lieu ;
 * sans lui, il fallait se déconnecter et se reconnecter.
 */
const deletePassword = ref("");
const successMessage = ref("");
const errorMessage = ref("");
/**
 * Said where the deletion button is: the message at the top of the page was
 * off the screen of a phone, above the whole password form.
 */
const deleteError = ref("");

const isGoogleUser = ref(false);
const isAppleUser = ref(false);
const hasPasswordProvider = ref(false);

// An account without a password: Firebase wants a recent sign-in before the
// deletion, confirmed with Google or Apple. An account linked to both
// confirms with Apple in the iOS app, because that confirmation is also what
// lets us withdraw the access given to the app on the Apple account (see
// authService.deleteAccount). Elsewhere « Sign in with Apple » is not offered.
const needsAppleReauth = computed(
  () =>
    isAppleUser.value &&
    !hasPasswordProvider.value &&
    (appPlatform === "ios" || !isGoogleUser.value),
);
const needsGoogleReauth = computed(
  () => isGoogleUser.value && !hasPasswordProvider.value && !needsAppleReauth.value,
);
const needsPasswordReauth = computed(() => hasPasswordProvider.value);

// Read again at every verdict of Firebase, not once when the page opens: the
// page can open on the account kept on the device, before the verdict, and
// the whole password block then stayed missing.
function readProviders(): void {
  isGoogleUser.value = authService.isGoogleUser();
  isAppleUser.value = authService.isAppleUser();
  hasPasswordProvider.value = authService.hasPasswordProvider();
}

let unsubscribeAuth: (() => void) | null = null;
onMounted(() => {
  readProviders();
  unsubscribeAuth = authService.onAuthChanged(readProviders);
});
onUnmounted(() => unsubscribeAuth?.());

const isPasswordValid = computed(() => {
  return (
    passwordForm.value.newPassword.length >= 6 &&
    passwordForm.value.newPassword === passwordForm.value.confirmPassword
  );
});

const clearMessages = () => {
  successMessage.value = "";
  errorMessage.value = "";
  deleteError.value = "";
};

/**
 * `reason` reste une étiquette fermée : le mot de passe, l'ancien comme le
 * nouveau, ne doit jamais approcher les propriétés d'un événement.
 */
const trackPasswordFailed = (
  reason: "mismatch" | "too_short" | "wrong_password" | "requires_recent_login" | "error",
) => {
  analyticsService.capture("password_update_failed", { reason });
};

const changePassword = async () => {
  clearMessages();

  if (passwordForm.value.newPassword !== passwordForm.value.confirmPassword) {
    trackPasswordFailed("mismatch");
    errorMessage.value = t("security.passwordsDoNotMatch");
    return;
  }

  if (passwordForm.value.newPassword.length < 6) {
    trackPasswordFailed("too_short");
    errorMessage.value = t("security.passwordMinError");
    return;
  }

  try {
    isChangingPassword.value = true;
    await authService.changePassword(
      passwordForm.value.currentPassword,
      passwordForm.value.newPassword,
    );
    // Pendant du `profile_name_updated` de la fiche : le changement de mot de
    // passe est l'autre écriture du compte, et il n'était pas suivi. Aucune
    // propriété : rien de ce formulaire n'a à quitter l'appareil.
    analyticsService.capture("password_updated");
    successMessage.value = t("security.passwordChangedSuccess");
    passwordForm.value = { currentPassword: "", newPassword: "", confirmPassword: "" };
  } catch (error) {
    console.error("Erreur lors du changement de mot de passe:", error);
    // Le code Firebase (`auth/...`), jamais le message : celui-ci varie
    // avec la langue et la version du SDK (voir authErrors).
    const code = authErrorCode(error);
    if (code === "auth/wrong-password" || code === "auth/invalid-credential") {
      trackPasswordFailed("wrong_password");
      errorMessage.value = t("security.wrongPassword");
    } else if (code === "auth/requires-recent-login") {
      trackPasswordFailed("requires_recent_login");
      errorMessage.value = t("security.requiresRecentLogin");
    } else {
      trackPasswordFailed("error");
      errorMessage.value = t("security.passwordChangeError");
    }
  } finally {
    isChangingPassword.value = false;
  }
};

const confirmDeleteAccount = () => {
  clearMessages();
  // Dénominateur de `account_deleted` : combien reculent devant la
  // confirmation, et combien butent sur la ré-authentification exigée.
  analyticsService.capture("account_delete_started", {
    needs_reauth: needsGoogleReauth.value || needsAppleReauth.value,
  });
  showDeleteConfirmation.value = true;
};

const cancelDelete = () => {
  clearMessages();
  showDeleteConfirmation.value = false;
  deletePassword.value = "";
};

const trackDeleteFailed = (
  reason:
    | "requires_recent_login"
    | "reauth_cancelled"
    | "wrong_password"
    | "wrong_account"
    | "no_answer"
    | "error",
) => {
  analyticsService.capture("account_delete_failed", { reason });
};

const deleteAccount = async () => {
  // La touche Entrée du champ n'est pas éteinte comme le bouton : sans cette
  // garde, deux appuis lançaient deux suppressions, et la seconde échouait
  // en comptant un `account_delete_failed` à côté de `account_deleted`.
  if (isDeletingAccount.value) return;
  clearMessages();

  try {
    isDeletingAccount.value = true;

    // A first try whose answer was lost may have gone through.
    if (await authService.finishUnansweredDeletion()) {
      deletePassword.value = "";
      void router.push("/");
      return;
    }

    if (needsGoogleReauth.value) {
      await authService.reauthenticateWithGoogle();
    } else if (needsAppleReauth.value) {
      await authService.reauthenticateWithApple();
    }

    await authService.deleteAccount(needsPasswordReauth.value ? deletePassword.value : undefined);
    deletePassword.value = "";
    void router.push("/");
  } catch (error) {
    console.error("Erreur lors de la suppression du compte:", error);
    const code = authErrorCode(error);
    if (code === "auth/requires-recent-login") {
      trackDeleteFailed("requires_recent_login");
      deleteError.value = t("security.deleteRecentLogin");
    } else if (code === "auth/wrong-password" || code === "auth/invalid-credential") {
      trackDeleteFailed("wrong_password");
      deleteError.value = t("security.wrongPassword");
    } else if (code === "auth/user-mismatch") {
      // The picker let them choose another account than the one signed in.
      trackDeleteFailed("wrong_account");
      deleteError.value = t("security.deleteWrongAccount");
    } else if (isAuthCancellation(error)) {
      trackDeleteFailed("reauth_cancelled");
      deleteError.value = t("security.authCancelled");
    } else if (isUnanswered(error)) {
      trackDeleteFailed("no_answer");
      deleteError.value = t("security.deleteNoAnswer");
    } else {
      trackDeleteFailed("error");
      deleteError.value = t("security.deleteError");
    }
  } finally {
    isDeletingAccount.value = false;
  }
};
</script>

<template>
  <div class="animate-[fadeIn_0.3s_ease]">
    <div v-if="showTitle" class="flex items-center justify-between mb-8">
      <h2 class="text-2xl font-bold text-text-primary">
        {{ t("security.title") }}
      </h2>
    </div>

    <!-- Messages de feedback -->
    <p
      v-if="successMessage"
      role="status"
      class="mb-6 flex items-center gap-2 font-medium text-green-700 dark:text-green-300"
    >
      {{ successMessage }}
    </p>

    <p
      v-if="errorMessage"
      role="alert"
      class="mb-6 flex items-center gap-2 font-medium text-red-700 dark:text-red-300"
    >
      {{ errorMessage }}
    </p>

    <div class="grid gap-10 max-w-2xl">
      <!-- Changement de mot de passe - seulement pour les comptes email/password -->
      <div v-if="hasPasswordProvider" class="card p-6 sm:p-8">
        <h3 class="text-xl font-bold text-text-primary mb-6">
          {{ t("security.changePassword") }}
        </h3>
        <form @submit.prevent="changePassword" class="space-y-4">
          <div>
            <label class="block text-sm font-semibold text-text-secondary mb-2">{{
              t("security.currentPassword")
            }}</label>
            <input
              v-model="passwordForm.currentPassword"
              class="field"
              type="password"
              autocomplete="current-password"
              required
            />
          </div>

          <div>
            <label class="block text-sm font-semibold text-text-secondary mb-2">{{
              t("security.newPassword")
            }}</label>
            <input
              v-model="passwordForm.newPassword"
              class="field"
              type="password"
              autocomplete="new-password"
              minlength="6"
              required
            />
            <p class="text-xs text-text-secondary mt-1">
              {{ t("security.minChars") }}
            </p>
          </div>

          <div>
            <label class="block text-sm font-semibold text-text-secondary mb-2">{{
              t("security.confirmNewPassword")
            }}</label>
            <input
              v-model="passwordForm.confirmPassword"
              class="field"
              type="password"
              autocomplete="new-password"
              required
            />
            <p
              v-if="
                passwordForm.confirmPassword &&
                passwordForm.newPassword !== passwordForm.confirmPassword
              "
              class="text-xs text-red-500 mt-1"
            >
              {{ t("security.passwordsDoNotMatch") }}
            </p>
          </div>

          <button
            type="submit"
            :disabled="isChangingPassword || !isPasswordValid"
            class="btn btn-primary w-full mt-4"
          >
            <BusyIcon :busy="isChangingPassword" />
            {{
              isChangingPassword ? t("security.changingPassword") : t("security.changePasswordBtn")
            }}
          </button>
        </form>
      </div>

      <!-- Info compte Google - pas de changement de mot de passe -->
      <div v-else-if="isGoogleUser">
        <h3 class="text-xl font-bold text-text-primary mb-3 flex items-center gap-2">
          <AppIcon name="google" :size="18" />
          {{ t("security.googleAccount") }}
        </h3>
        <p class="text-text-secondary">
          {{ t("security.googleAccountDesc") }}
        </p>
        <a
          href="https://myaccount.google.com/security"
          target="_blank"
          rel="noopener noreferrer"
          class="btn btn-soft mt-4"
        >
          <AppIcon name="external-link" :size="14" />
          {{ t("security.googleSettings") }}
        </a>
      </div>

      <!-- Info compte Apple - la sécurité se gère chez Apple -->
      <div v-else-if="isAppleUser">
        <h3 class="text-xl font-bold text-text-primary mb-3 flex items-center gap-2">
          <AppIcon name="apple" :size="18" />
          {{ t("security.appleAccount") }}
        </h3>
        <p class="text-text-secondary">
          {{ t("security.appleAccountDesc") }}
        </p>
      </div>

      <!-- Suppression du compte -->
      <div>
        <h3 class="text-xl font-bold text-text-primary mb-2">
          {{ t("security.deleteAccount") }}
        </h3>
        <p class="text-text-secondary mb-6">
          {{ t("security.deleteAccountWarning") }}
        </p>

        <!-- Formulaire de confirmation -->
        <div v-if="showDeleteConfirmation" class="space-y-4 mb-4">
          <p class="text-sm font-medium text-red-700 dark:text-red-300 flex items-start gap-2">
            <span v-if="needsGoogleReauth">
              {{ t("security.deleteConfirmGoogle") }}
            </span>
            <span v-else-if="needsAppleReauth">
              {{ t("security.deleteConfirmApple") }}
            </span>
            <span v-else> {{ t("security.deleteConfirmPassword") }} </span>
          </p>

          <div v-if="needsPasswordReauth">
            <label
              for="delete-account-password"
              class="block text-sm font-semibold text-text-secondary mb-2"
              >{{ t("security.currentPassword") }}</label
            >
            <input
              id="delete-account-password"
              v-model="deletePassword"
              class="field"
              type="password"
              autocomplete="current-password"
              @keydown.enter.prevent="deletePassword && deleteAccount()"
            />
          </div>

          <p v-if="deleteError" role="alert" class="font-medium text-red-700 dark:text-red-300">
            {{ deleteError }}
          </p>

          <div class="flex gap-3">
            <button
              @click="deleteAccount"
              :disabled="isDeletingAccount || (needsPasswordReauth && !deletePassword)"
              class="btn btn-danger flex-1"
            >
              <BusyIcon
                :busy="isDeletingAccount"
                :idle="needsGoogleReauth ? 'google' : needsAppleReauth ? 'apple' : undefined"
                :idle-size="14"
              />
              {{
                isDeletingAccount
                  ? t("common.deleting")
                  : needsGoogleReauth
                    ? t("security.confirmWithGoogle")
                    : needsAppleReauth
                      ? t("security.confirmWithApple")
                      : t("security.confirmDeletion")
              }}
            </button>
            <button @click="cancelDelete" type="button" class="btn btn-soft">
              {{ t("common.cancel") }}
            </button>
          </div>
        </div>

        <button v-else @click="confirmDeleteAccount" class="btn btn-danger w-full sm:w-auto">
          {{ t("security.deleteMyAccount") }}
        </button>
      </div>
    </div>
  </div>
</template>
