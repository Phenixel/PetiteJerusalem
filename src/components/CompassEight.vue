<script setup lang="ts">
import { computed } from "vue";
import { prefersLessMotion } from "../composables/useMotion";

/**
 * The phone drawing its figure 8, the one movement that calibrates a
 * compass: shown by the Kotel compass and by « Trouver la lune ». When the
 * system asks for less motion, the 8 stays and the phone rests at its
 * crossing.
 */
defineProps<{ done: boolean }>();

const animated = computed(() => !prefersLessMotion());

/** The 8, lying down: two loops that cross at the center. */
const EIGHT =
  "M100 60 C125 25 175 25 175 60 C175 95 125 95 100 60 C75 25 25 25 25 60 C25 95 75 95 100 60 Z";
</script>

<template>
  <svg viewBox="0 0 200 120" class="w-56 max-w-full mx-auto block" aria-hidden="true">
    <path :d="EIGHT" class="kotel-eight" :class="{ 'kotel-eight-done': done }" />
    <g :transform="animated ? undefined : 'translate(100 60)'">
      <rect x="-9" y="-15" width="18" height="30" rx="4" class="kotel-phone" />
      <line x1="-3" y1="-11" x2="3" y2="-11" class="kotel-phone-ear" />
      <animateMotion
        v-if="animated"
        dur="4s"
        repeatCount="indefinite"
        rotate="auto"
        :path="EIGHT"
      />
    </g>
  </svg>
</template>

<style scoped>
.kotel-eight {
  fill: none;
  stroke: var(--color-line);
  stroke-width: 3;
  stroke-dasharray: 6 6;
  stroke-linecap: round;
  transition: stroke 0.3s ease;
}
.kotel-eight-done {
  stroke: var(--color-primary);
}
.kotel-phone {
  fill: var(--color-surface);
  stroke: var(--color-primary);
  stroke-width: 2.5;
}
.kotel-phone-ear {
  stroke: var(--color-primary);
  stroke-width: 2;
  stroke-linecap: round;
}
</style>
