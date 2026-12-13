<script setup lang="ts">
/**
 * « Ce qui est lu »: every unit of a program (michna, side of a daf,
 * chapter, psalm), text by text, to tick or untick. A portion swiped by
 * mistake can be undone, and what was read elsewhere, in one's own book,
 * ticked in one go (owner's request, December 2026).
 *
 * A program is read in order, its position is a count: tapping a unit sets
 * the position just after it (those before are ticked with it), tapping a
 * ticked one sets it just before (those after are unticked with it). The
 * last change can be undone, exactly as it was (`restoreProgramProgress`).
 *
 * Only the text where one is unfolds at first: the whole Talmud is some
 * 5,400 sides of a daf, drawn only when their text is opened.
 */
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useParcours } from "../../composables/useParcours";
import { analyticsService } from "../../services/analyticsService";
import type { ProgramProgress } from "../../services/parcours/actions";
import type { ProgramObjective } from "../../services/parcours/model";
import {
  placeOf,
  psalmNumber,
  textName,
  textTotal,
  unitLabel,
} from "../../services/parcours/texts";
import AppIcon from "../icons/AppIcon.vue";
import CollapseTransition from "../CollapseTransition.vue";
import FoldChevron from "../icons/FoldChevron.vue";
import BottomSheet from "./BottomSheet.vue";

const props = defineProps<{ open: boolean; program: ProgramObjective }>();
const emit = defineEmits<{ (e: "close"): void }>();

const { t, locale } = useI18n();
const store = useParcours();

const position = computed(
  () => store.context.value.plans.get(props.program.id)?.positionAt(store.today.value) ?? 0,
);

interface Group {
  key: string;
  name: string;
  /** Its first unit, counted in the whole program. */
  start: number;
  size: number;
  /** The label of each unit, without the text's name. */
  labels: () => string[];
}

/** One group per text; the psalms, each a text of one unit, make a single group. */
const groups = computed<Group[]>(() => {
  const { texts, corpus } = props.program;
  if (corpus === "tehilim") {
    return [
      {
        key: "tehilim",
        name: t("parcours.progress.psalms"),
        start: 0,
        size: texts.length,
        labels: () => texts.map((id) => String(psalmNumber(id))),
      },
    ];
  }
  let start = 0;
  return texts.map((textId) => {
    const size = textTotal(textId);
    const first = start;
    start += size;
    return {
      key: String(textId),
      name: textName(textId, locale.value),
      start: first,
      size,
      labels: () =>
        Array.from({ length: size }, (_, i) => {
          const place = placeOf(texts, first + i);
          return place ? unitLabel(place, locale.value, false) : String(i + 1);
        }),
    };
  });
});

const readIn = (group: Group): number =>
  Math.max(0, Math.min(group.size, position.value - group.start));

/** The texts unfolded; on opening, the one where one is. */
const unfolded = ref(new Set<string>());
/** The last change, to undo it. */
const last = ref<ProgramProgress | null>(null);

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    last.value = null;
    const here =
      groups.value.find((g) => position.value < g.start + g.size) ??
      groups.value[groups.value.length - 1];
    unfolded.value = new Set(here ? [here.key] : []);
  },
  { immediate: true },
);

function toggleGroup(group: Group): void {
  const next = new Set(unfolded.value);
  if (!next.delete(group.key)) next.add(group.key);
  unfolded.value = next;
}

function moveTo(target: number, scope: "unit" | "text"): void {
  const before = position.value;
  if (target === before) return;
  last.value = store.setProgramPosition(props.program, target);
  analyticsService.capture("parcours_progress_edited", {
    corpus: props.program.corpus,
    direction: target > before ? "read" : "unread",
    units: Math.abs(target - before),
    scope,
  });
}

/** A unit tapped: read up to it, or, already read, back to just before it. */
function tapUnit(group: Group, index: number): void {
  const unit = group.start + index;
  moveTo(unit < position.value ? unit : unit + 1, "unit");
}

/** A whole text: read to its end, or, already read, back to its start. */
function tapText(group: Group): void {
  moveTo(readIn(group) === group.size ? group.start : group.start + group.size, "text");
}

function undo(): void {
  if (!last.value) return;
  store.restoreProgramProgress(props.program, last.value);
  last.value = null;
  analyticsService.capture("parcours_progress_edited", {
    corpus: props.program.corpus,
    direction: "undo",
    units: 0,
    scope: "undo",
  });
}

/** « Vous en êtes à Berakhot 3:2 », after a change. */
const here = computed(() => {
  if (position.value >= props.program.total) return t("parcours.progress.allRead");
  const place = placeOf(props.program.texts, position.value);
  return place ? t("parcours.progress.here", { unit: unitLabel(place, locale.value) }) : "";
});
</script>

<template>
  <BottomSheet :open="open" :label="t('parcours.progress.title')" tall @close="emit('close')">
    <p class="font-display text-[26px] font-bold leading-tight">
      {{ t("parcours.progress.title") }}
    </p>
    <p class="mt-1 text-sm text-text-secondary">{{ t("parcours.progress.hint") }}</p>

    <ul class="mt-4 flex flex-col gap-2">
      <li v-for="group in groups" :key="group.key" class="progress-text">
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="flex min-h-11 flex-1 items-center gap-2 text-start"
            :aria-expanded="unfolded.has(group.key)"
            @click="toggleGroup(group)"
          >
            <FoldChevron :open="unfolded.has(group.key)" class="flex-none text-text-secondary" />
            <span class="flex-1 font-bold">{{ group.name }}</span>
            <span class="text-sm tabular-nums text-text-secondary">
              {{ t("parcours.program.position", { done: readIn(group), total: group.size }) }}
            </span>
          </button>
          <button
            type="button"
            class="text-check"
            :class="{
              'is-on': readIn(group) === group.size,
              'is-part': readIn(group) > 0 && readIn(group) < group.size,
            }"
            :aria-pressed="readIn(group) === group.size"
            :aria-label="t('parcours.progress.wholeText', { name: group.name })"
            @click="tapText(group)"
          >
            <AppIcon name="check" :size="16" />
          </button>
        </div>
        <CollapseTransition>
          <div
            v-if="unfolded.has(group.key)"
            class="mt-1 flex flex-wrap gap-[3px] pb-2"
            role="group"
            :aria-label="group.name"
          >
            <button
              v-for="(label, i) in group.labels()"
              :key="i"
              type="button"
              class="unit-cell"
              :class="{ 'is-on': group.start + i < position }"
              :aria-pressed="group.start + i < position"
              @click="tapUnit(group, i)"
            >
              {{ label }}
            </button>
          </div>
        </CollapseTransition>
      </li>
    </ul>

    <div class="progress-foot">
      <p class="flex-1 text-sm font-semibold" aria-live="polite">{{ here }}</p>
      <button v-if="last" type="button" class="btn btn-soft undo-btn" @click="undo">
        <AppIcon name="rotate-ccw" :size="16" />
        {{ t("parcours.progress.undo") }}
      </button>
    </div>
  </BottomSheet>
</template>

<style scoped>
.progress-text {
  border-bottom: 1px solid color-mix(in srgb, var(--color-text-primary) 8%, transparent);
}
.text-check {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  flex: none;
  border-radius: 9999px;
  border: 2px solid color-mix(in srgb, var(--color-text-primary) 20%, transparent);
  color: transparent;
}
.text-check.is-part {
  border-color: #cfb07a;
}
.text-check.is-on {
  border-color: #cfb07a;
  background: #e6cd9c;
  color: #5a4626;
}
/* The cells of the portion (UnitCells.vue): flat, gold once read. */
.unit-cell {
  min-width: 44px;
  height: 36px;
  flex: 1 0 auto;
  padding-inline: 6px;
  border-radius: 3px;
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  background: color-mix(in srgb, var(--color-text-primary) 7%, transparent);
  color: var(--color-text-secondary);
}
.unit-cell.is-on {
  background: #e6cd9c;
  box-shadow: inset 0 0 0 3px #cfb07a;
  color: #5a4626;
}
.progress-foot {
  position: sticky;
  bottom: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 56px;
  margin-top: 12px;
  background: var(--color-surface);
}
.undo-btn {
  min-height: 40px;
  padding: 0 14px;
  font-size: 14px;
  font-weight: 700;
}
</style>
