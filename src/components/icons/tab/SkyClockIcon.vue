<script setup lang="ts">
/**
 * The icon of the round button of the times: a clock whose hands give the
 * time it is, and whose dial is the sky of that hour. Rays all around by
 * day, a horizon under it at sunrise, the water at sunset, a crescent and a
 * star at night (services/skyPhase.ts decides which).
 *
 * `close`: the times are open over the page, and the dial gives way to the
 * cross that closes them. The sky changes with the hour without calling the
 * eye: only a touch moves it.
 */
import { computed } from "vue";
import type { SkyPhase } from "../../../services/skyPhase";

const props = withDefaults(
  defineProps<{ phase: SkyPhase; time: Date; close?: boolean; size?: number }>(),
  { close: false, size: 30 },
);

const hands = computed(() => {
  const minutes = props.time.getMinutes();
  return {
    "--minute": `${minutes * 6}deg`,
    "--hour": `${(props.time.getHours() % 12) * 30 + minutes / 2}deg`,
  };
});
</script>

<template>
  <svg
    class="sky-clock"
    :class="{ 'is-close': close }"
    :style="hands"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <g class="dial">
      <!-- The sun, the rim of the clock: at night the crescent takes its place. -->
      <circle class="sky" :class="{ 'is-now': phase !== 'night' }" cx="12" cy="12" r="7" />
      <path
        class="sky"
        :class="{ 'is-now': phase === 'sunrise' }"
        d="M12 1.8 12 0.4M19.21 4.79 20.2 3.8M4.79 4.79 3.8 3.8M22.2 12 23.6 12M1.8 12 0.4 12M3 22.4h18"
      />
      <path
        class="sky"
        :class="{ 'is-now': phase === 'day' }"
        d="M22.2 12 23.6 12M19.21 19.21 20.2 20.2M12 22.2 12 23.6M4.79 19.21 3.8 20.2M1.8 12 0.4 12M4.79 4.79 3.8 3.8M12 1.8 12 0.4M19.21 4.79 20.2 3.8"
      />
      <path
        class="sky"
        :class="{ 'is-now': phase === 'sunset' }"
        d="M1.5 18.8h4M18.5 18.8h4M7 22.6h10"
      />
      <g class="sky" :class="{ 'is-now': phase === 'night' }">
        <path
          d="M15.5 2.6a10 10 0 1 0 6 13 8.2 8.2 0 1 1-6-13z"
          fill="currentColor"
          stroke-width="1"
        />
        <path
          d="M20.6 2.6l.73 1.87 1.87.73-1.87.73-.73 1.87-.73-1.87L18 5.2l1.87-.73z"
          fill="currentColor"
          stroke="none"
        />
      </g>
      <path class="hand hand-minute" d="M12 12V7.4" />
      <path class="hand hand-hour" d="M12 12V9.3" />
    </g>
    <path class="bar bar-one" d="M12 4v16" />
    <path class="bar bar-two" d="M12 4v16" />
  </svg>
</template>

<style scoped>
.sky-clock {
  display: block;
  overflow: visible;
}
.sky-clock * {
  transform-box: view-box;
  transform-origin: 12px 12px;
}
.dial,
.bar {
  transition:
    transform var(--motion-slow) var(--ease-enter),
    opacity var(--motion-mid) ease;
}
.sky {
  opacity: 0;
  transition: opacity var(--motion-slow) ease;
}
.sky.is-now {
  opacity: 1;
}
.hand {
  stroke-width: 1.7;
}
.hand-minute {
  transform: rotate(var(--minute));
}
.hand-hour {
  transform: rotate(var(--hour));
}

/* The cross grows out of the dial that turns and shrinks, and gives it back. */
.bar {
  opacity: 0;
}
.bar-one {
  transform: rotate(-45deg) scale(0);
}
.bar-two {
  transform: rotate(-135deg) scale(0);
}
.is-close .dial {
  transform: rotate(50deg) scale(0.35);
  opacity: 0;
}
.is-close .bar {
  opacity: 1;
}
.is-close .bar-one {
  transform: rotate(45deg);
}
.is-close .bar-two {
  transform: rotate(-45deg);
}

:root.perf-lite .sky-clock * {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .sky-clock * {
    transition: none;
  }
}
</style>
