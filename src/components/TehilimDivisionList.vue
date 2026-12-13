<script setup lang="ts">
/**
 * The book of Tehilim cut by day: the thirty days of the Hebrew month, or the
 * seven days of the week, each with its psalms. The library listed the
 * psalms only by their five books, though the app knows which psalms each
 * day reads (dailyCycles.ts): someone looking for the psalms of the 12th, or
 * of Thursday, had to know them by heart.
 *
 * The day it is (the Hebrew day, which turns at the chkia, like the Tehilim
 * of the day) says « Aujourd'hui ». A day's title folds its list, as a book's
 * does (useFoldedBooks), and everything starts unfolded.
 *
 * Loaded on demand by the library: it pulls the Hebrew calendar (hebcal),
 * which the other shelves do not need.
 */
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { TextStudyJsonEntry } from "../models/models";
import { hubPath } from "../content/etudeTexts";
import { tehilimDivisionDays, type TehilimDivision } from "../services/dailyCycles";
import { appendHebrewNumeral, toHebrewNumeral } from "../services/hebrewNumerals";
import { analyticsService } from "../services/analyticsService";
import { psalmsLabel, useTehilimDay } from "../composables/useTehilimDay";
import { useFoldedBooks } from "../composables/useFoldedBooks";
import AppIcon from "./icons/AppIcon.vue";
import FoldChevron from "./icons/FoldChevron.vue";
import CollapseTransition from "./CollapseTransition.vue";

const props = defineProps<{
  division: TehilimDivision;
  /** Bookmarks waiting in each text, by catalog id. */
  bookmarkCounts: Record<string, number>;
}>();

const { t, locale } = useI18n();
const { hebrewDay } = useTehilimDay();
const { isBookOpen, toggleBook } = useFoldedBooks();

interface DayGroup {
  key: string;
  title: string;
  hint: string;
  today: boolean;
  entries: TextStudyJsonEntry[];
}

/** The verses of psalm 119 each of the two days that share it reads. */
const SPLIT_119: Record<number, { from: number; to: number }> = {
  25: { from: 1, to: 96 },
  26: { from: 97, to: 176 },
};

function isToday(day: number): boolean {
  const hd = hebrewDay.value;
  if (props.division === "week") return day - 1 === hd.getDay();
  // A month of 29 days: the 29th also reads the 30th's psalms.
  return day === hd.getDate() || (day === 30 && hd.getDate() === 29 && hd.daysInMonth() === 29);
}

function titleOf(day: number): string {
  if (props.division === "week") return t(`parcours.weekdays.${day - 1}`);
  if (locale.value !== "he") return t("study.tehilimDivision.monthDay", { day });
  // « א׳ בחודש »: a lone letter takes its geresh, as in a date.
  const letters = toHebrewNumeral(day);
  return t("study.tehilimDivision.monthDay", {
    day: letters.length === 1 ? `${letters}׳` : letters,
  });
}

function hintOf(day: number, psalms: number[]): string {
  const label = psalmsLabel(psalms, t);
  if (props.division === "week") return label;
  const split = SPLIT_119[day];
  if (split) return t("study.tehilimDivision.verses", { label, ...split });
  if (day === 30) return t("study.tehilimDivision.withThe29th", { label });
  return label;
}

const groups = computed<DayGroup[]>(() =>
  tehilimDivisionDays(props.division).map((cycle) => ({
    key: `${props.division}:${cycle.day}`,
    title: titleOf(cycle.day),
    hint: hintOf(cycle.day, cycle.psalms),
    today: isToday(cycle.day),
    entries: cycle.entries,
  })),
);

function toggle(key: string): void {
  toggleBook("tehilim", key);
  analyticsService.capture("library_book_toggled", {
    corpus: "tehilim",
    division: props.division,
    open: isBookOpen("tehilim", key),
  });
}
</script>

<template>
  <div class="space-y-10">
    <section v-for="group in groups" :key="group.key">
      <button
        type="button"
        class="w-full flex items-center justify-between gap-3 mb-4 text-start"
        :aria-expanded="isBookOpen('tehilim', group.key)"
        @click="toggle(group.key)"
      >
        <span class="min-w-0">
          <span class="flex flex-wrap items-center gap-2 text-xl font-bold text-text-primary">
            {{ group.title }}
            <span v-if="group.today" class="today-chip">{{
              t("study.tehilimDivision.today")
            }}</span>
          </span>
          <span class="block text-sm text-text-secondary">{{ group.hint }}</span>
        </span>
        <FoldChevron
          :open="isBookOpen('tehilim', group.key)"
          :size="18"
          class="text-text-secondary"
        />
      </button>
      <CollapseTransition>
        <div
          v-if="isBookOpen('tehilim', group.key)"
          class="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3"
        >
          <RouterLink
            v-for="text in group.entries"
            :key="text.id"
            :to="hubPath(text)"
            class="card card-hover p-4 flex items-center justify-between gap-2 group"
          >
            <span class="min-w-0 font-medium text-text-primary">
              {{ appendHebrewNumeral(text.name) }}
            </span>
            <!-- A bookmark waits in this psalm. -->
            <span
              v-if="bookmarkCounts[String(text.id)]"
              class="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-primary"
              :title="t('textReading.bookmarks')"
            >
              <AppIcon name="bookmark" :size="13" />
              {{ bookmarkCounts[String(text.id)] }}
            </span>
          </RouterLink>
        </div>
      </CollapseTransition>
    </section>
  </div>
</template>

<style scoped>
.today-chip {
  padding: 2px 10px;
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--color-primary) 12%, transparent);
  color: var(--color-primary);
  font-size: 12px;
  font-weight: 600;
}
</style>
