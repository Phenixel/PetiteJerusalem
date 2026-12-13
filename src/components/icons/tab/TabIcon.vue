<script setup lang="ts">
/**
 * The icon of a tab of the bottom bar, drawn in pieces so that each can move
 * on its own: stones land one by one and a roof falls on them, a siddur
 * opens and its leaves turn, a scroll unrolls, a head nods.
 *
 * Two things move it, and they are kept apart:
 * - `open`, the tab of the page you are on. The drawing is open (the book
 *   shows its pages, the scroll its lines) and goes back when you leave.
 *   These are transitions: a second touch on the way turns them around.
 * - `beat`, a count that grows at each touch: the flourish that answers the
 *   finger (docs/design.md, "Motion answers a gesture"), played again when
 *   the open tab is touched. The first drawing never moves.
 *
 * With less motion asked for, or on a small machine (`perf-lite`), the open
 * state shows at once and nothing travels.
 */
import { nextTick, onUnmounted, ref, watch } from "vue";
import { prefersLessMotion } from "../../../composables/useMotion";

export type TabIconName = "home" | "sidour" | "study" | "profile" | "settings";

const props = withDefaults(
  defineProps<{ name: TabIconName; open?: boolean; beat?: number; size?: number }>(),
  { open: false, beat: 0, size: 24 },
);

/**
 * The stones of the house, from the bottom row up: x, y, width. Laid like a
 * wall of Jerusalem, no joint above another.
 */
const STONES = [
  [4.2, 18.2, 5],
  [10, 18.2, 4.4],
  [15.2, 18.2, 4.6],
  [4.2, 14.3, 3.2],
  [8.2, 14.3, 5.6],
  [14.6, 14.3, 5.2],
  [4.2, 10.4, 5.6],
  [10.6, 10.4, 3.8],
  [15.2, 10.4, 4.6],
] as const;

/** Longer than the longest flourish (the last line of the Sidour, 1.26 s). */
const FLOURISH_MS = 1400;

const svg = ref<SVGSVGElement | null>(null);
const playing = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

async function play() {
  if (prefersLessMotion()) return;
  clearTimeout(timer);
  playing.value = false;
  await nextTick();
  // Read once without the class: a touch during the flourish starts it over.
  svg.value?.getBoundingClientRect();
  playing.value = true;
  timer = setTimeout(() => (playing.value = false), FLOURISH_MS);
}

watch(() => props.beat, play);
// The way back is a transition: a flourish still running would hide it.
watch(
  () => props.open,
  (open) => {
    if (!open) playing.value = false;
  },
);
onUnmounted(() => clearTimeout(timer));
</script>

<template>
  <svg
    ref="svg"
    class="tab-drawing"
    :class="{ 'is-open': open, 'is-playing': playing }"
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
    <template v-if="name === 'home'">
      <path class="walls tint" d="M5 10.5V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8.5" />
      <path class="door" d="M9 21v-5a3 3 0 0 1 6 0v5" />
      <rect
        v-for="([x, y, width], index) in STONES"
        :key="index"
        class="stone"
        :style="{ '--i': index }"
        :x="x"
        :y="y"
        :width="width"
        height="3.2"
        rx="0.5"
      />
      <path class="roof" d="M2.5 11.2 10.7 3.9a2 2 0 0 1 2.6 0l8.2 7.3" />
    </template>

    <!-- A Hebrew book: its spine is on the right, its cover turns to the
         right, its lines are written from the right. Never mirrored. -->
    <g v-else-if="name === 'sidour'" class="book">
      <g class="ribbon-place"><path class="ribbon" d="M12 18.5v4" /></g>
      <path class="page-left" d="M12 3H4.5a2 2 0 0 0-2 2v11.5a2 2 0 0 0 2 2H12z" />
      <path class="page-right tint" d="M12 3h7.5a2 2 0 0 1 2 2v11.5a2 2 0 0 1-2 2H12z" />
      <path class="line" style="--wait: 700ms" pathLength="1" d="M18.4 7.6h-3.2" />
      <path class="line" style="--wait: 760ms" pathLength="1" d="M18.4 11.4h-3.2" />
      <path class="line" style="--wait: 840ms" pathLength="1" d="M8.8 7.6H5.6" />
      <path class="line" style="--wait: 900ms" pathLength="1" d="M8.8 11.4H5.6" />
      <!-- The leaves that follow the cover, from the left to the right. -->
      <path class="leaf" style="--wait: 200ms" d="M12 3h7.5a2 2 0 0 1 2 2v11.5a2 2 0 0 1-2 2H12z" />
      <path class="leaf" style="--wait: 350ms" d="M12 3h7.5a2 2 0 0 1 2 2v11.5a2 2 0 0 1-2 2H12z" />
      <g class="cover">
        <path
          class="cover-board"
          d="M11 3H2a2 2 0 0 0-2 2v11.5a2 2 0 0 0 2 2h9a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1z"
        />
        <!-- A Hebrew book seen from the front: the spine on the right, the
             edge of the pages on the left, beside the cover. -->
        <path class="page-edge" d="M3.4 3H2a2 2 0 0 0-2 2v11.5a2 2 0 0 0 2 2h1.4z" />
        <path d="M6.6 7.2h2.4" />
      </g>
    </g>

    <template v-else-if="name === 'study'">
      <path class="parchment" d="M7.2 6.5h9.6M7.2 17.5h9.6" />
      <path class="line" style="--wait: 120ms" pathLength="1" d="M15.5 10.4h-7" />
      <path class="line" style="--wait: 120ms" pathLength="1" d="M15.5 13.8h-4.2" />
      <g class="roller roller-left">
        <path d="M7.2 2.5v19" />
        <path d="M7.2 7v10" stroke-width="3.8" />
      </g>
      <g class="roller roller-right">
        <path d="M16.8 2.5v19" />
        <path d="M16.8 7v10" stroke-width="3.8" />
      </g>
    </template>

    <template v-else-if="name === 'profile'">
      <path class="shoulders tint" d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle class="head tint" cx="12" cy="7" r="4" />
    </template>

    <template v-else>
      <path d="M3 7h18M3 17h18" />
      <circle class="knob knob-top" cx="7" cy="7" r="3" />
      <circle class="knob knob-bottom" cx="17" cy="17" r="3" />
    </template>
  </svg>
</template>

<style scoped>
/* Every origin below is a point of the 24 × 24 drawing. */
.tab-drawing {
  display: block;
  overflow: visible;
}
.tab-drawing * {
  transform-box: view-box;
}

/* The way back is short, the way in springs (docs/design.md, "Three speeds,
   and a shorter way out"). */
.tint,
.page-left,
.page-right,
.cover,
.book,
.ribbon-place,
.parchment,
.roller,
.knob,
.line {
  transition:
    transform var(--motion-exit-slow) var(--ease-enter),
    opacity var(--motion-exit-mid) ease,
    fill-opacity var(--motion-exit-mid) ease,
    stroke-dashoffset var(--motion-exit-mid) ease;
}
.is-open :is(.tint, .book, .ribbon-place, .parchment, .roller, .knob) {
  transition:
    transform var(--motion-spring) var(--ease-spring),
    fill-opacity var(--motion-mid) ease;
}

/* What fills when the tab is open. */
.tint {
  fill: currentColor;
  fill-opacity: 0;
}
.is-open .tint {
  fill-opacity: 0.24;
}

/* A line of text, written from the right. */
.line {
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  opacity: 0;
}
.is-open .line {
  stroke-dashoffset: 0;
  opacity: 1;
  transition:
    stroke-dashoffset var(--motion-slow) var(--ease-enter) 120ms,
    opacity var(--motion-fast) ease 120ms;
}
.is-playing .line {
  animation: line-written var(--motion-slow) var(--ease-enter) var(--wait) backwards;
}
@keyframes line-written {
  0% {
    stroke-dashoffset: 1;
    opacity: 0;
  }
  10% {
    opacity: 1;
  }
}

/* ---- Home: the roof lifts, nine stones land one by one, the roof falls
   back on them, and the wall becomes a house again. */
.stone {
  fill: currentColor;
  stroke: none;
  opacity: 0;
}
.is-playing .walls,
.is-playing .door {
  animation: house-away 1.12s linear;
}
.is-playing .roof {
  animation: roof-lands 1.12s ease;
}
.is-playing .stone {
  animation:
    stone-lands 0.22s cubic-bezier(0.5, 0, 0.8, 0.6) calc(70ms + var(--i) * 54ms) both,
    stone-fades 0.2s ease 0.94s forwards;
}
@keyframes house-away {
  0% {
    opacity: 1;
  }
  7%,
  82% {
    opacity: 0;
  }
  100% {
    opacity: 1;
  }
}
@keyframes roof-lands {
  0%,
  87%,
  100% {
    transform: none;
  }
  10%,
  64% {
    transform: translateY(-4.6px);
  }
  73% {
    transform: translateY(0.5px);
  }
  80% {
    transform: translateY(-0.9px);
  }
}
@keyframes stone-lands {
  0% {
    transform: translateY(-6px);
    opacity: 0;
  }
  25% {
    opacity: 1;
  }
  72% {
    transform: none;
  }
  86% {
    transform: translateY(-0.7px);
  }
  100% {
    transform: none;
    opacity: 1;
  }
}
@keyframes stone-fades {
  to {
    opacity: 0;
  }
}

/* ---- Sidour: closed, the cover hides the left page, narrower than it; open,
   the two pages are centered on the spine. */
.book {
  transform: translateX(6px);
}
.ribbon-place {
  transform: translateX(-7px);
}
.page-left,
.page-right,
.cover {
  transform-origin: 12px 11px;
}
.page-left {
  transform: scaleX(1.26);
  opacity: 0;
}
.page-right {
  transform: scaleX(0);
  opacity: 0;
}
.leaf {
  fill: var(--color-surface);
  opacity: 0;
  transform-origin: 12px 11px;
}
.cover-board {
  fill: color-mix(in srgb, currentColor 18%, var(--color-surface));
}
.page-edge {
  fill: var(--color-surface);
}
.ribbon {
  transform-origin: 12px 18.5px;
}
.is-open .book,
.is-open .ribbon-place {
  transform: none;
}
.is-open .page-left,
.is-open .page-right {
  transform: none;
  opacity: 1;
  transition:
    transform var(--motion-slow) var(--ease-enter),
    fill-opacity var(--motion-mid) ease,
    opacity 50ms ease;
}
/* Kept at its full size: on the way back, the page being opened may hold the
   phone, and the opacities then go on without the transforms (Android). A
   cover folded to nothing left only the ribbon on screen meanwhile. */
.is-open .cover {
  opacity: 0;
}
.is-playing .cover {
  animation: cover-turns 0.2s ease-in both;
}
.is-playing .page-right {
  animation: page-falls 0.44s var(--ease-spring) 0.2s both;
}
.is-playing .leaf {
  animation: leaf-turns 0.46s ease-in-out var(--wait);
}
.is-playing .ribbon {
  animation: ribbon-swings 1s ease 0.12s;
}
@keyframes cover-turns {
  0% {
    transform: none;
    opacity: 1;
  }
  99% {
    opacity: 1;
  }
  100% {
    transform: scaleX(0.03) skewY(16deg);
    opacity: 0;
  }
}
@keyframes page-falls {
  0% {
    transform: scaleX(0.03) skewY(-16deg);
    opacity: 0;
  }
  4% {
    opacity: 1;
  }
  100% {
    transform: none;
    opacity: 1;
  }
}
@keyframes leaf-turns {
  0% {
    transform: scaleX(-1);
    opacity: 1;
  }
  50% {
    transform: scaleX(0.03) skewY(-8deg);
  }
  94% {
    transform: none;
    opacity: 1;
  }
  100% {
    transform: none;
    opacity: 0;
  }
}
@keyframes ribbon-swings {
  0%,
  100% {
    transform: none;
  }
  20% {
    transform: rotate(34deg);
  }
  42% {
    transform: rotate(-24deg);
  }
  64% {
    transform: rotate(13deg);
  }
  82% {
    transform: rotate(-6deg);
  }
}

/* ---- Study: the rollers part, the parchment stretches between them. */
.parchment {
  transform-origin: 12px 12px;
}
.is-open .parchment {
  transform: scaleX(1.6);
}
.is-open .roller-left {
  transform: translateX(-3px);
}
.is-open .roller-right {
  transform: translateX(3px);
}

/* ---- Profile: the head nods, the shoulders follow a beat later. */
.head {
  transform-origin: 12px 12px;
}
.shoulders {
  transform-origin: 12px 21px;
}
.is-playing .head {
  animation: head-nods 0.6s ease;
}
.is-playing .shoulders {
  animation: shoulders-follow 0.6s ease 50ms;
}
@keyframes head-nods {
  30% {
    transform: translateY(2px) scale(1.05, 0.92);
  }
  62% {
    transform: translateY(-1.4px);
  }
  84% {
    transform: translateY(0.3px);
  }
}
@keyframes shoulders-follow {
  30% {
    transform: scale(1.08, 0.8);
  }
  62% {
    transform: scale(0.97, 1.1);
  }
}

/* ---- Settings (no account): the two knobs change sides. */
.knob {
  fill: var(--color-surface);
}
.is-open .knob-top {
  transform: translateX(10px);
}
.is-open .knob-bottom {
  transform: translateX(-10px);
}

:root.perf-lite .tab-drawing * {
  transition: none;
  animation: none;
}
/* Named twice to weigh as much as the `.is-open` rules above. */
@media (prefers-reduced-motion: reduce) {
  .tab-drawing.tab-drawing * {
    transition: none;
    animation: none;
  }
}
</style>
