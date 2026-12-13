<script setup lang="ts">
/**
 * What letting go of a swipe will do: the home stack's pill (TaskDeck,
 * `.dk-cue`), for the Sidour's card and lines and for the rows of a list
 * (SwipeRow). To the right, the check mark and "Done", outside the left edge
 * of what is swiped; back to the left (`undo`), "Undo" outside its right
 * edge. Light while the gesture looks for itself, in the theme color once
 * the threshold is passed.
 *
 * Placed inside what is swiped (which is `position: relative`), it follows
 * it. The swipe goes to the right in every language, so the sides are
 * physical: mirrored in Hebrew, the pill was drawn off the screen.
 */
import { useI18n } from "vue-i18n";

defineProps<{
  /** From 0 to 1: how far toward the threshold. */
  strength: number;
  armed: boolean;
  /** The swipe back to the left, which unmarks: no check, the other edge. */
  undo?: boolean;
  /** The swipe shown (useSwipeHint): the pill appears and fades with the card's motion. */
  hint?: boolean;
}>();

const { t } = useI18n();
</script>

<template>
  <span
    class="swipe-cue"
    :class="{ 'swipe-cue-armed': armed, 'swipe-cue-hint': hint, 'swipe-cue-undo': undo }"
    :style="{ opacity: strength }"
    aria-hidden="true"
  >
    <svg v-if="!undo" viewBox="0 0 24 24" class="swipe-cue-icon">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
    {{ undo ? t("common.undo") : t("parcours.hub.done") }}
  </span>
</template>

<style scoped>
.swipe-cue {
  position: absolute;
  top: 50%;
  right: calc(100% + 10px);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 13px 7px 10px;
  border-radius: var(--radius-pill);
  background: var(--color-surface);
  color: var(--color-primary);
  box-shadow: var(--shadow-pop);
  font-size: 14px;
  font-weight: 800;
  white-space: nowrap;
  pointer-events: none;
  text-shadow: none;
  transform: translateY(-50%);
  transition:
    background-color 0.15s ease,
    color 0.15s ease;
}
.swipe-cue-undo {
  right: auto;
  left: calc(100% + 10px);
  padding-inline: 13px;
}
.swipe-cue-armed {
  background: var(--color-brand);
  color: var(--color-on-brand);
  box-shadow:
    var(--shadow-pop),
    0 0 0 1px var(--color-on-brand);
}
.swipe-cue-hint {
  animation: swipe-cue-hint 1.6s ease;
}
@keyframes swipe-cue-hint {
  0%,
  20% {
    opacity: 0;
  }
  34%,
  44% {
    opacity: 1;
  }
  58%,
  100% {
    opacity: 0;
  }
}
.swipe-cue-icon {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
