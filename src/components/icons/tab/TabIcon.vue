<script setup lang="ts">
/**
 * The icon of a tab of the bottom bar, drawn in pieces so that each can move
 * on its own: stones land one by one and a roof falls on them, a siddur
 * opens and its leaves turn, a scroll unrolls and rises, the figure of the profile
 * becomes two turning gears and comes back.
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

/**
 * The two pages of the open Sidour. They rise from the spine and lie flatter
 * toward the edges, so that the book looks bent open in the hand rather than
 * pressed flat. The right one is also the shape of the leaves that fall on it.
 */
const LEFT_PAGE = "M12 4.6C9.6 3 6.4 2.7 2.5 3.4v14.3c3.9-.7 7.1-.4 9.5 1.2z";
const RIGHT_PAGE = "M12 4.6c2.4-1.6 5.6-1.9 9.5-1.2v14.3c-3.9-.7-7.1-.4-9.5 1.2z";

/**
 * The lines written on the open Sidour, from the right page to the left one,
 * each after its wait in ms. They bend with the pages.
 */
const SIDOUR_LINES = [
  [700, "M18.6 7.7c-1.2-.25-2.3-.2-3.4.2"],
  [760, "M18.6 11.7c-1.2-.25-2.3-.2-3.4.2"],
  [840, "M8.8 7.9C7.7 7.5 6.6 7.45 5.4 7.7"],
  [900, "M8.8 11.9c-1.1-.4-2.2-.45-3.4-.2"],
] as const;

/**
 * A gear: `teeth` teeth between the `root` and `outer` radii, around a hole.
 * Drawn once here, then turned by the stylesheet.
 */
function gear(
  cx: number,
  cy: number,
  teeth: number,
  outer: number,
  root: number,
  hole: number,
  phase: number,
) {
  const step = (2 * Math.PI) / teeth;
  const at = (radius: number, angle: number) =>
    `${(cx + radius * Math.cos(angle)).toFixed(2)} ${(cy + radius * Math.sin(angle)).toFixed(2)}`;
  let d = "";
  for (let i = 0; i < teeth; i++) {
    const angle = phase + i * step;
    d +=
      `${i === 0 ? "M" : "L"}${at(root, angle - 0.28 * step)}` +
      `L${at(outer, angle - 0.16 * step)}A${outer} ${outer} 0 0 1 ${at(outer, angle + 0.16 * step)}` +
      `L${at(root, angle + 0.28 * step)}A${root} ${root} 0 0 1 ${at(root, angle + 0.72 * step)}`;
  }
  return `${d}zM${cx + hole} ${cy}a${hole} ${hole} 0 1 0 ${-2 * hole} 0a${hole} ${hole} 0 1 0 ${2 * hole} 0z`;
}

/**
 * The gears the profile turns into. Their centers lie on the diagonal, the
 * big one shows a gap to the small one and the small one a tooth to the big
 * one, and their tooth pitch is nearly the same: turned at speeds in the ratio of
 * their teeth (8 to 6), they stay in mesh.
 */
const BIG_GEAR = gear(8.6, 8.6, 8, 6.8, 4.7, 2.2, Math.PI / 8);
const SMALL_GEAR = gear(15.7, 15.7, 6, 5, 3.1, 1.5, Math.PI / 4);

/**
 * Longer than the longest flourish: the scroll of Study (1.3 s), and the gears
 * of the profile, which turn for a couple of seconds (2.6 s).
 */
const FLOURISH_MS: Partial<Record<TabIconName, number>> = { profile: 2700 };
const DEFAULT_FLOURISH_MS = 1400;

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
  timer = setTimeout(() => (playing.value = false), FLOURISH_MS[props.name] ?? DEFAULT_FLOURISH_MS);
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

    <!-- A siddur is bound on the right: closed, its spine is on the right
         and its cover turns to the right, like the leaves after it. The same
         in every language, the bar never mirrors it. -->
    <g v-else-if="name === 'sidour'" class="book">
      <g class="ribbon-place"><path class="ribbon" d="M12 18.9v3.6" /></g>
      <path class="page-left" :d="LEFT_PAGE" />
      <path class="page-right tint" :d="RIGHT_PAGE" />
      <path
        v-for="[wait, d] in SIDOUR_LINES"
        :key="wait"
        class="line"
        :style="{ '--wait': `${wait}ms` }"
        pathLength="1"
        :d="d"
      />
      <!-- The leaves that follow the cover, from the left to the right. -->
      <path class="leaf" style="--wait: 200ms" :d="RIGHT_PAGE" />
      <path class="leaf" style="--wait: 350ms" :d="RIGHT_PAGE" />
      <g class="cover">
        <path
          class="cover-board"
          d="M11 3H2a2 2 0 0 0-2 2v11.5a2 2 0 0 0 2 2h9a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1z"
        />
        <path d="M8.6 3v15.5M5.4 7.2H3" />
      </g>
    </g>

    <!-- Touched, the scroll starts nearly rolled up, opens wider than it rests,
         rising and bending as it opens, then settles down flat and its
         lines are written. -->
    <g v-else-if="name === 'study'" class="scroll">
      <path class="parchment flat" d="M7.2 6.5h9.6M7.2 17.5h9.6" />
      <path class="parchment arch" d="M7.2 6.5Q12 4.3 16.8 6.5M7.2 17.5Q12 15.3 16.8 17.5" />
      <path class="line" style="--wait: 900ms" pathLength="1" d="M15.5 10.4h-7" />
      <path class="line" style="--wait: 960ms" pathLength="1" d="M15.5 13.8h-4.2" />
      <g class="roller roller-left">
        <path d="M7.2 2.5v19" />
        <path d="M7.2 7v10" stroke-width="3.8" />
      </g>
      <g class="roller roller-right">
        <path d="M16.8 2.5v19" />
        <path d="M16.8 7v10" stroke-width="3.8" />
      </g>
    </g>

    <template v-else-if="name === 'profile'">
      <g class="figure">
        <path class="shoulders tint" d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
        <circle class="head tint" cx="12" cy="7" r="4" />
      </g>
      <!-- Shown only while touched: the settings at work behind the profile. -->
      <g class="gears">
        <path class="gear gear-big" :d="BIG_GEAR" />
        <path class="gear gear-small" :d="SMALL_GEAR" />
      </g>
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
   the two pages are centered on the spine. Mirror of a book bound on the
   left: every turn goes to the right. */
.book {
  transform: translateX(6px);
}
.ribbon-place {
  transform: translateX(-7px);
}
.page-left,
.page-right,
.leaf,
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
}
.cover-board {
  fill: color-mix(in srgb, currentColor 18%, var(--color-surface));
}
.ribbon {
  transform-origin: 12px 18.9px;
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
/* A leaf starts as the left page seen from behind and lands on the right. */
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

/* ---- Study: closed, the scroll is nearly rolled up, a narrow strip of
   parchment left between its rollers so that it still reads as a scroll;
   open, the rollers part and the parchment stretches between them. Touched,
   the scroll starts from the closed pose (the one the bar shows before a
   touch), opens wider than it rests while it rises and bends like a held
   scroll, then comes down flat to its open pose, and only then are its lines
   written. The bend is the arched parchment taking the place of the flat
   one: a path cannot be bent by a transform. */
/* The closed pose, also the first frame of the flourish: written once. */
.scroll {
  --rolled-up-shift: 2.2px;
  --rolled-up-width: 0.54;
}
.parchment {
  transform: scaleX(var(--rolled-up-width));
  transform-origin: 12px 12px;
}
.arch {
  opacity: 0;
}
.roller-left {
  transform: translateX(var(--rolled-up-shift));
  transform-origin: 7.2px 12px;
}
.roller-right {
  transform: translateX(calc(-1 * var(--rolled-up-shift)));
  transform-origin: 16.8px 12px;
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
.is-playing .scroll {
  animation: scroll-rises 1.3s ease-in-out;
}
.is-playing .parchment {
  animation: parchment-unrolls 1.3s ease-in-out;
}
.is-playing .flat {
  animation-name: parchment-unrolls, flat-bends;
}
.is-playing .arch {
  animation-name: parchment-unrolls, arch-bends;
}
.is-playing .roller-left {
  animation: roller-left-opens 1.3s ease-in-out;
}
.is-playing .roller-right {
  animation: roller-right-opens 1.3s ease-in-out;
}
/* The last keyframe is left out on purpose: each piece ends where the open
   tab puts it. */
@keyframes scroll-rises {
  0%,
  12% {
    transform: none;
  }
  50% {
    transform: translateY(-2.5px);
  }
  78% {
    transform: translateY(0.4px);
  }
}
@keyframes parchment-unrolls {
  0%,
  12% {
    transform: scaleX(var(--rolled-up-width));
  }
  50% {
    transform: scaleX(1.96);
  }
  78% {
    transform: scaleX(1.56);
  }
}
@keyframes flat-bends {
  0%,
  26%,
  68%,
  100% {
    opacity: 1;
  }
  38%,
  56% {
    opacity: 0;
  }
}
@keyframes arch-bends {
  0%,
  26%,
  68%,
  100% {
    opacity: 0;
  }
  38%,
  56% {
    opacity: 1;
  }
}
/* Nearly rolled up, as the closed tab shows it, a narrow strip of parchment
   between the rollers; wide open, their tops lean out, as on a scroll
   held up and bent. */
@keyframes roller-left-opens {
  0%,
  12% {
    transform: translateX(var(--rolled-up-shift)) rotate(0deg);
  }
  50% {
    transform: translateX(-4.6px) rotate(-9deg);
  }
  78% {
    transform: translateX(-2.8px) rotate(1deg);
  }
}
@keyframes roller-right-opens {
  0%,
  12% {
    transform: translateX(calc(-1 * var(--rolled-up-shift))) rotate(0deg);
  }
  50% {
    transform: translateX(4.6px) rotate(9deg);
  }
  78% {
    transform: translateX(2.8px) rotate(-1deg);
  }
}

/* ---- Profile: the figure gives way to two gears in mesh, which turn for a
   couple of seconds and give way to the figure again, which nods. */
.figure,
.head,
.gears {
  transform-origin: 12px 12px;
}
.shoulders {
  transform-origin: 12px 21px;
}
.gears {
  opacity: 0;
}
.gear {
  fill: currentColor;
  fill-rule: evenodd;
  stroke: none;
}
.gear-big {
  transform-origin: 8.6px 8.6px;
}
.gear-small {
  transform-origin: 15.7px 15.7px;
}
.is-playing .figure {
  animation: figure-steps-aside 2.6s ease;
}
.is-playing .gears {
  animation: gears-come-and-go 2.6s ease;
}
/* The same easing and duration for both, and turns in the ratio of their
   teeth (6 to 8): the gears stay in mesh all the way. */
.is-playing .gear {
  animation: 2.6s cubic-bezier(0.45, 0, 0.4, 1);
}
.is-playing .gear-big {
  animation-name: gear-big-turns;
}
.is-playing .gear-small {
  animation-name: gear-small-turns;
}
.is-playing .head {
  animation: head-nods 0.6s ease 2.05s;
}
.is-playing .shoulders {
  animation: shoulders-follow 0.6s ease 2.1s;
}
@keyframes figure-steps-aside {
  0%,
  100% {
    transform: none;
    opacity: 1;
  }
  10%,
  80% {
    transform: scale(0.4) rotate(-30deg);
    opacity: 0;
  }
}
@keyframes gears-come-and-go {
  0%,
  100% {
    transform: scale(0.4) rotate(30deg);
    opacity: 0;
  }
  12%,
  78% {
    transform: none;
    opacity: 1;
  }
}
@keyframes gear-big-turns {
  to {
    transform: rotate(360deg);
  }
}
@keyframes gear-small-turns {
  to {
    transform: rotate(-480deg);
  }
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
