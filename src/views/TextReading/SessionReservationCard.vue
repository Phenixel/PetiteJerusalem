<script setup lang="ts">
import { useI18n } from "vue-i18n";
import AppIcon from "../../components/icons/AppIcon.vue";
import GuestForm from "../../components/GuestForm.vue";
import ReadSlider from "../../components/ReadSlider.vue";

/**
 * The frame of a shared reading: the session, whom the section is reserved
 * for, and the gestures that go with it (reserve, mark as read, cancel).
 * Purely presentational: the state and the actions stay with the reading
 * page, which shows it twice, above the text and under it.
 *
 * The reading is marked in one place only, where it ends, with the cursor
 * every reading is marked with (ReadSlider, `markHere`): the frame above the
 * text says where the reservation stands, the one under it carries the mark.
 */

const { t } = useI18n();

defineProps<{
  sessionSlug: string;
  sessionName: string;
  /** La réservation courante est celle du lecteur. */
  isMine: boolean;
  isCompleted: boolean;
  /** Section réservée par quelqu'un d'autre. */
  isReserved: boolean;
  reservedBy?: string | null;
  isReserving: boolean;
  /** Lecteur sans compte : le formulaire invité accompagne la réservation. */
  isGuest: boolean;
  guestIntroText: string;
  guestEmailRequired: boolean;
  reservationForm: { name: string; email: string };
  /** The frame under the text: it carries the cursor that marks the reading. */
  markHere?: boolean;
  /** Distingue les `id` des champs quand l'encadré apparaît deux fois. */
  guestFormIdPrefix?: string;
  /** Lecture arrivée par tirage : on peut en repiocher un autre. */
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
</script>

<template>
  <div class="p-4 card">
    <!-- Current session -->
    <router-link
      :to="`/share-reading/session/${sessionSlug}`"
      class="flex items-center gap-2 mb-3 text-sm font-semibold text-text-primary hover:text-primary transition-colors"
    >
      <span class="truncate">{{ sessionName }}</span>
    </router-link>

    <!-- Reserved by me. One branch with the two cases below: the cursor is
         inside it, a sibling `v-if` would take their `v-else-if` away. -->
    <template v-if="isMine">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <span
          class="chip !text-sm w-fit"
          :class="
            isCompleted
              ? 'bg-green-600/10 text-green-700 dark:text-green-300'
              : 'bg-amber-500/10 text-amber-700 dark:text-amber-200'
          "
        >
          <AppIcon :name="isCompleted ? 'circle-check' : 'user-clock'" :size="14" />
          {{ isCompleted ? t("textReading.readByYou") : t("textReading.reservedByYou") }}
        </span>
        <div class="flex items-center gap-2 flex-shrink-0 flex-wrap">
          <button
            v-if="canDrawAnother"
            @click="$emit('drawAnother')"
            :disabled="isReserving || isDrawing"
            :aria-busy="isDrawing"
            class="btn btn-soft !px-3 !py-1.5 text-sm"
          >
            <AppIcon
              :name="isDrawing ? 'spinner' : 'shuffle'"
              :size="13"
              :class="{ 'animate-spin': isDrawing }"
            />
            {{ t("textReading.drawAnother") }}
          </button>
          <button
            @click="$emit('cancel')"
            :disabled="isReserving"
            class="icon-btn hover:!text-red-600 disabled:opacity-50"
            :title="t('textReading.cancel')"
          >
            <AppIcon name="x" :size="16" />
          </button>
        </div>
      </div>
      <ReadSlider
        v-if="markHere"
        class="mt-4"
        :done="isCompleted"
        :name="isCompleted ? t('textReading.readDone') : t('textReading.markRead')"
        :label="t('textReading.markRead')"
        :disabled="isReserving"
        @toggle="$emit('toggleRead')"
      />
    </template>

    <!-- Reserved by someone else -->
    <div v-else-if="isReserved" class="flex items-center gap-2">
      <span
        class="chip !text-sm w-fit"
        :class="
          isCompleted
            ? 'bg-green-600/10 text-green-700 dark:text-green-300'
            : 'bg-amber-500/10 text-amber-700 dark:text-amber-200'
        "
      >
        <AppIcon :name="isCompleted ? 'circle-check' : 'user'" :size="14" />
        {{
          isCompleted
            ? t("textReading.readBy", { name: reservedBy || t("textReading.someone") })
            : t("textReading.reservedBy", { name: reservedBy || t("textReading.someone") })
        }}
      </span>
    </div>

    <!-- Available -->
    <div v-else>
      <div v-if="isGuest" class="mb-4">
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

    <!-- Ce que la chaîne ajoute sous sa réservation (les noms de la chaîne
         perpétuelle, voir PrayerNamesLine). -->
    <slot />
  </div>
</template>
