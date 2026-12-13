<script setup lang="ts">
/**
 * A row of a list that is marked done: the row itself is swiped to the
 * right, as a line of the Sidour or a card of the home stack, and swiped
 * back to the left to undo. The ring at its end says where it stands and
 * does the same when touched (a mouse, a screen reader, Enter or Space), so
 * the mark is never out of reach.
 *
 * It is the one way to tick a row (docs/design.md, "Read is marked one
 * way: the cursor, where the reading ends"): a cursor per row would be too
 * heavy for a list, a switch says "setting", a bare checkbox is small under
 * the thumb.
 *
 * The row's content goes in the default slot; what must stay touchable in
 * it (a link, a button) still is: a swipe is not a touch (useSwipe).
 */
import { computed, watch } from "vue";
import { MARK_SWIPE_THRESHOLD, swipeCue, useSwipe } from "../composables/useSwipe";
import { haptic } from "../services/haptics";
import CheckRing from "./CheckRing.vue";
import SwipeCue from "./SwipeCue.vue";

const props = defineProps<{
  done: boolean;
  /** What the ring marks, for screen readers (« Terminé », « Rishon lue »...). */
  label: string;
  /** Being saved, or not markable by this reader: the row does not move. */
  disabled?: boolean;
  /**
   * The row does nothing else: touching it anywhere ticks it too. Left out
   * when the row opens something or holds a link.
   */
  tapToToggle?: boolean;
  /**
   * The row draws its ring itself, among its own content (a CheckRing): for
   * a row whose end is already taken by something else.
   */
  ownRing?: boolean;
}>();

const emit = defineEmits<{ (e: "toggle", done: boolean): void }>();

function toggle(): void {
  if (props.disabled) return;
  const next = !props.done;
  haptic(next ? "done" : "undo");
  emit("toggle", next);
}

const swipe = useSwipe({
  x: true,
  threshold: MARK_SWIPE_THRESHOLD,
  onSwipe(direction) {
    // To the right it is done, to the left it is not: a swipe the wrong way
    // for the row's state does nothing.
    if ((direction === "right") !== props.done) toggle();
  },
});

/** How far the row follows the finger: only the way that would act. */
const offset = computed(() => {
  if (props.disabled || !swipe.dragging.value || swipe.axis.value !== "x") return 0;
  const dx = swipe.dx.value;
  return props.done ? Math.min(0, dx) : Math.max(0, dx);
});
/** What letting go will do, said beside the row while it moves. */
const cue = computed(() => swipeCue(Math.abs(offset.value)));
watch(
  () => cue.value?.armed ?? false,
  (armed) => {
    if (armed) haptic("tick");
  },
);
</script>

<template>
  <div class="swipe-row-lane">
    <div
      class="swipe-row"
      :class="{ 'is-dragging': swipe.dragging.value, 'is-done': done }"
      :style="offset ? { transform: `translateX(${offset}px)` } : undefined"
      v-bind="disabled ? {} : swipe.listeners"
    >
      <div
        class="swipe-row-body"
        :class="{ 'is-tappable': tapToToggle && !disabled }"
        @click="tapToToggle && toggle()"
      >
        <slot />
      </div>
      <CheckRing
        v-if="!ownRing"
        class="swipe-row-ring"
        :checked="done"
        :label="label"
        :disabled="disabled"
        @toggle="emit('toggle', $event)"
      />
      <SwipeCue v-if="cue" :strength="cue.strength" :armed="cue.armed" :undo="offset < 0" />
    </div>
  </div>
</template>

<style scoped>
/* Swiped, the row does not make the page scroll sideways. */
.swipe-row-lane {
  overflow-x: clip;
}
.swipe-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  touch-action: pan-y;
  transition: transform var(--motion-mid) var(--ease-enter);
}
.swipe-row.is-dragging {
  transition: none;
}
.swipe-row-body {
  min-width: 0;
  flex: 1;
}
.swipe-row-body.is-tappable {
  cursor: pointer;
}
/* The shared focus ring (main.css), drawn inside the row. */
.swipe-row-ring:focus-visible {
  outline-offset: -4px;
}

/* Lite mode keeps the way back of a row let go: it answers the finger and
   lasts an instant (docs/design.md, "Motion answers a gesture"). */
@media (prefers-reduced-motion: reduce) {
  .swipe-row {
    transition: none;
  }
}
</style>
