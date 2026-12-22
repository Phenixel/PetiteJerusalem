<script setup lang="ts">
/**
 * The one drawing of a short choice: two to four words side by side in a
 * shell, and a pill that slides under the one taken.
 *
 * It used to be drawn four ways (the tabs of a page, the inline segments of
 * the reading menu, a solid orange pair in Mon parcours, a scrolling row);
 * the same gesture now looks and moves the same everywhere (docs/design.md,
 * "One drawing for short choices").
 *
 * Two tones, for where it stands:
 *  - `brand`: the pill takes the theme's color. For the tabs at the head of
 *    a main page, which name where one is in the app.
 *  - `quiet` (default): a white pill, the label in the theme's ink. For a
 *    choice inside a page or a panel, which must not shout over the content.
 *
 * The pill slides from the choice left to the one taken, with a small
 * bounce on landing; it only moves when a choice was touched (a control
 * already set at page open does not animate). One light beat of the phone
 * answers the change. Reduced motion and lite mode place the pill at once.
 *
 * It is CONTROLLED: it shows `modelValue` and tells the choice touched; the
 * parent changes the value (or navigates, as PageTabs does).
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { prefersLessMotion } from "../composables/useMotion";
import { haptic } from "../services/haptics";

export interface SegmentOption {
  id: string;
  /** Already translated. */
  label: string;
  /** For screen readers, when the label is an abbreviation ("Aa"). */
  ariaLabel?: string;
  /** The tooltip of a mouse, when the label needs one. */
  title?: string;
}

const props = withDefaults(
  defineProps<{
    options: SegmentOption[];
    modelValue: string;
    /** What the group announces to screen readers. */
    label?: string;
    /** Or the id of the text that names it. */
    labelledby?: string;
    tone?: "quiet" | "brand";
    size?: "md" | "sm";
    /** Takes the whole width, every choice the same share of it. */
    block?: boolean;
    /**
     * Where the pill starts from at mount (an index), when the control that
     * was touched was another instance: the tabs of a page are one bar per
     * page. Null or absent: the pill is placed without moving.
     */
    slideFromIndex?: number | null;
  }>(),
  { tone: "quiet", size: "md", block: false, slideFromIndex: null },
);

const emit = defineEmits<{ (e: "update:modelValue", id: string): void }>();

const activeIndex = computed(() =>
  Math.max(
    0,
    props.options.findIndex((option) => option.id === props.modelValue),
  ),
);

function choose(option: SegmentOption): void {
  if (option.id === props.modelValue) return;
  haptic("tick");
  emit("update:modelValue", option.id);
}

// --- The pill, placed under the choice taken ---
// Until it is measured, the choice taken carries the fill itself: nothing
// blinks at first render.
const shell = ref<HTMLElement | null>(null);
// Kept by index: the array of a `ref` in a v-for does not promise the order.
const buttons: (HTMLButtonElement | null)[] = [];
function setButton(el: unknown, index: number): void {
  buttons[index] = el instanceof HTMLButtonElement ? el : null;
}
const pill = ref<{ x: number; w: number } | null>(null);
const sliding = ref(false);
// From a touch to the frame the slide starts. A choice whose label widens
// when taken (the reading mode on a phone) resizes the shell in between:
// the pill must not be placed then, it would be at its end before it moved.
let slideStarting = false;

function measure(index: number): { x: number; w: number } | null {
  const button = buttons[index];
  return button ? { x: button.offsetLeft, w: button.offsetWidth } : null;
}

function place(): void {
  slideStarting = false;
  sliding.value = false;
  pill.value = measure(activeIndex.value);
}

function slideFrom(from: number): void {
  const start = measure(from);
  if (!start || prefersLessMotion()) return place();
  sliding.value = false;
  slideStarting = true;
  pill.value = start;
  // Two frames: the first sets the pill at its start, the second launches
  // the transition toward the choice taken.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      slideStarting = false;
      sliding.value = true;
      pill.value = measure(activeIndex.value);
    }),
  );
}

const pillStyle = computed(() =>
  pill.value ? { width: `${pill.value.w}px`, transform: `translateX(${pill.value.x}px)` } : {},
);

let resizeObserver: ResizeObserver | null = null;
onMounted(async () => {
  await nextTick();
  const from = props.slideFromIndex;
  if (from !== null && from !== activeIndex.value) slideFrom(from);
  else place();
  // Fonts arrive after the first render, the language may change: the pill
  // follows the width of the choices, without moving. Only when the width
  // changes: the observer also fires once as soon as it observes, in the
  // very frame the slide starts, and placing the pill then put it at its
  // end before it had moved.
  if (typeof ResizeObserver !== "undefined" && shell.value) {
    const target = shell.value;
    let width = target.offsetWidth;
    resizeObserver = new ResizeObserver(() => {
      if (target.offsetWidth === width) return;
      width = target.offsetWidth;
      if (!slideStarting) place();
    });
    resizeObserver.observe(target);
  }
});
onUnmounted(() => resizeObserver?.disconnect());

watch(activeIndex, (index, previous) => {
  if (previous !== undefined && previous !== index) slideFrom(previous);
});
// A choice added, removed or renamed: the pill is placed again, at rest.
watch(
  () => props.options.map((option) => option.label).join("\u0000"),
  () => void nextTick(place),
);

/** The arrows go from one choice to its neighbor, in the reading direction. */
function onKeydown(event: KeyboardEvent, index: number): void {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  const rtl = shell.value ? getComputedStyle(shell.value).direction === "rtl" : false;
  const forward = (event.key === "ArrowRight") !== rtl;
  const next = index + (forward ? 1 : -1);
  const button = buttons[next];
  if (!button) return;
  event.preventDefault();
  button.focus();
}
</script>

<template>
  <div
    ref="shell"
    class="segmented-control"
    :class="[`is-${tone}`, `is-${size}`, { 'is-block': block }]"
    role="group"
    :aria-label="label"
    :aria-labelledby="labelledby"
  >
    <!-- The pill's track: it clips the bounce at the shell's edge, so the
         pill presses against it instead of leaving the shell. -->
    <span class="segmented-track" aria-hidden="true">
      <span
        v-if="pill"
        class="segmented-pill"
        :class="{ 'is-sliding': sliding }"
        :style="pillStyle"
      ></span>
    </span>
    <button
      v-for="(option, index) in options"
      :key="option.id"
      :ref="(el) => setButton(el, index)"
      type="button"
      class="segmented-option"
      :class="{ 'is-on': modelValue === option.id, 'is-unmeasured': !pill }"
      :aria-pressed="modelValue === option.id"
      :aria-label="option.ariaLabel"
      :title="option.title"
      @click="choose(option)"
      @keydown="onKeydown($event, index)"
    >
      <!-- A choice that is more than a word (an icon, a tag) draws itself. -->
      <slot name="option" :option="option" :on="modelValue === option.id">
        {{ option.label }}
      </slot>
    </button>
  </div>
</template>

<style scoped>
.segmented-control {
  position: relative;
  display: inline-flex;
  max-width: 100%;
  padding: 2px;
  border-radius: var(--radius-btn);
  background-color: color-mix(in srgb, var(--color-text-primary) 6%, transparent);
}
.segmented-control.is-block {
  display: flex;
  width: 100%;
}
.segmented-track {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: inherit;
  pointer-events: none;
}
.segmented-pill {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 0;
  border-radius: var(--radius-segment);
  background-color: var(--color-surface);
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.08);
}
/* It slides to the choice taken, stretching to its width, and lands with a
   small bounce; it only moves when a choice was touched. */
.segmented-pill.is-sliding {
  transition:
    transform var(--motion-slow) var(--ease-bounce),
    width var(--motion-slow) var(--ease-bounce);
}
.segmented-option {
  position: relative;
  min-width: 0;
  padding: 0.5rem 1rem;
  border-radius: var(--radius-segment);
  color: var(--color-text-secondary);
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1.25rem;
  white-space: nowrap;
  transition: color var(--motion-mid) ease;
}
/* 44 px under the finger, whatever the height of the pill. */
.segmented-option::before {
  position: absolute;
  inset-block: min(0px, calc(50% - 22px));
  inset-inline: 0;
  content: "";
}
.is-sm .segmented-option {
  padding: 0.375rem 0.75rem;
}
.is-block .segmented-option {
  flex: 1 1 0;
  overflow: hidden;
  padding-inline: 0.5rem;
  text-overflow: ellipsis;
}
/* The shared focus ring (main.css), closer: the shell is 2 px away. */
.segmented-option:focus-visible {
  outline-offset: 1px;
}
.segmented-option.is-on {
  color: var(--color-primary);
}
.segmented-option.is-on.is-unmeasured {
  background-color: var(--color-surface);
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.08);
}

/* The theme's tone: the pill is filled with the brand's color. */
.is-brand .segmented-pill,
.is-brand .segmented-option.is-on.is-unmeasured {
  background-color: var(--color-brand);
}
.is-brand .segmented-option.is-on {
  color: var(--color-on-brand);
}

:root.perf-lite .segmented-pill.is-sliding {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .segmented-pill.is-sliding,
  .segmented-option {
    transition: none;
  }
}
</style>
