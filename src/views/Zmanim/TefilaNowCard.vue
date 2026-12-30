<script setup lang="ts">
// « La tefila maintenant »: what of the prayer can be said at this hour, part
// by part (birkot haCha'har, pessouké dezimra, the Chema and its blessings,
// the 'Amida; Min'ha; Arvit). Asked for by a user in December 2026: to see at
// a glance which prayer to say at this moment of the day.
//
// The rules, and what is shown when, live in services/tefilaNow; here, only
// how they are drawn. Today only: a day browsed with the arrows has no "now".
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import {
  tefilaPartState,
  tefilaPartsNow,
  type TefilaPart,
  type TefilaPartNote,
  type TefilaPartState,
} from "../../services/tefilaNow";
import { formatZmanTime, type ZmanimPlace } from "../../services/zmanimService";

const props = defineProps<{ place: ZmanimPlace; now: Date }>();

const { t, locale } = useI18n();

const clock = (date: Date) => formatZmanTime(date, props.place.tzid, locale.value);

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

/** Three inks for three states (docs/design.md): open, late, and the rest. */
function inkOf(state: TefilaPartState): string {
  if (state.kind !== "open") return "text-text-secondary";
  return state.level === "ideal" ? "text-success" : "text-warning";
}

const rows = computed(() =>
  tefilaPartsNow(props.place, props.now).map((window) => {
    const state = tefilaPartState(window, props.now);
    return {
      part: window.part,
      name: t(PART_KEYS[window.part]),
      status: statusOf(state),
      note: noteOf(state),
      ink: inkOf(state),
      past: state.kind === "after",
    };
  }),
);
</script>

<template>
  <section v-if="rows.length > 0" class="card p-5" data-tefila-now>
    <h2 class="mb-2 font-bold text-text-primary">{{ t("zmanim.tefilaNow.title") }}</h2>
    <ul class="flex flex-col divide-y divide-line">
      <li
        v-for="row in rows"
        :key="row.part"
        class="py-2"
        :data-part="row.part"
        :class="row.past ? 'opacity-70' : ''"
      >
        <span class="block font-medium leading-snug text-text-primary">{{ row.name }}</span>
        <span class="block text-sm font-semibold" :class="row.ink">{{ row.status }}</span>
        <span v-if="row.note" class="block text-xs text-text-secondary">{{ row.note }}</span>
      </li>
    </ul>
    <p class="mt-2.5 text-xs text-text-secondary">{{ t("zmanim.tefilaNow.caveat") }}</p>
  </section>
</template>
