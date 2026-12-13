<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../icons/AppIcon.vue";
import SegmentedControl, { type SegmentOption } from "../SegmentedControl.vue";
import type { DeskTab } from "../../composables/useStudyDesk";

/**
 * The volet of the study desk (useStudyDesk, docs/design.md "The study
 * desk"): one half of a large screen in landscape, up to the fold, next to
 * the text being read. Its head holds the only "back" of the screen, which
 * leads to the shelf of the book, and the button that folds it away. Under
 * it, the tabs: the chapters, the commentaries, the table; one at a time,
 * the page filling the one shown.
 *
 * Laid out on the body, next to the page and not inside it: the page looks
 * for its own verses, and must not find those of the book read in here.
 */
const props = defineProps<{
  /** Where the back button leads: the name of the shelf. */
  back: string;
  tabs: SegmentOption[];
  tab: DeskTab;
  /** The number of books set aside. */
  onTable: number;
}>();

const emit = defineEmits<{
  (e: "back"): void;
  (e: "fold"): void;
  (e: "update:tab", tab: DeskTab): void;
}>();

const { t } = useI18n();
/** The tab that carries a number says it in words too. */
const options = computed(() =>
  props.tabs.map((one) =>
    one.id === "table" && props.onTable
      ? { ...one, ariaLabel: `${one.label}, ${t("readingTable.count", props.onTable)}` }
      : one,
  ),
);
</script>

<template>
  <Teleport to="body">
    <aside class="study-volet" data-own-gestures :aria-label="t('studyDesk.title')">
      <header class="study-volet-head">
        <button type="button" class="back-link min-w-0" @click="emit('back')">
          <AppIcon name="chevron-left" :size="14" />
          <span class="truncate">{{ back }}</span>
        </button>
        <button
          type="button"
          class="icon-btn flex-shrink-0"
          :aria-label="t('studyDesk.fold')"
          :title="t('studyDesk.fold')"
          @click="emit('fold')"
        >
          <AppIcon name="panel-close" :size="20" class="rtl:-scale-x-100" />
        </button>
      </header>
      <div class="px-4 pb-3">
        <SegmentedControl
          block
          :options="options"
          :model-value="tab"
          :label="t('studyDesk.title')"
          @update:model-value="emit('update:tab', $event as DeskTab)"
        >
          <template #option="{ option }">
            <span class="inline-flex max-w-full items-center justify-center gap-1.5">
              <span class="truncate">{{ option.label }}</span>
              <span v-if="option.id === 'table' && onTable" class="study-volet-count">{{
                onTable
              }}</span>
            </span>
          </template>
        </SegmentedControl>
      </div>
      <slot />
    </aside>
  </Teleport>
</template>

<style scoped>
/* From the tabs' rail to the middle of the screen, over its whole height. A
   surface, where the text keeps the page's background: a fine rule at the
   fold, no shadow, the two lie flat next to each other. */
.study-volet {
  position: fixed;
  top: 0;
  bottom: 0;
  inset-inline-start: var(--rail-left);
  z-index: 40;
  display: flex;
  width: calc(50vw - var(--rail-left));
  flex-direction: column;
  padding-top: var(--safe-top);
  border-inline-end: 1px solid var(--color-line);
  background-color: var(--color-surface);
  color: var(--color-text-primary);
}
[dir="rtl"] .study-volet {
  inset-inline-start: var(--rail-right);
  width: calc(50vw - var(--rail-right));
}

.study-volet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.75rem 0.75rem 0.5rem 1.25rem;
}
[dir="rtl"] .study-volet-head {
  padding: 0.75rem 1.25rem 0.5rem 0.75rem;
}

.study-volet-count {
  min-width: 1.15rem;
  padding: 0 0.3rem;
  border-radius: 999px;
  background-color: var(--color-brand);
  color: var(--color-on-brand);
  font-size: 0.7rem;
  font-weight: 700;
  line-height: 1.15rem;
  font-variant-numeric: tabular-nums;
}
</style>
