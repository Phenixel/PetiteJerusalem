<script setup lang="ts">
/**
 * The mark of a row that is ticked: a gray ring while it is not done, the
 * ring and its check in the theme color once it is (the drawing of the
 * `circle-check` icon, which it replaces where a row is ticked in place).
 *
 * It only draws. The control is the row that holds it (a `<label>` around a
 * hidden checkbox, a `role="checkbox"` button), which keeps the name, the
 * focus and the keyboard.
 *
 * Ticked while it is on screen, the ring lands with a small bounce and the
 * check draws itself, stroke by stroke, as the cursor at the end of a text
 * does (ReadSlider). A row already done when the list opens shows its check at
 * once: nothing has just happened (docs/design.md, "Motion answers a
 * gesture").
 */
import { onBeforeUnmount, ref, watch } from "vue";

const props = withDefaults(
  defineProps<{
    checked: boolean;
    /** The side of the mark, in pixels. */
    size?: number;
  }>(),
  { size: 20 },
);

/** Longer than the landing and the drawing of the check below (360 ms). */
const FRESH_MS = 700;

/** Just ticked, here and now: the only moment the mark moves. */
const fresh = ref(false);
let freshTimer: ReturnType<typeof setTimeout> | undefined;
onBeforeUnmount(() => clearTimeout(freshTimer));

watch(
  () => props.checked,
  (checked) => {
    clearTimeout(freshTimer);
    fresh.value = checked;
    if (checked) freshTimer = setTimeout(() => (fresh.value = false), FRESH_MS);
  },
);
</script>

<template>
  <span
    class="check-mark"
    :class="{ 'is-checked': checked, 'is-fresh': fresh }"
    :style="{ width: `${size}px`, height: `${size}px` }"
    aria-hidden="true"
  >
    <svg v-if="checked" viewBox="0 0 24 24" class="check-mark-icon">
      <path d="m9 12 2 2 4-4" pathLength="1" />
    </svg>
  </span>
</template>

<style scoped>
/* A round control (docs/design.md). The ring is an inset shadow of the same
   two pixels as the icon's stroke at this size, so the mark keeps its size
   from one state to the other. */
.check-mark {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-pill);
  box-shadow: inset 0 0 0 2px var(--color-line-strong);
  color: var(--color-primary);
  transition: box-shadow var(--motion-fast) ease;
}
.check-mark.is-checked {
  box-shadow: inset 0 0 0 2px currentColor;
}
.check-mark-icon {
  width: 100%;
  height: 100%;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.check-mark.is-fresh {
  animation: check-mark-land 360ms var(--ease-enter);
}
.check-mark.is-fresh .check-mark-icon path {
  stroke-dasharray: 1;
  /* `check-draw`: main.css, shared with the cursor of a text (ReadSlider). */
  animation: check-draw 260ms var(--ease-enter) 90ms both;
}

@keyframes check-mark-land {
  40% {
    scale: 1.18;
  }
}

:root.perf-lite .check-mark,
:root.perf-lite .check-mark-icon path {
  animation: none;
}
@media (prefers-reduced-motion: reduce) {
  .check-mark,
  .check-mark-icon path {
    animation: none;
    transition: none;
  }
}
</style>
