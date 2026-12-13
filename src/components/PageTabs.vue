<script lang="ts">
/**
 * Where the pill starts from at the next mount of a set of tabs: each tab is
 * a page of its own, so the bar of the new tab is another instance than the
 * one just touched. The touch notes the position left; the bar that mounts
 * takes it and slides to its tab. An arrival by another way (bottom bar,
 * link) finds nothing to take and sets the pill without moving.
 */
let pendingSlide: { group: string; from: number } | null = null;

/** The touch of a tab notes where the pill starts from. */
function notePendingSlide(group: string, from: number): void {
  pendingSlide = { group, from };
}

/** Where the pill starts from for this set of tabs, null when not coming from a tab. */
function pendingSlideFrom(group: string): number | null {
  return pendingSlide?.group === group ? pendingSlide.from : null;
}

/** The mounted bar has taken the position: it no longer holds. */
function clearPendingSlide(): void {
  pendingSlide = null;
}
</script>

<script setup lang="ts">
/**
 * Neighboring pages, a set of tabs at their head, in the native app.
 *
 * The bottom bar only holds four tabs: pages that belong together do not all
 * have a place there, and they ended up impossible to find (reading sharing
 * was only reachable from home, the holiday calendar through a small link
 * lost under the times' title). So they are filed together, where one
 * already is: the library, the chiourim and sharing in Study; the times of
 * the day and the calendar of the year.
 *
 * On the site this component is not used: the banner and the menu lead
 * everywhere in one click.
 *
 * These are real pages, not panels: each keeps its address (shared link,
 * Android back, scroll restoration), the tab only links them. The active
 * tab is the one whose address opens the one being read, the most precise
 * winning: /share-reading/session/x is in sharing.
 *
 * The drawing is the shared segmented control (SegmentedControl.vue), in the
 * theme's tone: these tabs say where one is in the app. Changing tab slides
 * the pill from one to the other: a motion that answers the gesture, and
 * says one stays in the same section.
 */
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import SegmentedControl from "./SegmentedControl.vue";
import { analyticsService } from "../services/analyticsService";

export interface PageTab {
  /** Also the value sent to analytics. */
  id: string;
  to: string;
  labelKey: string;
}

const props = defineProps<{
  tabs: PageTab[];
  /** Name of the analytics event sent when the tab changes. */
  event: string;
  /** What the group announces to screen readers. */
  label: string;
}>();

const { t } = useI18n();
const route = useRoute();
const router = useRouter();

const activeId = computed(() => {
  const matching = props.tabs.filter((tab) => route.path.startsWith(tab.to));
  const best = matching.sort((a, b) => b.to.length - a.to.length)[0];
  return best?.id ?? props.tabs[0]?.id;
});
const activeIndex = computed(() =>
  Math.max(
    0,
    props.tabs.findIndex((tab) => tab.id === activeId.value),
  ),
);

const options = computed(() => props.tabs.map((tab) => ({ id: tab.id, label: t(tab.labelKey) })));

function go(id: string): void {
  const tab = props.tabs.find((candidate) => candidate.id === id);
  if (!tab || tab.id === activeId.value) return;
  analyticsService.capture(props.event, { tab: tab.id });
  notePendingSlide(props.event, activeIndex.value);
  void router.push(tab.to);
}

// Arrived through a tab of this set: the bar is already there, only the pill
// moves. The arrival fade only plays when coming from elsewhere.
const slideFromIndex = pendingSlideFrom(props.event);
clearPendingSlide();
const arrivingByTab = slideFromIndex !== null;
</script>

<template>
  <div class="mb-6 flex justify-center" :class="{ 'animate-[fadeIn_0.4s_ease]': !arrivingByTab }">
    <SegmentedControl
      :options="options"
      :model-value="activeId"
      :label="label"
      tone="brand"
      :slide-from-index="slideFromIndex"
      @update:model-value="go"
    />
  </div>
</template>
