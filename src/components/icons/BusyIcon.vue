<script setup lang="ts">
/**
 * The icon of a button that is working: the spinner takes the place of the
 * button's own icon in a cross-fade (SwapIcon), or, on a button that has
 * none, slides in by pushing the label aside, and slides back out when the
 * work is over. The label no longer jumps from one frame to the next.
 *
 * It replaces the pair `<AppIcon v-if="busy" name="spinner" class="animate-spin" />`
 * and `<AppIcon v-else name="..." />` at the start of a `.btn`.
 *
 * The space it opens is the icon's width plus the button's gap, which it
 * cancels while it is closed (`--busy-gap`, the 0.5 rem of `.btn` unless the
 * button says otherwise).
 */
import SwapIcon from "./SwapIcon.vue";
import type { IconName } from "./registry";

withDefaults(
  defineProps<{
    busy: boolean;
    /** The button's own icon, shown while it is not working. */
    idle?: IconName;
    /** The spinner's size in pixels, and the idle icon's unless `idleSize` is given. */
    size?: number;
    idleSize?: number;
  }>(),
  { size: 15 },
);
</script>

<template>
  <Transition name="busy-icon">
    <span v-if="busy || idle" class="busy-icon">
      <SwapIcon :name="busy ? 'spinner' : idle!" :size="busy ? size : (idleSize ?? size)" />
    </span>
  </Transition>
</template>

<style scoped>
.busy-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
}
.busy-icon-enter-active {
  transition:
    width var(--motion-mid) var(--ease-enter),
    margin var(--motion-mid) var(--ease-enter),
    opacity var(--motion-mid) var(--ease-enter);
}
.busy-icon-leave-active {
  transition:
    width var(--motion-exit-mid) var(--ease-exit),
    margin var(--motion-exit-mid) var(--ease-exit),
    opacity var(--motion-exit-mid) var(--ease-exit);
}
.busy-icon-enter-from,
.busy-icon-leave-to {
  width: 0;
  margin-inline-end: calc(-1 * var(--busy-gap, 0.5rem));
  opacity: 0;
}
.busy-icon-enter-to,
.busy-icon-leave-from {
  width: v-bind('size + "px"');
}
:root.perf-lite .busy-icon-enter-active,
:root.perf-lite .busy-icon-leave-active {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .busy-icon-enter-active,
  .busy-icon-leave-active {
    transition: none;
  }
}
</style>
