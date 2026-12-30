<script setup lang="ts">
/**
 * The dial of the whole day: the round of the sun from sunrise to the next
 * sunrise, with the parts of the tefila on it, one ring each, and the sun
 * (or the moon) going round a point in the middle, on its hand. Read at a
 * glance: what the hand crosses is what can be said now.
 *
 * The same round as ZmanArc, closed into a circle: sunrise on the left,
 * 'hatsot at the top, the chkia on the right, 'hatsot of the night at the
 * bottom; the day above the horizon, the night under it, each measured
 * against its own length (tefilaZman.dayPosition). The reader's pills draw a
 * moment over half a day; this draws them all over the whole one.
 *
 * Rings, from the outside in: the three services ('Amida of Cha'harit,
 * Min'ha, Arvit, which never overlap), the Chema and its blessings, Pessouké
 * dezimra, Birkot haCha'har. A part's ideal time in its full color, the time
 * it is still allowed in a paler one (see services/tefilaNow).
 *
 * Drawn from left to right in every language: it is the sky's course, not a
 * line of text.
 */
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { dayPosition, timesOf, type ZmanMarkKey } from "../services/tefilaZman";
import type { TefilaPartWindow } from "../services/tefilaNow";
import { RING_COLORS, RING_OF } from "./zmanDayRing";
import type { ZmanKey, ZmanimPlace } from "../services/zmanimService";

const props = defineProps<{
  place: ZmanimPlace;
  parts: TefilaPartWindow[];
  now: Date;
  /** Formats a time in the place's time zone. */
  clock: (date: Date) => string;
}>();

const { t } = useI18n();

const SIZE = 340;
const C = SIZE / 2;
const TRACK = 9;
const RADII = [112, 97, 82, 67];
/** The sun's round, outside the rings; the landmarks are written beyond it. */
const ORBIT = 127;
const LABELS = 146;

/** A place on the round (0 sunrise, 0.5 'hatsot, 1 chkia, 1.5 'hatsot of the night) at radius r. */
function point(r: number, s: number): [number, number] {
  const angle = Math.PI * (1 - s);
  return [C + r * Math.cos(angle), C - r * Math.sin(angle)];
}

function arc(r: number, from: number, to: number): string {
  const end = to <= from ? to + 2 : to;
  const steps = Math.max(2, Math.ceil((end - from) * 90));
  return Array.from({ length: steps + 1 }, (_, i) => point(r, from + ((end - from) * i) / steps))
    .map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join("");
}

const pos = (date: Date) => dayPosition(props.place, date);

const segments = computed(() =>
  props.parts.flatMap((window) =>
    window.segments.flatMap((segment, i) => {
      const from = pos(segment.start);
      const to = pos(segment.end);
      if (from === null || to === null) return [];
      const ring = RING_OF[window.part];
      return [
        {
          key: `${window.part}-${i}`,
          d: arc(RADII[ring], from, to),
          ring,
          late: segment.level === "late",
        },
      ];
    }),
  ),
);

const nowS = computed(() => pos(props.now));
const isDay = computed(() => nowS.value !== null && nowS.value <= 1);
const marker = computed(() => (nowS.value === null ? null : point(ORBIT, nowS.value)));

/** The four landmarks of the round, with their time. */
const LANDMARKS: [ZmanMarkKey, ZmanKey][] = [
  ["netz", "sunrise"],
  ["hatsot", "chatzot"],
  ["chkia", "sunset"],
  ["hatsotLayla", "chatzotNight"],
];

const landmarks = computed(() => {
  const times = timesOf(props.place, props.now);
  return LANDMARKS.flatMap(([key, zman]) => {
    const date = times.get(zman);
    const s = date ? pos(date) : null;
    if (!date || s === null) return [];
    const [x1, y1] = point(RADII[0] + TRACK / 2 + 2, s);
    const [x2, y2] = point(RADII[0] + TRACK / 2 + 8, s);
    const [lx, ly] = point(LABELS, s);
    const cos = Math.cos(Math.PI * (1 - s));
    const anchor = cos < -0.4 ? "end" : cos > 0.4 ? "start" : "middle";
    // A name gives way to the sun when it passes over it.
    const hidden = marker.value
      ? Math.hypot(lx - marker.value[0], ly - marker.value[1]) < 26
      : false;
    // Above the circle the time sits under the name, below it over the name.
    const below = ly > C;
    return [
      {
        key,
        x1,
        y1,
        x2,
        y2,
        lx,
        ly: below ? ly + 8 : ly - 2,
        anchor,
        name: t(`textReading.zman.short.${key}`),
        time: props.clock(date),
        hidden,
      },
    ];
  });
});
</script>

<template>
  <div>
    <svg
      :viewBox="`-20 0 ${SIZE + 40} ${SIZE}`"
      class="zman-ring"
      direction="ltr"
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
    >
      <!-- The day above the horizon, the night under it. -->
      <path :d="`M${C - ORBIT} ${C} A${ORBIT} ${ORBIT} 0 0 1 ${C + ORBIT} ${C} Z`" class="day" />
      <path :d="`M${C + ORBIT} ${C} A${ORBIT} ${ORBIT} 0 0 1 ${C - ORBIT} ${C} Z`" class="night" />
      <line :x1="C - ORBIT - 6" :y1="C" :x2="C + ORBIT + 6" :y2="C" class="horizon" />

      <circle v-for="(r, i) in RADII" :key="`track-${i}`" :cx="C" :cy="C" :r="r" class="track" />
      <path
        v-for="segment in segments"
        :key="segment.key"
        :d="segment.d"
        class="part"
        :class="{ late: segment.late }"
        :style="{ stroke: RING_COLORS[segment.ring] }"
      />

      <g v-for="mark in landmarks" :key="mark.key">
        <line :x1="mark.x1" :y1="mark.y1" :x2="mark.x2" :y2="mark.y2" class="tick" />
        <text
          v-if="!mark.hidden"
          :x="mark.lx"
          :y="mark.ly"
          :text-anchor="mark.anchor"
          class="landmark"
        >
          <tspan :x="mark.lx" class="landmark-name">{{ mark.name }}</tspan>
          <tspan :x="mark.lx" dy="12" class="landmark-time">{{ mark.time }}</tspan>
        </text>
      </g>

      <!-- The hand, from the middle to the sun or the moon. -->
      <template v-if="marker">
        <line :x1="C" :y1="C" :x2="marker[0]" :y2="marker[1]" class="hand" />
        <circle :cx="C" :cy="C" r="4.5" class="pivot" />
        <template v-if="isDay">
          <circle :cx="marker[0]" :cy="marker[1]" r="15" class="sun-halo" />
          <circle :cx="marker[0]" :cy="marker[1]" r="9" class="sun" />
          <circle :cx="marker[0]" :cy="marker[1]" r="5.5" class="sun-core" />
        </template>
        <template v-else>
          <circle :cx="marker[0]" :cy="marker[1]" r="13" class="moon-halo" />
          <circle :cx="marker[0]" :cy="marker[1]" r="8.5" class="moon" />
          <circle :cx="marker[0] + 3.6" :cy="marker[1] - 2.8" r="7" class="moon-shadow" />
        </template>
      </template>
    </svg>

    <!-- What the strokes say. -->
    <ul class="ring-legend">
      <li>
        <span class="swatch swatch-ideal" aria-hidden="true" />{{
          t("textReading.zman.legend.window")
        }}
      </li>
      <li>
        <span class="swatch swatch-late" aria-hidden="true" />{{ t("zmanim.tefilaNow.legendLate") }}
      </li>
      <li>
        <span class="swatch" :class="isDay ? 'swatch-sun' : 'swatch-moon'" aria-hidden="true" />{{
          t("textReading.zman.now")
        }}
      </li>
    </ul>
  </div>
</template>

<style scoped>
.zman-ring {
  display: block;
  width: 100%;
  max-width: 22rem;
  height: auto;
  margin-inline: auto;
  overflow: visible;
  font-family: var(--font-sans);
}
/* The sky keeps its colors in every theme, faint behind the rings. */
.day {
  fill: #f6dcc2;
  opacity: 0.35;
}
.night {
  fill: #26345a;
  opacity: 0.14;
}
.horizon {
  stroke: var(--color-line-strong);
  stroke-width: 1.5;
}
.track {
  fill: none;
  stroke: var(--color-line);
  stroke-width: 9;
}
.part {
  fill: none;
  stroke-width: 9;
  stroke-linecap: butt;
}
.part.late {
  opacity: 0.38;
}
.tick {
  stroke: var(--color-text-secondary);
  stroke-width: 1.4;
}
.landmark-name {
  font-size: 10.5px;
  font-weight: 700;
  fill: var(--color-text-secondary);
}
.landmark-time {
  font-size: 10.5px;
  fill: var(--color-text-secondary);
  font-variant-numeric: tabular-nums;
}
.hand {
  stroke: var(--color-text-secondary);
  stroke-width: 1.6;
  stroke-linecap: round;
}
.pivot {
  fill: var(--color-text-secondary);
}
.sun-halo {
  fill: #f39233;
  opacity: 0.18;
}
.sun {
  fill: #f39233;
}
.sun-core {
  fill: #ffcf5c;
}
.moon-halo {
  fill: #26345a;
  opacity: 0.14;
}
.moon {
  fill: #d9c98f;
}
.moon-shadow {
  fill: var(--color-surface);
}

.ring-legend {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.35rem 1rem;
  margin-top: 0.5rem;
  font-size: 0.75rem;
  color: var(--color-text-secondary);
}
.ring-legend li {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
}
.swatch {
  display: inline-block;
  flex: none;
}
.swatch-ideal,
.swatch-late {
  width: 1.1rem;
  height: 0.4rem;
  border-radius: var(--radius-pill);
  background: var(--color-primary);
}
.swatch-late {
  opacity: 0.38;
}
.swatch-sun {
  width: 0.65rem;
  height: 0.65rem;
  border-radius: var(--radius-pill);
  background: #f39233;
}
.swatch-moon {
  width: 0.65rem;
  height: 0.65rem;
  border-radius: var(--radius-pill);
  background: #d9c98f;
}
</style>
