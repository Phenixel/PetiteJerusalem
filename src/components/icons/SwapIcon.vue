<script setup lang="ts">
/**
 * An icon that changes while you look at it (play and pause, the bell and
 * the crossed bell, « + » then the check): the one that leaves shrinks and
 * fades while the next one grows into the same place, instead of one
 * drawing replacing the other from a frame to the next.
 *
 * Same props as AppIcon; the spinner turns on its own. For an icon that
 * never changes, use AppIcon: this one costs a wrapper. A chevron that
 * turns is not a swap either, it rotates.
 *
 * The change answers a touch on the button that holds the icon
 * (docs/design.md, "Motion answers a gesture"); the first drawing does not
 * move.
 */
import AppIcon from "./AppIcon.vue";
import type { IconName } from "./registry";

withDefaults(
  defineProps<{
    name: IconName;
    size?: number | string;
    strokeWidth?: number;
  }>(),
  { size: "1em", strokeWidth: 2 },
);
</script>

<template>
  <span class="swap-icon">
    <!-- `type`: the spinner carries an endless animation, which Vue would
         otherwise wait on before removing the icon that leaves. -->
    <Transition name="swap-icon" type="transition">
      <AppIcon
        :key="name"
        :name="name"
        :size="size"
        :stroke-width="strokeWidth"
        :class="{ 'animate-spin': name === 'spinner' }"
      />
    </Transition>
  </span>
</template>

<style scoped>
/* Both drawings share one cell while they cross, so the button never changes
   size. In a line of text the wrapper sits where AppIcon would. */
.swap-icon {
  display: inline-grid;
  flex: none;
  vertical-align: -0.125em;
  line-height: 0;
}
.swap-icon > * {
  grid-area: 1 / 1;
}
.swap-icon-enter-active {
  transition:
    opacity var(--motion-mid) var(--ease-enter),
    scale var(--motion-mid) var(--ease-enter),
    filter var(--motion-mid) var(--ease-enter);
}
.swap-icon-leave-active {
  transition:
    opacity var(--motion-exit-mid) var(--ease-exit),
    scale var(--motion-exit-mid) var(--ease-exit),
    filter var(--motion-exit-mid) var(--ease-exit);
}
.swap-icon-enter-from,
.swap-icon-leave-to {
  opacity: 0;
  scale: 0.5;
  filter: blur(2px);
}
:root.perf-lite .swap-icon-enter-active,
:root.perf-lite .swap-icon-leave-active {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .swap-icon-enter-active,
  .swap-icon-leave-active {
    transition: none;
  }
}
</style>
