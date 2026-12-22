<script setup lang="ts">
/**
 * Les dates personnelles du calendrier : les voir, en ajouter, les régler.
 *
 * Deux écrans dans une même fenêtre, comme le réglage des rappels de lecture :
 * la liste de ce qu'on a posé, et le formulaire d'une date. On y saisit une
 * date HÉBRAÏQUE (un jour, un mois), parce que c'est ainsi qu'un leilouy
 * nichmat ou un anniversaire hébraïque revient : à sa date, quelle que soit la
 * date civile de l'année.
 *
 * Les particularités du calendrier (Adar, le 30 d'un mois qui n'en a que 29)
 * sont tranchées dans hebrewOccasions ; la note du bas les dit, plutôt que de
 * laisser l'utilisateur découvrir un jour que sa date a bougé.
 *
 * Qui ne connaît pas la date hébraïque (une naissance, un décès dont on n'a
 * gardé que la date civile) la saisit par sa date civile, année comprise : la
 * date hébraïque se calcule (voir hebrewDateConverter) et c'est elle qui
 * s'enregistre. Le formulaire ne change pas de nature, il gagne un chemin.
 */
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { HDate, months } from "@hebcal/core";
import { useConfirm } from "../../composables/useConfirm";
import { analyticsService } from "../../services/analyticsService";
import { useHebrewOccasions, type OccasionDraft } from "../../composables/useHebrewOccasions";
import {
  isFirstAdar,
  MAX_OCCASION_DAY,
  MAX_OCCASION_NAME,
  nextOccurrence,
  OCCASION_KINDS,
  OCCASION_MONTHS,
  OCCASION_REMINDERS,
  type HebrewDayOfYear,
  type HebrewOccasion,
  type OccasionKind,
  type OccasionReminder,
} from "../../services/hebrewOccasions";
import {
  formatCivilDay,
  formatHebrewDate,
  hebrewMonthName,
  isIsraelPlace,
  type ZmanimPlace,
} from "../../services/zmanimService";
import { civilToHebrew, occasionDayOf } from "../../services/hebrewDateConverter";
import { localDayFrom } from "../../services/dateService";
import { isNativeApp } from "../../composables/useNativeApp";
import AppIcon from "../../components/icons/AppIcon.vue";
import AppModal from "../../components/AppModal.vue";
import AppSelect from "../../components/AppSelect.vue";
import AppDateField from "../../components/AppDateField.vue";
import ToggleSwitch from "../../components/ToggleSwitch.vue";
import type { IconName } from "../../components/icons/registry";
import WeekParasha from "./WeekParasha.vue";

const props = defineProps<{
  show: boolean;
  /** Le jour d'aujourd'hui, pour dire quand chaque date revient. */
  today: HDate;
  /**
   * The place of the zmanim: it says which parashah cycle to follow (Israel
   * or the diaspora) for the week a date comes back in. The diaspora without it.
   */
  place?: ZmanimPlace;
}>();

const emit = defineEmits<{ (e: "update:show", value: boolean): void }>();

const { t, locale } = useI18n();
const { occasions, full, syncedToAccount, saveOccasion, removeOccasion } = useHebrewOccasions();
const { confirm } = useConfirm();

/**
 * Où vivent les dates, dit en une ligne : sur le compte, elles se retrouvent
 * partout ; sans compte, elles ne quittent pas cet appareil, et il vaut mieux
 * le savoir avant d'y inscrire un yahrzeit.
 */
const storageNote = computed(() =>
  syncedToAccount.value ? t("occasions.onAccount") : t("occasions.onDevice"),
);

/** Écran courant : la liste des dates, ou le formulaire de l'une d'elles. */
const view = ref<"list" | "form">("list");

const draft = ref<OccasionDraft>(blankDraft());
/** Vrai quand le formulaire modifie une date existante. */
const editing = computed(() => Boolean(draft.value.id));

function blankDraft(): OccasionDraft {
  return {
    name: "",
    kind: "yahrzeit",
    day: 1,
    month: OCCASION_MONTHS[0],
    reminder: "nightfall",
  };
}

// À chaque ouverture, on repart de la liste : la fenêtre ne rouvre pas sur le
// formulaire à moitié rempli d'une fois précédente.
watch(
  () => props.show,
  (shown) => {
    if (!shown) return;
    view.value = "list";
    draft.value = blankDraft();
  },
);

const KIND_ICONS: Record<OccasionKind, IconName> = {
  yahrzeit: "candle",
  birthday: "cake",
  other: "calendar",
};

/** Une année ordinaire et une année à treize mois, pour nommer Adar sans l'année en cours. */
const ORDINARY_YEAR = 5786;
const LEAP_YEAR = 5787;

/**
 * Le nom du mois d'une date posée : celui d'une année ORDINAIRE, « Adar » et
 * non « Adar I », parce que c'est la date qu'on pose, pas l'année en cours.
 * Seule une date née en Adar I d'une année à treize mois s'appelle « Adar I »
 * (`firstAdar`) : elle y revient.
 */
function monthLabel(date: Pick<HebrewDayOfYear, "month" | "firstAdar">): string {
  if (isFirstAdar(date)) return hebrewMonthName(months.ADAR_I, LEAP_YEAR, locale.value);
  const month = date.month === months.ADAR_II ? months.ADAR_I : date.month;
  return hebrewMonthName(month, ORDINARY_YEAR, locale.value);
}

/** « 12 Kislev », sans l'année : la date revient, elle n'appartient à aucune. */
function dayAndMonth(occasion: HebrewOccasion): string {
  return t("occasions.dayOfMonth", { day: occasion.day, month: monthLabel(occasion) });
}

/** « jeudi 24 décembre 2026 » */
const longCivil = (date: Date): string => formatCivilDay(date, locale.value);

const inIsrael = computed(() => (props.place ? isIsraelPlace(props.place) : false));

/** La prochaine fois que la date revient, en date civile et hébraïque. */
function nextLabel(occasion: HebrewDayOfYear): string {
  // The Hebrew day is the line above (« 12 Adar »): only the civil date here.
  return t("occasions.nextOn", { civil: longCivil(nextOccurrence(occasion, props.today).greg()) });
}

const dayOptions = computed(() =>
  Array.from({ length: MAX_OCCASION_DAY }, (_, index) => ({
    value: String(index + 1),
    label: String(index + 1),
  })),
);

/** La valeur d'« Adar I » dans le choix du mois : le mois d'Adar, et `firstAdar`. */
const FIRST_ADAR = "adar-1";

/**
 * Adar n'y figure qu'une fois (voir `monthLabel`). « Adar I » ne s'ajoute,
 * devant lui, que pour la date qui en vient : celle que la saisie civile a
 * trouvée en Adar I d'une année à treize mois. Choisir un autre mois le retire.
 */
const monthOptions = computed(() =>
  OCCASION_MONTHS.flatMap((month) => {
    const option = { value: String(month), label: monthLabel({ month }) };
    if (month !== months.ADAR_I || !isFirstAdar(draft.value)) return [option];
    return [{ value: FIRST_ADAR, label: monthLabel({ month, firstAdar: true }) }, option];
  }),
);

const dayModel = computed({
  get: () => String(draft.value.day),
  set: (value: string) => {
    draft.value.day = Number(value);
  },
});

const monthModel = computed({
  get: () => (isFirstAdar(draft.value) ? FIRST_ADAR : String(draft.value.month)),
  set: (value: string) => {
    draft.value.firstAdar = value === FIRST_ADAR;
    draft.value.month = value === FIRST_ADAR ? months.ADAR_I : Number(value);
  },
});

/**
 * Comment la date se saisit : par sa date hébraïque (le jour et le mois,
 * l'usage), ou par sa date civile, année comprise, dont on tire la date
 * hébraïque. Seule cette dernière s'enregistre, dans les deux cas.
 */
const dateEntry = ref<"hebrew" | "civil">("hebrew");
const civilDay = ref("");
/** Le jour hébraïque commence au coucher du soleil : après, c'est déjà le lendemain. */
const civilAfterSunset = ref(false);

const civilHebrew = computed(() => {
  const date = localDayFrom(civilDay.value);
  return date ? civilToHebrew(date, civilAfterSunset.value) : null;
});

// La date civile choisie devient le jour et le mois du brouillon : revenir à
// la saisie hébraïque les montre, déjà réglés.
watch(civilHebrew, (hd) => {
  if (hd && dateEntry.value === "civil") Object.assign(draft.value, occasionDayOf(hd));
});

/**
 * The next time the date being set comes back. Through the civil date, only
 * once a day is picked: the draft keeps the last Hebrew day until then.
 */
const draftNext = computed(() =>
  dateEntry.value === "hebrew" || civilHebrew.value
    ? nextOccurrence(draft.value, props.today)
    : null,
);

function switchDateEntry(): void {
  dateEntry.value = dateEntry.value === "hebrew" ? "civil" : "hebrew";
  if (dateEntry.value === "civil" && civilHebrew.value) {
    Object.assign(draft.value, occasionDayOf(civilHebrew.value));
  }
}

function openForm(occasion?: HebrewOccasion): void {
  draft.value = occasion ? { ...occasion } : blankDraft();
  dateEntry.value = "hebrew";
  civilDay.value = "";
  civilAfterSunset.value = false;
  view.value = "form";
}

const canSave = computed(
  () =>
    draft.value.name.trim().length > 0 &&
    (dateEntry.value === "hebrew" || civilHebrew.value !== null),
);

function save(): void {
  if (!canSave.value) return;
  const isNew = draft.value.id === undefined;
  // Une date de plus dans une liste pleine n'est pas enregistrée
  // (saveOccasion) : elle ne se compte pas. Ni le nom ni la date ne partent,
  // ils désignent une personne.
  if (!(isNew && full.value)) {
    analyticsService.capture("occasion_saved", {
      kind: draft.value.kind,
      is_new: isNew,
      on_account: syncedToAccount.value,
      // La date saisie par sa date civile, ou directement en hébreu : ce que
      // le bouton de la date civile rapporte.
      date_entry: dateEntry.value,
    });
  }
  saveOccasion(draft.value);
  view.value = "list";
}

/**
 * Supprime la date, une fois la question posée.
 *
 * Une date qu'on a pris la peine d'inscrire ne s'efface pas d'un doigt qui
 * glisse sur la corbeille : rien ne permettrait de la retrouver, et un
 * leilouy nichmat se saisit une fois pour toutes. Le nom vient de la liste et
 * non du formulaire, qui peut être en cours de modification.
 */
async function remove(id: string): Promise<void> {
  const name = occasions.value.find((occasion) => occasion.id === id)?.name ?? "";
  const accepted = await confirm({
    title: t("occasions.removeConfirm", { name }),
    message: t("occasions.removeConfirmHint"),
    confirmLabel: t("occasions.remove"),
    danger: true,
  });
  if (!accepted) return;
  analyticsService.capture("occasion_removed", {
    kind: occasions.value.find((occasion) => occasion.id === id)?.kind ?? null,
  });
  removeOccasion(id);
  view.value = "list";
}

function close(): void {
  emit("update:show", false);
}

// Escape and Android's back button leave the form first, then the window
// (AppModal's `backStep`); the cross and the veil close the window.
const backToList = computed(() => (view.value === "form" ? () => (view.value = "list") : null));
</script>

<!-- data-ph-mask, ph-sensitive: the name of a date is often the name of someone
     departed. It is masked in the session replay, and kept out of what a tap
     sends: hence labels in hidden elements, not in an attribute, which nothing
     masks. -->
<template>
  <AppModal
    :open="show"
    :back-step="backToList"
    header-class="mb-1"
    panel-class="modal-panel !max-w-sm animate-[scaleIn_0.3s_ease]"
    @close="close"
  >
    <template #title>
      <!-- The form is only a detour: one comes back from it losing nothing. -->
      <button
        v-if="view === 'form'"
        type="button"
        class="icon-btn tap-area shrink-0"
        :aria-label="t('common.back')"
        @click="view = 'list'"
      >
        <AppIcon name="chevron-left" :size="18" class="rtl:rotate-180" />
      </button>
      <span class="truncate">
        {{ view === "form" ? t("occasions.formTitle") : t("occasions.title") }}
      </span>
    </template>

    <!-- ===== The list of the dates set ===== -->
    <template v-if="view === 'list'">
      <p class="text-sm text-text-secondary">{{ t("occasions.description") }} {{ storageNote }}</p>

      <p v-if="occasions.length === 0" class="mt-5 text-sm text-text-secondary">
        {{ t("occasions.empty") }}
      </p>
      <ul v-else class="mt-3 flex flex-col divide-y divide-line">
        <li
          v-for="occasion in occasions"
          :key="occasion.id"
          class="flex items-start justify-between gap-3 py-3"
        >
          <button
            type="button"
            class="ph-sensitive flex min-w-0 flex-1 items-start gap-2.5 text-start"
            :aria-labelledby="`edit-${occasion.id}`"
            @click="openForm(occasion)"
          >
            <span :id="`edit-${occasion.id}`" hidden data-ph-mask>
              {{ t("occasions.editAria", { name: occasion.name }) }}
            </span>
            <AppIcon
              :name="KIND_ICONS[occasion.kind]"
              :size="16"
              class="mt-0.5 shrink-0 text-primary"
            />
            <span class="min-w-0">
              <span class="block truncate font-medium text-text-primary" data-ph-mask>
                {{ occasion.name }}
              </span>
              <span class="block text-sm text-text-secondary">{{ dayAndMonth(occasion) }}</span>
              <span class="block text-xs text-text-secondary/80">{{ nextLabel(occasion) }}</span>
              <WeekParasha
                tag="span"
                :date="nextOccurrence(occasion, today)"
                :il="inIsrael"
                :links="false"
                class="block text-xs text-text-secondary/80"
              />
              <span
                v-if="occasion.reminder !== 'none'"
                class="mt-0.5 flex items-center gap-1 text-xs text-primary"
              >
                {{ t(`occasions.reminders.${occasion.reminder}`) }}
              </span>
            </span>
          </button>
          <button
            type="button"
            class="ph-sensitive icon-btn tap-area shrink-0"
            :aria-labelledby="`remove-${occasion.id}`"
            @click="remove(occasion.id)"
          >
            <span :id="`remove-${occasion.id}`" hidden data-ph-mask>
              {{ t("occasions.removeAria", { name: occasion.name }) }}
            </span>
            <AppIcon name="trash" :size="16" />
          </button>
        </li>
      </ul>

      <p v-if="full" class="mt-4 flex items-center gap-1.5 text-sm text-text-secondary">
        {{ t("occasions.full") }}
      </p>

      <div class="flex justify-end gap-3 pt-6">
        <button type="button" class="btn btn-soft" @click="close">
          {{ t("common.close") }}
        </button>
        <button type="button" class="btn btn-primary" :disabled="full" @click="openForm()">
          <AppIcon name="plus" :size="14" />
          {{ t("occasions.add") }}
        </button>
      </div>
    </template>

    <!-- ===== Le formulaire d'une date ===== -->
    <template v-else>
      <label class="mt-3 block text-sm font-medium text-text-primary" for="occasion-name">
        {{ t("occasions.name") }}
      </label>
      <input
        id="occasion-name"
        v-model="draft.name"
        type="text"
        class="field mt-1"
        :maxlength="MAX_OCCASION_NAME"
        :placeholder="t('occasions.namePlaceholder')"
      />

      <p class="mt-4 text-sm font-medium text-text-primary">{{ t("occasions.kind") }}</p>
      <div class="mt-1.5 flex flex-wrap gap-2">
        <button
          v-for="kind in OCCASION_KINDS"
          :key="kind"
          type="button"
          :class="[
            'flex items-center gap-1.5 rounded-pill px-3 py-1 text-sm font-medium transition-colors',
            draft.kind === kind
              ? 'bg-brand text-on-brand'
              : 'bg-black/5 text-text-secondary hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15',
          ]"
          @click="draft.kind = kind"
        >
          <AppIcon :name="KIND_ICONS[kind]" :size="14" />
          {{ t(`occasions.kinds.${kind}`) }}
        </button>
      </div>

      <!-- The Hebrew date first: it is the one that comes back every year.
           Who does not know it goes through the civil date, year included.
           For a leilouy nichmat, a line under the heading says which one to
           set: the date of the death, from which the years are counted,
           except the first, counted from the burial. -->
      <template v-if="dateEntry === 'hebrew'">
        <p class="mt-4 text-sm font-medium text-text-primary">{{ t("occasions.date") }}</p>
        <p
          v-if="draft.kind === 'yahrzeit'"
          class="mt-1 text-xs leading-relaxed text-text-secondary"
        >
          {{ t("occasions.yahrzeitHint") }}
        </p>
        <div class="mt-1.5 flex gap-3">
          <div class="w-24 shrink-0">
            <AppSelect v-model="dayModel" :options="dayOptions" />
          </div>
          <div class="min-w-0 flex-1">
            <AppSelect v-model="monthModel" :options="monthOptions" />
          </div>
        </div>
      </template>
      <template v-else>
        <label class="mt-4 block text-sm font-medium text-text-primary" for="occasion-civil">
          {{ t("occasions.civilDate") }}
        </label>
        <p
          v-if="draft.kind === 'yahrzeit'"
          class="mt-1 text-xs leading-relaxed text-text-secondary"
        >
          {{ t("occasions.yahrzeitHint") }}
        </p>
        <AppDateField
          id="occasion-civil"
          v-model="civilDay"
          class="mt-1.5"
          :first-year="1900"
          :label="t('occasions.civilDate')"
        />
        <label class="mt-3 flex items-center justify-between gap-3">
          <span class="min-w-0">
            <span class="block text-sm font-medium text-text-primary">
              {{ t("converter.afterSunset") }}
            </span>
            <span class="block text-xs text-text-secondary">
              {{ t("converter.afterSunsetHint") }}
            </span>
          </span>
          <ToggleSwitch v-model="civilAfterSunset" />
        </label>
        <p class="mt-2 text-sm" aria-live="polite">
          <span v-if="civilHebrew" class="font-medium text-text-primary">
            {{ t("occasions.civilResult", { hebrew: formatHebrewDate(civilHebrew, locale) }) }}
          </span>
          <span v-else class="text-text-secondary">{{ t("occasions.pickCivil") }}</span>
        </p>
      </template>
      <!-- When the date comes back, and the parashah of that week: what one
           plans around (an aliyah, a kiddush). -->
      <div v-if="draftNext" class="mt-3 text-sm text-text-secondary" aria-live="polite">
        <p>{{ t("occasions.nextOn", { civil: longCivil(draftNext.greg()) }) }}</p>
        <WeekParasha :date="draftNext" :il="inIsrael" class="mt-0.5" />
      </div>
      <button type="button" class="btn btn-soft btn-sm tap-area mt-2" @click="switchDateEntry">
        <AppIcon name="rotate" :size="14" />
        {{ dateEntry === "hebrew" ? t("occasions.useCivil") : t("occasions.useHebrew") }}
      </button>

      <!-- The reminder is scheduled by the phone: a browser has nothing to
           schedule, so the setting does not show there (see
           zmanReminderService). -->
      <p v-if="isNativeApp" class="mt-4 text-sm font-medium text-text-primary">
        {{ t("occasions.reminder") }}
      </p>
      <div v-if="isNativeApp" class="mt-1.5 flex flex-wrap gap-2">
        <button
          v-for="reminder in OCCASION_REMINDERS"
          :key="reminder"
          type="button"
          :class="[
            'rounded-pill px-3 py-1 text-sm font-medium transition-colors',
            draft.reminder === reminder
              ? 'bg-brand text-on-brand'
              : 'bg-black/5 text-text-secondary hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15',
          ]"
          @click="draft.reminder = reminder as OccasionReminder"
        >
          {{ t(`occasions.reminders.${reminder}`) }}
        </button>
      </div>

      <p class="mt-4 text-sm leading-relaxed text-text-secondary">
        {{ t("occasions.note") }}
        <template v-if="!isNativeApp"> {{ t("occasions.remindersInApp") }}</template>
      </p>

      <div class="flex flex-col gap-3 pt-6">
        <button
          v-if="editing"
          type="button"
          class="btn btn-soft self-start text-primary"
          @click="remove(draft.id!)"
        >
          <AppIcon name="trash" :size="14" />
          {{ t("occasions.remove") }}
        </button>
        <div class="flex justify-end gap-3">
          <button type="button" class="btn btn-soft" @click="view = 'list'">
            {{ t("common.cancel") }}
          </button>
          <button
            type="button"
            class="btn btn-primary disabled:opacity-50"
            :disabled="!canSave"
            @click="save"
          >
            <AppIcon name="check" :size="14" />
            {{ t("common.confirm") }}
          </button>
        </div>
      </div>
    </template>
  </AppModal>
</template>
