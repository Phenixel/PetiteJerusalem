<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import AppIcon from "../icons/AppIcon.vue";
import TableBookCover from "../readingTable/TableBookCover.vue";
import StudyBeside from "./StudyBeside.vue";
import {
  isOnTable,
  openFromTable,
  useReadingTable,
  type TableText,
} from "../../composables/useReadingTable";
import { useTableActions } from "../../composables/useTableActions";
import { readBeside, useStudyDesk } from "../../composables/useStudyDesk";
import { analyticsService } from "../../services/analyticsService";

/**
 * The third tab of the study desk: the books set aside, in the place of the
 * bar that holds them at the bottom of the app elsewhere.
 *
 * Touching a book opens it on the text's side, as touching a chapter does:
 * the volet stays, the text changes. "Ouvrir ici" is the only way to read
 * one in the volet itself, next to the text (StudyBeside); the two can then
 * change sides.
 */
const { t } = useI18n();
const router = useRouter();
const { texts, openKey } = useReadingTable();
const { besideKey } = useStudyDesk();
const { remove, clearAll } = useTableActions();

/** The book read in here, as long as it is on the table. */
const beside = computed(() => texts.value.find((text) => text.key === besideKey.value) ?? null);

function capture(text: TableText, side: "text" | "volet"): void {
  analyticsService.capture("reading_table_text_opened", {
    text_id: text.key,
    corpus: text.corpus,
    texts_count: texts.value.length,
    was_open: text.key === openKey.value,
    from: "desk",
    side,
  });
}

function openInText(text: TableText): void {
  if (text.key === openKey.value) return;
  capture(text, "text");
  openFromTable(text.key, router);
}

function openHere(text: TableText): void {
  capture(text, "volet");
  readBeside(text.key);
}

/**
 * The two books change sides. The one in the text goes to the table if it
 * was not there yet (openFromTable), which is what lets the volet open it at
 * its page. The book in the volet has kept its own just before (StudyBeside).
 */
function swap(text: TableText): void {
  const read = openKey.value;
  analyticsService.capture("reading_table_swapped", { texts_count: texts.value.length });
  openFromTable(text.key, router);
  readBeside(read !== null && isOnTable(read) ? read : null);
}

const LIBRARY_PATH = "/bibliotheque";
function goToLibrary(): void {
  analyticsService.capture("reading_table_library_opened", { texts_count: texts.value.length });
  void router.push(LIBRARY_PATH);
}
</script>

<template>
  <StudyBeside
    v-if="beside"
    :key="beside.key"
    :text="beside"
    @swap="swap(beside)"
    @close="readBeside(null)"
  />
  <div v-else class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">
    <ul v-if="texts.length">
      <li v-for="text in texts" :key="text.key" class="desk-book">
        <button
          type="button"
          class="desk-book-open"
          :data-table-key="text.key"
          :aria-current="text.key === openKey ? 'true' : undefined"
          @click="openInText(text)"
        >
          <TableBookCover class="desk-book-cover" :title="text.title" :corpus="text.corpus" />
          <span class="min-w-0">
            <span dir="auto" class="desk-book-title">{{ text.title }}</span>
            <span v-if="text.place" class="desk-book-place">{{ text.place }}</span>
          </span>
        </button>
        <span v-if="text.key === openKey" class="desk-book-now">{{ t("studyDesk.reading") }}</span>
        <button
          v-else
          type="button"
          class="btn btn-soft flex-shrink-0 !px-3 !py-1.5 text-sm"
          :aria-label="t('studyDesk.openHereNamed', { title: text.title })"
          @click="openHere(text)"
        >
          {{ t("studyDesk.openHere") }}
        </button>
        <button
          type="button"
          class="icon-btn flex-shrink-0"
          :aria-label="t('readingTable.remove', { title: text.title })"
          :title="t('readingTable.remove', { title: text.title })"
          @click="remove(text)"
        >
          <AppIcon name="x" :size="16" />
        </button>
      </li>
    </ul>
    <p class="pt-3 text-sm leading-relaxed text-text-secondary">
      {{ texts.length ? t("studyDesk.tableHint") : t("studyDesk.tableEmpty") }}
    </p>
    <div class="mt-4 flex items-center justify-between gap-3">
      <button type="button" class="btn btn-soft !px-3 !py-1.5 text-sm" @click="goToLibrary">
        <AppIcon name="search" :size="15" />
        {{ t("studyDesk.findBook") }}
      </button>
      <button
        v-if="texts.length"
        type="button"
        class="flex-shrink-0 text-sm font-semibold text-text-secondary transition-colors hover:text-primary"
        @click="clearAll"
      >
        {{ t("readingTable.clear") }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.desk-book {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  border-bottom: 1px solid var(--color-line);
}
.desk-book-open {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 0.85rem;
  padding-block: 0.75rem;
  text-align: start;
}
.desk-book-cover {
  position: relative;
  --cover-scale: 0.85;
  width: 3rem;
  height: 3.75rem;
  flex-shrink: 0;
}
.desk-book-title {
  display: block;
  font-weight: 600;
  line-height: 1.3;
}
.desk-book-place {
  display: block;
  margin-top: 0.1rem;
  color: var(--color-text-secondary);
  font-size: 0.8125rem;
  line-height: 1.35;
}
.desk-book-now {
  flex-shrink: 0;
  color: var(--color-primary);
  font-size: 0.8125rem;
  font-weight: 700;
}
</style>
