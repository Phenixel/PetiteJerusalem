<script setup lang="ts">
/**
 * A whole number whose digits roll when it changes: the percent of the day
 * once a reading is ticked, the days of a streak. Only the digits that
 * change move, upward when the number grows, downward when it shrinks; the
 * others stay still.
 *
 * It is for a number that changes under your eyes, after a gesture
 * (docs/design.md, "Motion answers a gesture"). The number shown when the
 * page opens does not roll, and a number that ticks on its own (a countdown,
 * a download) keeps plain text: it would never rest.
 *
 * Screen readers get the plain number, the rolling digits are hidden from
 * them. The digits are tabular (`tabular-nums`), so the columns keep their
 * width from 1 to 8.
 */
import { computed, ref, watch } from "vue";

const props = defineProps<{ value: number }>();

/** Which way the last change went: it picks the side the digits come from. */
const direction = ref<"up" | "down">("up");
watch(
  () => props.value,
  (next, previous) => {
    direction.value = next >= previous ? "up" : "down";
  },
);

/**
 * The digits, keyed from the right: the units keep their column when the
 * number gains or loses a digit (9 to 10), so only what changed rolls.
 */
const columns = computed(() => {
  const text = String(Math.trunc(props.value));
  return [...text].map((char, index) => ({ char, place: text.length - index }));
});
</script>

<template>
  <span class="rolling-number">
    <span class="sr-only">{{ value }}</span>
    <span class="rolling-digits" :class="`is-${direction}`" aria-hidden="true">
      <span v-for="column in columns" :key="column.place" class="rolling-column">
        <Transition name="roll">
          <span :key="column.char" class="rolling-digit">{{ column.char }}</span>
        </Transition>
      </span>
    </span>
  </span>
</template>

<style scoped>
.rolling-number,
.rolling-digits {
  display: inline-flex;
}
.rolling-digits {
  font-variant-numeric: tabular-nums;
  /* A number reads left to right in Hebrew too. Plain text does it by
     itself; these columns are flex items, which a right-to-left page would
     lay out from the right (12 read as 21). */
  direction: ltr;
}
/* One cell per column, the digit that leaves and the one that comes sharing
   it. The clip follows the line box, so nothing shows above or below the
   number while the digits cross. */
.rolling-column {
  display: inline-grid;
  overflow: clip;
  /* Room for what a tight line height leaves outside the line box (the
     display font at `leading-none`), without moving the line. */
  padding-block: 0.15em;
  margin-block: -0.15em;
}
.rolling-digit {
  grid-area: 1 / 1;
}
.roll-enter-active {
  transition:
    translate var(--motion-slow) var(--ease-enter),
    opacity var(--motion-mid) var(--ease-enter);
}
.roll-leave-active {
  transition:
    translate var(--motion-exit-slow) var(--ease-exit),
    opacity var(--motion-exit-mid) var(--ease-exit);
}
.is-up .roll-enter-from,
.is-down .roll-leave-to {
  translate: 0 70%;
  opacity: 0;
}
.is-up .roll-leave-to,
.is-down .roll-enter-from {
  translate: 0 -70%;
  opacity: 0;
}
:root.perf-lite .roll-enter-active,
:root.perf-lite .roll-leave-active {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .roll-enter-active,
  .roll-leave-active {
    transition: none;
  }
}
</style>
