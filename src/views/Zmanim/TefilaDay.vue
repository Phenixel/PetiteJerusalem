<script setup lang="ts">
// The prayer of the moment on the times page, asked for by a user in
// December 2026 (to see at a glance which prayer to say at this moment of
// the day): the same pill as the reader's (ZmanPill), naming the service
// whose time it is, or the next one. Touched, it opens the dial of the whole
// day (ZmanDayRing) with every part of the tefila on it, then each part with
// where it stands now. Today only: a day browsed with the arrows has no "now".
//
// The rules live in services/tefilaNow; here, only how they are told.
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import ArtSky from "../../components/art/ArtSky.vue";
import BottomSheet from "../../components/parcours/BottomSheet.vue";
import ZmanDayRing from "../../components/ZmanDayRing.vue";
import ZmanPill from "../../components/ZmanPill.vue";
import { RING_COLORS, RING_OF } from "../../components/zmanDayRing";
import { useZmanPillText } from "../../composables/useZmanPillText";
import { currentTefilaWindow, nextTefilaWindow } from "../../services/sidourService";
import {
  tefilaDayParts,
  tefilaPartState,
  type TefilaPart,
  type TefilaPartNote,
  type TefilaPartState,
} from "../../services/tefilaNow";
import { zmanPlan } from "../../services/tefilaZman";
import { formatZmanTime, type ZmanimPlace } from "../../services/zmanimService";

const props = defineProps<{ place: ZmanimPlace; now: Date }>();

const { t, locale } = useI18n();

const clock = (date: Date) => formatZmanTime(date, props.place.tzid, locale.value);

/** The service whose time it is, or else the one that opens next. */
const plan = computed(() => {
  const window =
    currentTefilaWindow(props.place, props.now) ?? nextTefilaWindow(props.place, props.now);
  return window ? zmanPlan(window.tefila, props.place, props.now) : null;
});

const pillText = useZmanPillText();
const pill = computed(() =>
  plan.value ? pillText(plan.value, props.now, clock) : { text: "", left: "" },
);

/**
 * Keys written out in full, not composed: i18nUsage scans the sources to
 * check that every key of the locale has a reader, and a built key escapes it.
 */
const PART_KEYS: Record<TefilaPart, string> = {
  birkotHachahar: "zmanim.tefilaNow.parts.birkotHachahar",
  psoukeDezimra: "zmanim.tefilaNow.parts.psoukeDezimra",
  shema: "zmanim.tefilaNow.parts.shema",
  amida: "zmanim.tefilaNow.parts.amida",
  minha: "zmanim.tefilaNow.parts.minha",
  arvit: "zmanim.tefilaNow.parts.arvit",
};

const NOTE_KEYS: Record<TefilaPartNote | "mgaPassed", string> = {
  beforeNetz: "zmanim.tefilaNow.notes.beforeNetz",
  afterTefila: "zmanim.tefilaNow.notes.afterTefila",
  shemaLate: "zmanim.tefilaNow.notes.shemaLate",
  afterHatsotLayla: "zmanim.tefilaNow.notes.afterHatsotLayla",
  mgaPassed: "zmanim.tefilaNow.notes.mgaPassed",
};

function statusOf(state: TefilaPartState): string {
  if (state.kind === "before") return t("zmanim.tefilaNow.before", { time: clock(state.at) });
  if (state.kind === "after") return t("zmanim.tefilaNow.after", { time: clock(state.since) });
  return state.level === "ideal"
    ? t("zmanim.tefilaNow.open", { time: clock(state.until) })
    : t("zmanim.tefilaNow.late", { time: clock(state.until) });
}

function noteOf(state: TefilaPartState): string | null {
  if (state.kind === "after" || !state.note || !state.noteAt) return null;
  return t(NOTE_KEYS[state.note], { time: clock(state.noteAt) });
}

const parts = computed(() => tefilaDayParts(props.place, props.now));

/** Each part with where it stands now; what is open now stands out. */
const rows = computed(() =>
  parts.value.map((window) => {
    const state = tefilaPartState(window, props.now);
    return {
      part: window.part,
      color: RING_COLORS[RING_OF[window.part]],
      name: t(PART_KEYS[window.part]),
      status: statusOf(state),
      note: noteOf(state),
      state: state.kind === "open" ? state.level : state.kind,
    };
  }),
);

const open = ref(false);
</script>

<template>
  <div v-if="plan" class="text-center">
    <ZmanPill :moment="plan.moment" :text="pill.text" :left="pill.left" @click="open = true" />

    <BottomSheet :open="open" :label="t('zmanim.tefilaNow.title')" @close="open = false">
      <div class="text-start">
        <div class="flex items-center gap-3">
          <p class="min-w-0 flex-1 text-xl font-extrabold">{{ t("zmanim.tefilaNow.title") }}</p>
          <span class="day-sky" aria-hidden="true"><ArtSky :moment="plan.moment" /></span>
        </div>
        <p v-if="place.city" class="mt-0.5 text-sm text-text-secondary">
          {{ t("textReading.zman.place", { city: place.city }) }}
        </p>

        <ZmanDayRing :place="place" :parts="parts" :now="now" :clock="clock" class="mt-4" />

        <ul class="mt-3" data-tefila-day>
          <li
            v-for="row in rows"
            :key="row.part"
            class="day-row"
            :class="`day-row-${row.state}`"
            :data-part="row.part"
          >
            <span class="day-dot" :style="{ background: row.color }" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="block font-semibold">{{ row.name }}</span>
              <span class="day-status block">{{ row.status }}</span>
              <span v-if="row.note" class="block text-xs text-text-secondary">{{ row.note }}</span>
            </span>
          </li>
        </ul>

        <p class="mt-3 text-xs leading-relaxed text-text-secondary">
          {{ t("zmanim.tefilaNow.caveat") }}
        </p>
      </div>
    </BottomSheet>
  </div>
</template>

<style scoped>
.day-sky {
  flex: none;
  width: 4.5rem;
  height: 3rem;
  overflow: hidden;
  border-radius: var(--radius-lg);
}
.day-sky :deep(svg) {
  display: block;
  width: 100%;
  height: 100%;
}

.day-row {
  display: flex;
  align-items: baseline;
  gap: 0.75rem;
  padding-block: 0.5rem;
  border-top: 1px solid var(--color-line);
  font-size: 0.9rem;
}
.day-row:first-child {
  border-top: 0;
}
.day-dot {
  flex: none;
  width: 0.65rem;
  height: 0.65rem;
  border-radius: var(--radius-pill);
  transform: translateY(0.05rem);
}
.day-status {
  font-size: 0.85rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
/* Three inks (docs/design.md): its time now, still allowed, and the rest. */
.day-row-ideal .day-status {
  color: var(--color-success);
}
.day-row-late .day-status {
  color: var(--color-warning);
}
.day-row-before .day-status,
.day-row-after .day-status {
  color: var(--color-text-secondary);
}
.day-row-after {
  color: var(--color-text-secondary);
}
</style>
