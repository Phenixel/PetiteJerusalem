<script setup lang="ts" generic="K extends string">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { axisOf, type ChartPoint } from "../../services/adminStats";
import { formatCount } from "../../services/adminFormat";

/**
 * A chart over time of the back office: stacked columns (amounts that add
 * up, downloads by week) or lines (levels that do not, people by day). One
 * axis, a legend, a readout under the pointer or the arrow keys, and the same
 * figures as a table for whoever cannot read the drawing.
 */
const props = defineProps<{
  kind: "columns" | "lines";
  points: ChartPoint<K>[];
  /** In drawing order; the color is a CSS value and follows the series. */
  series: { id: K; label: string; color: string }[];
  /** The name of a point in the readout and the table (« Semaine du 7 déc. »). */
  pointLabel: (day: string) => string;
  /** The short name of a point, under the axis (« 7 déc. »). */
  tickLabel: (day: string) => string;
  /** What the chart shows, for screen readers. */
  label: string;
}>();

const { t } = useI18n();

const HEIGHT = 220;
const PAD = { top: 10, right: 8, bottom: 24, left: 34 };

const frame = ref<HTMLElement | null>(null);
const width = ref(640);
let observer: ResizeObserver | null = null;
onMounted(() => {
  if (!frame.value) return;
  width.value = frame.value.clientWidth || width.value;
  if (typeof ResizeObserver === "undefined") return;
  observer = new ResizeObserver(([entry]) => {
    const next = Math.round(entry.contentRect.width);
    if (next > 0 && next !== width.value) requestAnimationFrame(() => (width.value = next));
  });
  observer.observe(frame.value);
});
onBeforeUnmount(() => observer?.disconnect());

const plotWidth = computed(() => Math.max(1, width.value - PAD.left - PAD.right));
const plotHeight = HEIGHT - PAD.top - PAD.bottom;
const total = (point: ChartPoint<K>) => props.series.reduce((n, s) => n + point.values[s.id], 0);

const axis = computed(() =>
  axisOf(
    Math.max(
      0,
      ...props.points.map((point) =>
        props.kind === "columns"
          ? total(point)
          : Math.max(...props.series.map((s) => point.values[s.id])),
      ),
    ),
  ),
);
const gridlines = computed(() => {
  const { top, step } = axis.value;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
});

const y = (value: number) => PAD.top + plotHeight * (1 - value / axis.value.top);
const band = computed(() => plotWidth.value / Math.max(1, props.points.length));
/** The middle of a point's band: a column stands on it, a line goes through it. */
const x = (index: number) => PAD.left + band.value * (index + 0.5);

const GAP = 2;
const columnWidth = computed(() => Math.max(1, Math.min(24, band.value - GAP)));

/** The stacked segments of a column, bottom up; only the top one is rounded. */
const columns = computed(() =>
  props.points.map((point, index) => {
    const parts = props.series.filter((s) => point.values[s.id] > 0);
    let base = 0;
    return parts.map((s, i) => {
      const from = y(base) - (i > 0 ? GAP : 0);
      base += point.values[s.id];
      const to = Math.min(y(base), from - 1);
      const left = x(index) - columnWidth.value / 2;
      const right = left + columnWidth.value;
      const r = i === parts.length - 1 ? Math.min(4, columnWidth.value / 2, from - to) : 0;
      return {
        id: s.id,
        color: s.color,
        path: `M${left},${from}V${to + r}Q${left},${to} ${left + r},${to}H${right - r}Q${right},${to} ${right},${to + r}V${from}Z`,
      };
    });
  }),
);
const lines = computed(() =>
  props.series.map((s) => ({
    ...s,
    points: props.points.map((point, i) => `${x(i)},${y(point.values[s.id])}`).join(" "),
  })),
);

const anchorOf = (index: number) => {
  if (index === 0) return "start";
  return x(index) > width.value - 28 ? "end" : "middle";
};
/**
 * As many names under the axis as fit without touching; the first and the
 * last lean inwards so that neither is cut by the edge.
 */
const ticks = computed(() => {
  const every = Math.max(1, Math.ceil(props.points.length / Math.max(2, plotWidth.value / 80)));
  return props.points
    .map((point, index) => ({ day: point.day, index }))
    .filter(({ index }) => index % every === 0)
    .map((tick) => ({ ...tick, anchor: anchorOf(tick.index) }));
});

const active = ref<number | null>(null);
function point(event: PointerEvent) {
  const box = (event.currentTarget as SVGElement).getBoundingClientRect();
  const index = Math.floor((event.clientX - box.left - PAD.left) / band.value);
  active.value = Math.min(props.points.length - 1, Math.max(0, index));
}
function step(by: number) {
  const last = props.points.length - 1;
  active.value = Math.min(last, Math.max(0, (active.value ?? last + (by < 0 ? 1 : 0)) + by));
}
const activePoint = computed(() =>
  active.value === null ? null : (props.points[active.value] ?? null),
);
/** The readout stays inside the frame: it flips to the left past the middle. */
const readoutStyle = computed(() => {
  if (active.value === null) return {};
  const at = x(active.value);
  return at > width.value / 2 ? { right: `${width.value - at + 10}px` } : { left: `${at + 10}px` };
});
</script>

<template>
  <!-- The drawing reads left to right, like the dates and the figures it holds. -->
  <figure dir="ltr">
    <figcaption class="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-text-secondary">
      <span v-for="s in series" :key="s.id" class="inline-flex items-center gap-1.5">
        <span
          class="inline-block w-3 rounded-sm"
          :class="kind === 'columns' ? 'h-3' : 'h-0.5'"
          :style="{ backgroundColor: s.color }"
        ></span>
        {{ s.label }}
      </span>
    </figcaption>

    <div ref="frame" class="relative">
      <svg
        :width="width"
        :height="HEIGHT"
        class="block max-w-full touch-pan-y"
        role="img"
        tabindex="0"
        :aria-label="label"
        @pointermove="point"
        @pointerdown="point"
        @pointerleave="active = null"
        @blur="active = null"
        @keydown.left.prevent="step(-1)"
        @keydown.right.prevent="step(1)"
        @keydown.esc="active = null"
      >
        <g v-for="value in gridlines" :key="value">
          <line
            :x1="PAD.left"
            :x2="width - PAD.right"
            :y1="y(value)"
            :y2="y(value)"
            stroke="var(--color-line)"
          />
          <text
            :x="PAD.left - 6"
            :y="y(value) + 4"
            text-anchor="end"
            class="fill-text-secondary text-[11px] tabular-nums"
          >
            {{ formatCount(value) }}
          </text>
        </g>
        <text
          v-for="tick in ticks"
          :key="tick.day"
          :x="x(tick.index)"
          :y="HEIGHT - 6"
          :text-anchor="tick.anchor"
          class="fill-text-secondary text-[11px]"
        >
          {{ tickLabel(tick.day) }}
        </text>

        <line
          v-if="active !== null && kind === 'lines'"
          :x1="x(active)"
          :x2="x(active)"
          :y1="PAD.top"
          :y2="PAD.top + plotHeight"
          stroke="var(--color-line-strong)"
        />

        <template v-if="kind === 'columns'">
          <g
            v-for="(parts, index) in columns"
            :key="points[index].day"
            :opacity="active === null || active === index ? 1 : 0.55"
          >
            <path v-for="part in parts" :key="part.id" :d="part.path" :fill="part.color" />
          </g>
        </template>
        <template v-else>
          <polyline
            v-for="line in lines"
            :key="line.id"
            :points="line.points"
            fill="none"
            :stroke="line.color"
            stroke-width="2"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          <template v-if="activePoint && active !== null">
            <circle
              v-for="s in series"
              :key="s.id"
              :cx="x(active)"
              :cy="y(activePoint.values[s.id])"
              r="4"
              :fill="s.color"
              stroke="var(--color-surface)"
              stroke-width="2"
            />
          </template>
        </template>
      </svg>

      <div
        v-if="activePoint"
        class="pointer-events-none absolute top-2 z-10 rounded-control bg-surface px-3 py-2 text-sm shadow-pop"
        :style="readoutStyle"
        role="status"
      >
        <p class="mb-1 whitespace-nowrap text-xs text-text-secondary">
          {{ pointLabel(activePoint.day) }}
        </p>
        <p v-for="s in series" :key="s.id" class="flex items-center gap-2 whitespace-nowrap">
          <span class="h-0.5 w-3" :style="{ backgroundColor: s.color }"></span>
          <strong class="tabular-nums text-text-primary">
            {{ formatCount(activePoint.values[s.id]) }}
          </strong>
          <span class="text-text-secondary">{{ s.label }}</span>
        </p>
      </div>
    </div>

    <details class="mt-2 text-sm">
      <summary class="cursor-pointer text-text-secondary hover:text-text-primary">
        {{ t("admin.stats.asTable") }}
      </summary>
      <div class="mt-2 max-h-64 overflow-auto">
        <table class="w-full text-left tabular-nums">
          <thead class="text-text-secondary">
            <tr>
              <th class="py-1 pr-3 font-semibold">{{ t("admin.stats.date") }}</th>
              <th v-for="s in series" :key="s.id" class="py-1 pr-3 text-right font-semibold">
                {{ s.label }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in [...points].reverse()" :key="row.day" class="border-t border-line">
              <td class="py-1 pr-3">{{ pointLabel(row.day) }}</td>
              <td v-for="s in series" :key="s.id" class="py-1 pr-3 text-right">
                {{ formatCount(row.values[s.id]) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </figure>
</template>
