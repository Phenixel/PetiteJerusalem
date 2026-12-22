<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../../components/icons/AppIcon.vue";
import type { IconName } from "../../components/icons/registry";
import GuestForm from "../../components/GuestForm.vue";
import ReadSlider from "../../components/ReadSlider.vue";

/**
 * The frame of a shared reading: the session, whom the section is reserved
 * for, and the gestures that go with it (reserve, mark as read, draw another,
 * cancel). Purely presentational: the state and the actions stay with the
 * reading page, which shows it twice, above the text and under it.
 *
 * Above the text, a card: where the reservation stands (a status disc and
 * one line), the session it belongs to, then the quiet actions on a row of
 * their own. Under the text, where the reading ends (`markHere`), no card:
 * the session, the cursor every reading is marked with (ReadSlider), on the
 * page as it is under every other text, then the same quiet actions. The
 * reading is marked in that one place only (docs/design.md, "A shared
 * reading's frame").
 */

const { t } = useI18n();

const props = defineProps<{
  sessionSlug: string;
  sessionName: string;
  /** The current reservation is the reader's own. */
  isMine: boolean;
  isCompleted: boolean;
  /** Section reserved by someone else. */
  isReserved: boolean;
  reservedBy?: string | null;
  isReserving: boolean;
  /** Reader without an account: the guest form comes with the reservation. */
  isGuest: boolean;
  guestIntroText: string;
  guestEmailRequired: boolean;
  reservationForm: { name: string; email: string };
  /** The frame under the text: it carries the cursor that marks the reading. */
  markHere?: boolean;
  /** Tells the fields' `id` apart when the frame shows twice. */
  guestFormIdPrefix?: string;
  /** Reading reached by a draw: another one can be drawn. */
  canDrawAnother?: boolean;
  isDrawing?: boolean;
}>();

defineEmits<{
  (e: "update:reservationForm", value: { name: string; email: string }): void;
  (e: "toggleRead"): void;
  (e: "cancel"): void;
  (e: "reserve"): void;
  (e: "drawAnother"): void;
  (e: "guestFirstInput", field: "name" | "email"): void;
}>();

/** Where the reservation stands, or nothing for a free passage. */
const status = computed<{ icon: IconName; tone: string; text: string } | null>(() => {
  if (!props.isMine && !props.isReserved) return null;
  const name = props.reservedBy || t("textReading.someone");
  if (props.isCompleted) {
    return {
      icon: "circle-check",
      tone: "bg-green-600/10 text-green-700 dark:text-green-300",
      text: props.isMine ? t("textReading.readByYou") : t("textReading.readBy", { name }),
    };
  }
  return {
    icon: props.isMine ? "user-clock" : "user",
    tone: "bg-amber-500/10 text-amber-700 dark:text-amber-200",
    text: props.isMine ? t("textReading.reservedByYou") : t("textReading.reservedBy", { name }),
  };
});
</script>

<!-- data-ph-mask, ph-sensitive: the name of a chain is often the name of someone
     sick or departed, and a reservation says who reads. The session replay
     masks them, and a tap on the link does not send its text. -->
<template>
  <section class="reservation" :class="markHere ? 'is-end' : 'is-top card'">
    <!-- Above the text: where the reservation stands, then the session. -->
    <div v-if="!markHere" class="flex items-center gap-3">
      <span v-if="status" class="status-disc" :class="status.tone" aria-hidden="true">
        <AppIcon :name="status.icon" :size="18" />
      </span>
      <div class="min-w-0 flex-1">
        <p v-if="status" class="status-text" data-ph-mask>{{ status.text }}</p>
        <router-link
          :to="`/share-reading/session/${sessionSlug}`"
          class="ph-sensitive session-link"
        >
          <span class="truncate" data-ph-mask>{{ sessionName }}</span>
          <AppIcon name="chevron-right" :size="14" class="flex-shrink-0 rtl:rotate-180" />
        </router-link>
      </div>
    </div>

    <!-- Under the text: the session, small, over the end of the reading. -->
    <router-link
      v-else
      :to="`/share-reading/session/${sessionSlug}`"
      class="ph-sensitive session-link justify-center"
    >
      <span class="truncate" data-ph-mask>{{ sessionName }}</span>
      <AppIcon name="chevron-right" :size="14" class="flex-shrink-0 rtl:rotate-180" />
    </router-link>

    <!-- Reserved by me. -->
    <template v-if="isMine">
      <ReadSlider
        v-if="markHere"
        class="mt-4"
        :done="isCompleted"
        :name="isCompleted ? t('textReading.readDone') : t('textReading.markRead')"
        :label="t('textReading.markRead')"
        :disabled="isReserving"
        @toggle="$emit('toggleRead')"
      />
      <div class="actions" :class="markHere ? 'mt-3 justify-center' : 'mt-3 pt-1 justify-between'">
        <button
          v-if="canDrawAnother"
          type="button"
          class="tap-area action text-primary"
          :disabled="isReserving || isDrawing"
          :aria-busy="isDrawing"
          @click="$emit('drawAnother')"
        >
          <AppIcon
            :name="isDrawing ? 'spinner' : 'shuffle'"
            :size="15"
            :class="{ 'animate-spin': isDrawing }"
          />
          {{ t("textReading.drawAnother") }}
        </button>
        <button
          type="button"
          class="tap-area action action-cancel"
          :class="{ 'ms-auto': !canDrawAnother && !markHere }"
          :disabled="isReserving"
          :aria-label="t('textReading.cancel')"
          @click="$emit('cancel')"
        >
          {{ t("common.cancel") }}
        </button>
      </div>
    </template>

    <!-- Reserved by someone else: under the text, the same line, centered. -->
    <p
      v-else-if="isReserved && markHere"
      class="mt-2 text-center text-sm text-text-secondary"
      data-ph-mask
    >
      {{ status?.text }}
    </p>

    <!-- Available -->
    <div v-else-if="!isReserved" :class="markHere ? 'mt-4 text-center' : 'mt-4'">
      <div v-if="isGuest" class="mb-4 text-start">
        <p class="text-sm text-text-secondary mb-3">
          {{ guestIntroText }}
        </p>
        <GuestForm
          :reservation-form="reservationForm"
          :email-required="guestEmailRequired"
          :id-prefix="guestFormIdPrefix"
          @update:reservation-form="$emit('update:reservationForm', $event)"
          @first-input="$emit('guestFirstInput', $event)"
        />
      </div>
      <button @click="$emit('reserve')" :disabled="isReserving" class="btn btn-primary text-sm">
        <AppIcon name="bookmark" :size="13" />
        {{ t("textReading.reserve") }}
      </button>
    </div>

    <!-- What the chain adds under its reservation (the names of the
         perpetual chain, see PrayerNamesLine). -->
    <slot />
  </section>
</template>

<style scoped>
/* Above the text: a card, its content laid out from the start edge. */
.reservation.is-top {
  padding: 16px;
}
/* Under the text: no card. A hairline closes the reading, as at the end of
   a day's portion (PullToMark), and the cursor sits on the page like the
   one under every other text. */
.reservation.is-end {
  padding-top: 20px;
  border-top: 1px solid var(--color-line);
}

/* The state, said by a disc and one line rather than a chip: amber while
   reserved, green once read (the tones of the chain's page, given by the
   template). */
.status-disc {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: var(--radius-pill);
}
.status-text {
  font-size: 15px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--color-text-primary);
}

/* The session: a place to go, small and quiet, never the heading. */
.session-link {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--color-text-secondary);
  transition: color var(--motion-fast) ease;
}
.session-link:hover {
  color: var(--color-primary);
}
.is-top .session-link {
  margin-top: 2px;
}

/* The quiet actions: words, not buttons, each with a finger-sized area.
   Drawing another is the way on (theme color); cancelling is set back
   (secondary, red under the pointer) and asks before it acts. */
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 16px;
}
/* Above, a hairline under the status; the row's touch area runs into the
   card's padding so the card does not end on an empty band. */
.is-top .actions {
  margin-bottom: -10px;
  border-top: 1px solid var(--color-line);
}
.action {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  gap: 6px;
  padding: 0 4px;
  font-size: 14px;
  font-weight: 700;
  transition: color var(--motion-fast) ease;
}
.action:disabled {
  opacity: 0.5;
}
.action-cancel {
  color: var(--color-text-secondary);
}
.action-cancel:not(:disabled):hover {
  color: var(--color-danger);
}
</style>
