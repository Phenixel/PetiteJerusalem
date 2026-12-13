<script setup lang="ts">
/**
 * The one chevron of what folds and unfolds: it points down when closed and
 * turns half a turn when open. It replaces the up / down swap and the two
 * quarter turns the app also had (docs/design.md, "What unfolds turns its
 * chevron"). The content it commands unfolds with `CollapseTransition`.
 *
 * A chevron already open at page load does not turn: it is a transition, it
 * only plays on a change.
 */
import AppIcon from "./AppIcon.vue";

withDefaults(defineProps<{ open: boolean; size?: number }>(), { size: 16 });
</script>

<template>
  <AppIcon
    name="chevron-down"
    :size="size"
    class="fold-chevron shrink-0"
    :class="{ 'is-open': open }"
    aria-hidden="true"
  />
</template>

<style>
/* Not scoped: the class is also offered to a chevron that cannot be this
   component (an svg drawn by hand). */
.fold-chevron {
  transition: transform var(--motion-mid) var(--ease-enter);
}
.fold-chevron.is-open {
  transform: rotate(180deg);
}
@media (prefers-reduced-motion: reduce) {
  .fold-chevron {
    transition: none;
  }
}
:root.perf-lite .fold-chevron {
  transition: none;
}
</style>
