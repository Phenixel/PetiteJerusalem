<script setup lang="ts">
import { useToast } from "../composables/useToast";
import { useBottomChromeHeight } from "../composables/useBottomChrome";
import ToastItem from "./ToastItem.vue";

const { toasts, dismiss } = useToast();

// The stack sits above the fixed bars of the bottom (the native tab bar, the
// mini player), with the original 1.5 rem of air.
const bottomOffset = useBottomChromeHeight("1.5rem");
</script>

<template>
  <div
    class="fixed inset-x-0 z-[100] px-4 pointer-events-none"
    :style="{ bottom: bottomOffset }"
    aria-live="polite"
  >
    <!-- The messages pile up on one spot (ToastItem): the stack itself has
         no height, they hang from its bottom edge. -->
    <div class="relative mx-auto w-full max-w-md">
      <TransitionGroup name="toast">
        <ToastItem
          v-for="(toast, index) in toasts"
          :key="toast.id"
          :toast="toast"
          :back="toasts.length - 1 - index"
          @dismiss="dismiss"
        />
      </TransitionGroup>
    </div>
  </div>
</template>

<style scoped>
/* A message rises from under the screen's edge, and sinks back a little as
   it fades when its time is up; faster out than in (docs/design.md, "Three
   speeds, and a shorter way out"). The classes land on ToastItem's root,
   whose own class is named here so these rules win over its resting state. */
.toast-item.toast-enter-from {
  opacity: 0;
  translate: 0 calc(100% + 1.5rem);
}
.toast-item.toast-leave-active {
  transition:
    translate var(--motion-exit-slow) var(--ease-exit),
    scale var(--motion-exit-slow) var(--ease-exit),
    opacity var(--motion-exit-slow) var(--ease-exit);
}
.toast-item.toast-leave-to {
  opacity: 0;
  translate: var(--dx, 0px) 1rem;
}
:root.perf-lite .toast-item.toast-leave-active {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .toast-item.toast-leave-active {
    transition: none;
  }
}
</style>
