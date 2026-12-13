<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { TEXT_ROOM } from "../composables/useStudyWidth";

/**
 * The edge of a panel that stands next to the text, pulled to give it more
 * or less room: the commentaries' column (CommentaryPanel), the volet of the
 * study desk (StudyVolet). A strip of 14 px astride the edge, and a small
 * vertical line in its middle, like the handle of a sheet.
 *
 * With the keyboard, the left and right arrows move the edge, Home and End
 * take it to its limits. Two taps in a row restore the original width.
 *
 * It only says which width is wanted: the panel keeps it (useStudyWidth).
 * The panel must be its closest positioned ancestor.
 */
const props = defineProps<{
  /** The edge of the panel it stands on: the one on the text's side. */
  edge: "left" | "right";
  /** The narrowest the panel gets. */
  min: number;
  label: string;
  hint: string;
}>();

const emit = defineEmits<{
  (e: "preview", width: number): void;
  (e: "commit"): void;
  (e: "reset"): void;
}>();

const handle = ref<HTMLElement | null>(null);
const width = ref(0);
const max = ref(props.min);
let drag: { pointer: number; moved: boolean; grip: number } | null = null;
let lastTap = 0;
/** Two taps within this delay are one gesture. */
const DOUBLE_TAP_MS = 350;

/** The panel's two edges: the one that moves, the one that does not. */
function panelEdges(): { moving: number; still: number } {
  const panel = handle.value?.offsetParent ?? handle.value?.parentElement;
  const rect = panel?.getBoundingClientRect();
  if (!rect) return { moving: 0, still: 0 };
  return props.edge === "left"
    ? { moving: rect.left, still: rect.right }
    : { moving: rect.right, still: rect.left };
}

function measure(): void {
  const { moving, still } = panelEdges();
  width.value = Math.round(Math.abs(moving - still));
  // What the panel and the text share: the screen, less what stands beyond
  // the panel (the tabs' rail).
  const shared = props.edge === "left" ? still : window.innerWidth - still;
  max.value = Math.max(props.min, Math.round(shared - TEXT_ROOM));
}

function want(next: number): void {
  emit("preview", Math.min(max.value, Math.max(props.min, next)));
}

/** During the gesture, nothing glides and nothing gets selected (main.css). */
function setResizing(on: boolean): void {
  document.documentElement.classList.toggle("study-resizing", on);
}

function onStart(event: PointerEvent): void {
  if (event.button > 0) return;
  event.preventDefault();
  measure();
  // The edge stays where the finger took it, not under its middle.
  drag = {
    pointer: event.pointerId,
    moved: false,
    grip: panelEdges().moving - event.clientX,
  };
  (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  setResizing(true);
}

/** Under this distance, the finger that taps has not moved. */
const SLOP = 3;
function onMove(event: PointerEvent): void {
  if (!drag || event.pointerId !== drag.pointer) return;
  const { moving, still } = panelEdges();
  const edge = event.clientX + drag.grip;
  if (!drag.moved && Math.abs(edge - moving) < SLOP) return;
  drag.moved = true;
  want(props.edge === "left" ? still - edge : edge - still);
  measure();
}

function onEnd(event: PointerEvent): void {
  if (!drag || event.pointerId !== drag.pointer) return;
  const { moved } = drag;
  drag = null;
  setResizing(false);
  if (moved) {
    lastTap = 0;
    emit("commit");
    return;
  }
  if (event.type !== "pointerup") return;
  if (event.timeStamp - lastTap < DOUBLE_TAP_MS && lastTap > 0) {
    lastTap = 0;
    emit("reset");
    void nextTick(measure);
  } else {
    lastTap = event.timeStamp;
  }
}

function onKey(event: KeyboardEvent): void {
  const step = event.shiftKey ? 64 : 24;
  const wider = props.edge === "left" ? "ArrowLeft" : "ArrowRight";
  const narrower = props.edge === "left" ? "ArrowRight" : "ArrowLeft";
  measure();
  const next =
    event.key === wider
      ? width.value + step
      : event.key === narrower
        ? width.value - step
        : event.key === "Home"
          ? props.min
          : event.key === "End"
            ? max.value
            : null;
  if (next === null) return;
  event.preventDefault();
  want(next);
  emit("commit");
  void nextTick(measure);
}

onMounted(() => {
  measure();
  window.addEventListener("resize", measure);
});
onBeforeUnmount(() => {
  window.removeEventListener("resize", measure);
  setResizing(false);
});
</script>

<template>
  <div
    ref="handle"
    class="panel-resizer"
    :class="edge === 'left' ? 'on-left' : 'on-right'"
    role="separator"
    aria-orientation="vertical"
    tabindex="0"
    :aria-label="label"
    :title="hint"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :aria-valuenow="width"
    @pointerdown="onStart"
    @pointermove="onMove"
    @pointerup="onEnd"
    @pointercancel="onEnd"
    @keydown="onKey"
  >
    <span class="panel-resizer-grip" aria-hidden="true"></span>
  </div>
</template>

<style scoped>
.panel-resizer {
  position: absolute;
  top: 0;
  bottom: 0;
  z-index: 1;
  display: flex;
  width: 14px;
  align-items: center;
  justify-content: center;
  cursor: col-resize;
  touch-action: none;
}
.panel-resizer.on-left {
  left: -7px;
}
.panel-resizer.on-right {
  right: -7px;
}

/* Hovered, or reached with the keyboard, the edge takes the theme's color
   over its whole height. */
.panel-resizer::before {
  position: absolute;
  inset: var(--radius-xl) auto var(--radius-xl) 6px;
  width: 2px;
  border-radius: 999px;
  background-color: var(--color-primary);
  content: "";
  opacity: 0;
  transition: opacity 0.15s ease;
}
.panel-resizer:hover::before,
.panel-resizer:focus-visible::before,
:global(.study-resizing .panel-resizer::before) {
  opacity: 1;
}
.panel-resizer:focus-visible {
  outline: none;
}

.panel-resizer-grip {
  position: relative;
  width: 0.3rem;
  height: 2.25rem;
  border-radius: 999px;
  background-color: color-mix(in srgb, var(--color-text-primary) 18%, transparent);
}
</style>
