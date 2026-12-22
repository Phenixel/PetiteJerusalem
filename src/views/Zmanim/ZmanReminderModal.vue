<script setup lang="ts">
/**
 * Le réglage du rappel d'un horaire : combien de minutes avant être prévenu.
 *
 * Les délais courants sont là d'un geste ; le reste se compose au pas de cinq
 * minutes, jusqu'à trois heures avant. Une fenêtre du système (roue des
 * minutes) aurait tranché avec le reste de l'app, voir docs/design.md.
 *
 * Le rappel revient chaque jour, mais jamais à la même heure : l'horaire est
 * recalculé pour le jour et le lieu, c'est ce que dit la note du bas.
 */
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import {
  clampMinutes,
  MAX_MINUTES_BEFORE,
  MIN_MINUTES_BEFORE,
  MINUTE_CHOICES,
  MINUTES_STEP,
} from "../../composables/useZmanReminders";
import AppIcon from "../../components/icons/AppIcon.vue";
import AppModal from "../../components/AppModal.vue";

const props = defineProps<{
  show: boolean;
  /** Nom de l'horaire réglé (« Netz haHama »). */
  name: string;
  /** Son heure du jour, mise en forme. */
  time: string;
  /** Le lieu de calcul, nommé dans la note. */
  placeLabel: string;
  /** Minutes d'avance du rappel déjà posé, null s'il n'y en a pas. */
  minutes: number | null;
  /** Le délai à proposer quand il n'y a pas encore de rappel. */
  defaultMinutes: number;
}>();

const emit = defineEmits<{
  (e: "update:show", value: boolean): void;
  (e: "save", minutes: number): void;
  (e: "remove"): void;
}>();

const { t } = useI18n();

const minutes = ref(props.minutes ?? props.defaultMinutes);

// À chaque ouverture, repart du rappel posé (ou du dernier délai choisi).
watch(
  () => props.show,
  (shown) => {
    if (shown) minutes.value = props.minutes ?? props.defaultMinutes;
  },
);

const existing = computed(() => props.minutes !== null);

const valueLabel = computed(() =>
  minutes.value === 0
    ? t("zmanim.reminder.atTime")
    : t("zmanim.reminder.minutes", { minutes: minutes.value }),
);

function step(delta: number): void {
  minutes.value = clampMinutes(minutes.value + delta);
}

function close(): void {
  emit("update:show", false);
}

function confirm(): void {
  emit("save", minutes.value);
  close();
}

function remove(): void {
  emit("remove");
  close();
}
</script>

<template>
  <AppModal
    :open="show"
    :title="t('zmanim.reminder.title')"
    header-class="mb-1"
    panel-class="modal-panel !max-w-sm animate-[scaleIn_0.3s_ease]"
    @close="close"
  >
    <!-- The time being set, with its hour of the day: the reminder goes on
         a moment of the day, not on a name in a list. -->
    <p class="text-sm text-text-secondary">
      <span class="font-semibold text-text-primary">{{ name }}</span>
      <span class="tabular-nums"> · {{ time }}</span>
    </p>

    <p class="mt-4 text-sm text-text-secondary">{{ t("zmanim.reminder.chooseDelay") }}</p>

    <!-- The delay taken, and the two buttons that make it up five by five
         when no shortcut fits. -->
    <div class="mt-2 flex items-center justify-center gap-3">
      <button
        type="button"
        class="icon-btn tap-area"
        :disabled="minutes <= MIN_MINUTES_BEFORE"
        :aria-label="t('zmanim.reminder.less')"
        @click="step(-MINUTES_STEP)"
      >
        <AppIcon name="chevron-left" :size="18" class="rtl:rotate-180" />
      </button>
      <span
        class="min-w-36 rounded-control bg-primary/10 px-3 py-1.5 text-center text-xl font-bold tabular-nums text-primary"
        aria-live="polite"
      >
        {{ valueLabel }}
      </span>
      <button
        type="button"
        class="icon-btn tap-area"
        :disabled="minutes >= MAX_MINUTES_BEFORE"
        :aria-label="t('zmanim.reminder.more')"
        @click="step(MINUTES_STEP)"
      >
        <AppIcon name="chevron-right" :size="18" class="rtl:rotate-180" />
      </button>
    </div>

    <div class="mt-3 flex flex-wrap justify-center gap-2">
      <button
        v-for="choice in MINUTE_CHOICES"
        :key="choice"
        type="button"
        :class="[
          'rounded-pill px-3 py-1 text-sm font-medium transition-colors',
          minutes === choice
            ? 'bg-brand text-on-brand'
            : 'bg-black/5 text-text-secondary hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15',
        ]"
        @click="minutes = choice"
      >
        {{
          choice === 0
            ? t("zmanim.reminder.atTime")
            : t("zmanim.reminder.minutes", { minutes: choice })
        }}
      </button>
    </div>

    <p class="mt-4 text-sm text-text-secondary leading-relaxed">
      {{ t("zmanim.reminder.dailyNote", { place: placeLabel }) }}
    </p>

    <!-- Remove on a line of its own: the three commands side by side do
         not fit on a phone screen, and « Confirmer » ended up alone under
         the two others. -->
    <div class="flex flex-col gap-3 pt-6">
      <button
        v-if="existing"
        type="button"
        class="btn btn-soft self-start text-primary"
        @click="remove"
      >
        <AppIcon name="trash" :size="14" />
        {{ t("zmanim.reminder.remove") }}
      </button>
      <div class="flex justify-end gap-3">
        <button type="button" class="btn btn-soft" @click="close">
          {{ t("common.cancel") }}
        </button>
        <button type="button" class="btn btn-primary" @click="confirm">
          <AppIcon name="check" :size="14" />
          {{ t("common.confirm") }}
        </button>
      </div>
    </div>
  </AppModal>
</template>
