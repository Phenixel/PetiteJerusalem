<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../icons/AppIcon.vue";
import SegmentedControl, { type SegmentOption } from "../SegmentedControl.vue";
import PanelResizer from "../PanelResizer.vue";
import { DESK_MIN } from "../../composables/useStudyWidth";
import type { DeskTab } from "../../composables/useStudyDesk";
import type { SideRail } from "../../composables/useSideRail";

/**
 * The volet of the study desk (useStudyDesk, docs/design.md "The study
 * desk"): against the tabs, on a large screen in landscape, up to the fold
 * or to where its edge was pulled, next to the text being read. Its head
 * holds the only "back" of the screen, which leads to the shelf of the book,
 * and the button that folds it away. Under it, the tabs: the chapters, the
 * commentaries, the table; one at a time, the page filling the one shown.
 *
 * Laid out on the body, next to the page and not inside it: the page looks
 * for its own verses, and must not find those of the book read in here.
 */
const props = defineProps<{
  /** Where the back button leads: the name of the shelf. */
  back: string;
  tabs: SegmentOption[];
  tab: DeskTab;
  /** The side of the screen it stands on, the tabs' one. */
  side: SideRail;
  /** The number of books set aside. */
  onTable: number;
}>();

const emit = defineEmits<{
  (e: "back"): void;
  (e: "fold"): void;
  (e: "update:tab", tab: DeskTab): void;
  /** Its edge is pulled: the width wanted, then the gesture over, or undone. */
  (e: "resize", width: number): void;
  (e: "resized"): void;
  (e: "reset-width"): void;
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
    <aside
      class="study-volet"
      :class="side === 'left' ? 'is-left' : 'is-right'"
      data-own-gestures
      :aria-label="t('studyDesk.title')"
    >
      <PanelResizer
        :edge="side === 'left' ? 'right' : 'left'"
        :min="DESK_MIN"
        :label="t('studyDesk.resize')"
        :hint="t('textReading.commentaries.resizeHint')"
        @preview="emit('resize', $event)"
        @commit="emit('resized')"
        @reset="emit('reset-width')"
      />
      <header class="study-volet-head">
        <button type="button" class="back-link tap-area min-w-0" @click="emit('back')">
          <AppIcon name="chevron-left" :size="14" class="flex-shrink-0 rtl:rotate-180" />
          <span class="truncate">{{ back }}</span>
        </button>
        <button
          type="button"
          class="icon-btn flex-shrink-0"
          :aria-label="t('studyDesk.fold')"
          :title="t('studyDesk.fold')"
          @click="emit('fold')"
        >
          <AppIcon name="panel-close" :size="20" :class="{ '-scale-x-100': side === 'right' }" />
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
/* Against the tabs' rail, over the whole height of the screen. A surface,
   where the text keeps the page's background: a fine rule on the edge, no
   shadow, the two lie flat next to each other. Its side is the rail's, not
   the one where a line starts: both are on the right of an open iPhone Duo,
   in French too. */
.study-volet {
  position: fixed;
  top: 0;
  bottom: 0;
  z-index: 40;
  display: flex;
  width: var(--desk-width);
  flex-direction: column;
  padding-top: var(--safe-top);
  border: 0 solid var(--color-line);
  background-color: var(--color-surface);
  color: var(--color-text-primary);
}
.study-volet.is-left {
  left: var(--rail-left);
  border-right-width: 1px;
}
.study-volet.is-right {
  right: var(--rail-right);
  border-left-width: 1px;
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

/* Each tab as wide as its name asks, not a third of the volet: pulled to its
   narrowest, "Commentaires" still holds on its line next to "Table". */
.study-volet :deep(.segmented-control.is-block .segmented-option) {
  flex: 1 1 auto;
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
