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
import { useI18n } from "vue-i18n";
import { MARK_SWIPE_THRESHOLD, useSwipe } from "../composables/useSwipe";
import { haptic } from "../services/haptics";
import CheckMark from "./CheckMark.vue";

const props = defineProps<{
  done: boolean;
  /** What the ring marks, for screen readers (« Terminé », « Rishon lue »...). */
  label: string;
  /** Being saved, or not markable by this reader: the row does not move. */
  disabled?: boolean;
  /** The ring's size in px (22 by default). */
  ringSize?: number;
  /**
   * The row does nothing else: touching it anywhere ticks it too. Left out
   * when the row opens something or holds a link.
   */
  tapToToggle?: boolean;
  /**
   * The row draws its ring itself, among its own content (the slot receives
   * `toggle`): for a row whose end is already taken by something else.
   */
  ownRing?: boolean;
}>();

const emit = defineEmits<{ (e: "toggle", done: boolean): void }>();

const { t } = useI18n();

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
const armed = computed(() => Math.abs(offset.value) >= MARK_SWIPE_THRESHOLD);
watch(armed, (now) => {
  if (now) haptic("tick");
});

/** What letting go will do, said beside the row while it moves. */
const cue = computed(() => {
  if (offset.value === 0) return null;
  return {
    undo: offset.value < 0,
    strength: Math.min(1, Math.abs(offset.value) / MARK_SWIPE_THRESHOLD),
  };
});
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
        <slot :toggle="toggle" />
      </div>
      <button
        v-if="!ownRing"
        type="button"
        role="checkbox"
        class="swipe-row-ring"
        :aria-checked="done"
        :aria-label="label"
        :disabled="disabled"
        @click.stop="toggle"
      >
        <CheckMark :checked="done" :size="ringSize ?? 22" />
      </button>
      <span
        v-if="cue"
        class="swipe-row-cue"
        :class="{ 'is-undo': cue.undo, 'is-armed': armed }"
        :style="{ opacity: cue.strength }"
        aria-hidden="true"
      >
        <svg v-if="!cue.undo" viewBox="0 0 24 24" class="swipe-row-cue-icon">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
        {{ cue.undo ? t("common.undo") : t("parcours.hub.done") }}
      </span>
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
/* The ring: a round target of 44 px around the mark. */
.swipe-row-ring {
  display: grid;
  flex: none;
  width: 2.75rem;
  height: 2.75rem;
  place-items: center;
  border-radius: var(--radius-pill);
}
/* The shared focus ring (main.css), drawn inside the row. */
.swipe-row-ring:focus-visible {
  outline-offset: -4px;
}
.swipe-row-ring:disabled {
  opacity: 0.5;
}

/* The pill that comes out from under the edge the row leaves (the home
   stack's and the Sidour's, DoneCue): light while the gesture looks for
   itself, in the theme color once letting go would act. The swipe goes to
   the right in every language, so the sides are physical. */
.swipe-row-cue {
  position: absolute;
  top: 50%;
  right: calc(100% + 10px);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px 6px 10px;
  border-radius: var(--radius-pill);
  background: var(--color-surface);
  color: var(--color-primary);
  box-shadow: var(--shadow-pop);
  font-size: 13px;
  font-weight: 800;
  white-space: nowrap;
  pointer-events: none;
  transform: translateY(-50%);
  transition:
    background-color var(--motion-fast) ease,
    color var(--motion-fast) ease;
}
.swipe-row-cue.is-undo {
  right: auto;
  left: calc(100% + 10px);
  padding: 6px 12px;
}
.swipe-row-cue.is-armed {
  background: var(--color-brand);
  color: var(--color-on-brand);
}
.swipe-row-cue-icon {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 3;
  stroke-linecap: round;
  stroke-linejoin: round;
}
@media (prefers-reduced-motion: reduce) {
  .swipe-row {
    transition: none;
  }
}
</style>
