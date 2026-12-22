<script setup lang="ts">
/**
 * « Vérifier mon adresse », under the address of an account made with a
 * password. Discreet: the account works without it, and the email only leaves
 * on a touch (see services/emailVerificationService.ts).
 */
import { onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { authService } from "../../services/authService";
import { authErrorCode } from "../../services/authErrors";
import {
  checkEmailVerification,
  requestEmailVerification,
  verificationPending,
} from "../../services/emailVerificationService";

const props = defineProps<{ userId: string }>();
const { t, locale } = useI18n();

/** `null`: nothing to verify, nothing is shown. */
const step = ref<"ask" | "sent" | "done" | null>(null);
const busy = ref<"sending" | "checking" | null>(null);
const problem = ref<string | null>(null);

// At every verdict of Firebase: the page can open on the account kept on the
// device, before the verdict says how it signs in.
function readAccount(): void {
  if (step.value === "done") return;
  if (!authService.needsEmailVerification()) step.value = null;
  else if (step.value === null) step.value = verificationPending(props.userId) ? "sent" : "ask";
}

async function send(): Promise<void> {
  if (busy.value) return;
  busy.value = "sending";
  problem.value = null;
  try {
    await requestEmailVerification(props.userId, locale.value);
    step.value = "sent";
  } catch (error) {
    console.error("Verification email not sent:", error);
    problem.value = t(
      authErrorCode(error) === "auth/too-many-requests"
        ? "profile.verifyEmail.tooMany"
        : "profile.verifyEmail.sendError",
    );
  } finally {
    busy.value = null;
  }
}

/** `asked`: by the button. Coming back to the page checks too, in silence. */
async function check(asked: boolean): Promise<void> {
  if (busy.value) return;
  if (asked) {
    busy.value = "checking";
    problem.value = null;
  }
  try {
    if (await checkEmailVerification()) {
      step.value = "done";
      problem.value = null;
    } else if (asked) problem.value = t("profile.verifyEmail.notYet");
  } catch (error) {
    if (!asked) return;
    console.error("Address verification not read:", error);
    problem.value = t("profile.verifyEmail.checkError");
  } finally {
    if (asked) busy.value = null;
  }
}

function onVisible(): void {
  if (document.visibilityState === "visible" && step.value === "sent") void check(false);
}

let unsubscribeAuth: (() => void) | null = null;
onMounted(() => {
  readAccount();
  unsubscribeAuth = authService.onAuthChanged(readAccount);
  document.addEventListener("visibilitychange", onVisible);
});
onUnmounted(() => {
  unsubscribeAuth?.();
  document.removeEventListener("visibilitychange", onVisible);
});
</script>

<template>
  <div v-if="step" class="mt-3 text-sm">
    <p v-if="step === 'done'" role="status" class="font-medium text-green-700 dark:text-green-300">
      {{ t("profile.verifyEmail.done") }}
    </p>
    <template v-else>
      <p :role="step === 'sent' ? 'status' : undefined" class="text-text-secondary">
        {{ t(step === "sent" ? "profile.verifyEmail.sent" : "profile.verifyEmail.hint") }}
      </p>
      <p v-if="problem" role="alert" class="mt-2 font-medium text-red-700 dark:text-red-300">
        {{ problem }}
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <button
          v-if="step === 'sent'"
          type="button"
          class="btn btn-soft btn-sm"
          :disabled="busy !== null"
          @click="check(true)"
        >
          {{
            t(busy === "checking" ? "profile.verifyEmail.checking" : "profile.verifyEmail.check")
          }}
        </button>
        <button type="button" class="btn btn-soft btn-sm" :disabled="busy !== null" @click="send">
          {{
            t(
              busy === "sending"
                ? "profile.verifyEmail.sending"
                : step === "sent"
                  ? "profile.verifyEmail.resend"
                  : "profile.verifyEmail.action",
            )
          }}
        </button>
      </div>
    </template>
  </div>
</template>
