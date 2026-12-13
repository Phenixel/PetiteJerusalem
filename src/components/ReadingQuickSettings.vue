<script setup lang="ts">
/**
 * The quick settings of a reading page, under the finger.
 *
 * A long press on the round button of the reading menu fans a few settings
 * out around it. Without lifting the finger, one slides to a setting and
 * lets go: it applies. Let go anywhere else, nothing changes. A short press
 * still opens the menu as before.
 *
 * It is a shortcut, not the only way: every setting it offers is also in the
 * menu's settings, which is where the keyboard and screen readers go.
 *
 * The parent gives the button to listen on (`anchor`) and the settings to
 * offer; this component owns the gesture and tells which one was chosen.
 */
import { computed, onBeforeUnmount, ref, watch } from "vue";
import AppIcon from "./icons/AppIcon.vue";
import type { IconName } from "./icons/registry";
import { haptic } from "../services/haptics";

export interface QuickSetting {
  id: string;
  /** What letting go here does, said in a few words. */
  label: string;
  /** An icon, or a short glyph ("Aa") when no icon says it better. */
  icon?: IconName;
  glyph?: string;
  /** Already on: the item is drawn filled. */
  on?: boolean;
  /** Nothing to do here right now (the largest size is reached). */
  disabled?: boolean;
}

const props = defineProps<{
  anchor: HTMLElement | null;
  settings: QuickSetting[];
  /** The button is doing something else right now (the menu is open). */
  disabled?: boolean;
}>();
const emit = defineEmits<{ (e: "pick", id: string): void }>();

/**
 * How long the fan's classes stay. Leaving, a little more than the fold of
 * the items (`--motion-exit-slow`, 240 ms), or the fan would be removed
 * before it has closed; entering, the items move by their own rule and
 * only need the first frame.
 */
const FAN_MS = { enter: 420, leave: 260 };
/** How long the finger stays before the fan opens. */
const HOLD_MS = 380;
/** A finger that moves more than this before then is scrolling, not holding. */
const SLOP = 10;
/** How far from the button's center the settings sit. */
const RADIUS = 92;
/** How close to a setting the finger must be to choose it. */
const REACH = 36;
/**
 * The name of a setting leans away from the button: a little for the one
 * level with it, more for the one above, never upright (it must stay easy
 * to read).
 */
const TILT_BASE = 14;
const TILT_SPAN = 44;

const open = ref(false);
/** The setting under the finger, or -1. */
const active = ref(-1);
/** The setting just let go on: it pops while the others fold back. */
const picked = ref(-1);
/** The button's center, and the side the fan opens on (-1: toward the left). */
const origin = ref({ x: 0, y: 0, side: -1 });

/** A quarter circle from the side of the button to straight above it. */
const places = computed(() => {
  const count = props.settings.length;
  return props.settings.map((_, index) => {
    const angle = count > 1 ? (index / (count - 1)) * (Math.PI / 2) : Math.PI / 4;
    return {
      x: Math.round(Math.cos(angle) * RADIUS) * origin.value.side,
      y: -Math.round(Math.sin(angle) * RADIUS),
      // Away from the button, so on the side the finger does not cover.
      tilt: Math.round(TILT_BASE + (angle / (Math.PI / 2)) * TILT_SPAN) * -origin.value.side,
    };
  });
});

let timer: ReturnType<typeof setTimeout> | undefined;
let start: { x: number; y: number; id: number } | null = null;
/** The click that ends a long press is not a press on the button. */
let swallowClick = false;

function show(): void {
  const el = props.anchor;
  if (!el || !start) return;
  const rect = el.getBoundingClientRect();
  // The icon's circle is at the end of the button (it may have grown around
  // a title): the fan opens around the finger's side of it.
  const x = Math.min(Math.max(start.x, rect.left + 22), rect.right - 22);
  const y = rect.top + rect.height / 2;
  origin.value = { x, y, side: x > window.innerWidth / 2 ? -1 : 1 };
  active.value = -1;
  picked.value = -1;
  open.value = true;
  swallowClick = true;
  haptic("press");
}

function hide(): void {
  clearTimeout(timer);
  start = null;
  open.value = false;
  active.value = -1;
}

function nearest(x: number, y: number): number {
  let best = -1;
  let bestDistance = REACH;
  places.value.forEach((place, index) => {
    if (props.settings[index]?.disabled) return;
    const distance = Math.hypot(x - origin.value.x - place.x, y - origin.value.y - place.y);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}

function onPointerDown(event: PointerEvent): void {
  if (props.disabled || !props.settings.length) return;
  if (event.pointerType === "mouse" && event.button !== 0) return;
  swallowClick = false;
  start = { x: event.clientX, y: event.clientY, id: event.pointerId };
  clearTimeout(timer);
  timer = setTimeout(show, HOLD_MS);
  // The moves keep coming here once the finger has left the button.
  props.anchor?.setPointerCapture?.(event.pointerId);
}

function onPointerMove(event: PointerEvent): void {
  if (!start || event.pointerId !== start.id) return;
  if (!open.value) {
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > SLOP) hide();
    return;
  }
  const index = nearest(event.clientX, event.clientY);
  if (index !== active.value) {
    active.value = index;
    if (index !== -1) haptic("tick");
  }
}

function onPointerUp(event: PointerEvent): void {
  if (!start || event.pointerId !== start.id) return;
  const chosen = open.value ? active.value : -1;
  const setting = props.settings[chosen];
  if (setting) {
    picked.value = chosen;
    haptic("done");
    emit("pick", setting.id);
  }
  hide();
}

function onPointerCancel(): void {
  hide();
}

function onClickCapture(event: MouseEvent): void {
  if (!swallowClick) return;
  swallowClick = false;
  const el = props.anchor;
  if (!el || !(event.target instanceof Node) || !el.contains(event.target)) return;
  event.preventDefault();
  event.stopPropagation();
}

/** The system's own long press (callout, context menu) stays out of the way. */
function onContextMenu(event: Event): void {
  event.preventDefault();
}

watch(
  () => props.anchor,
  (el, _, onCleanup) => {
    if (!el) return;
    // On the parent, in the capture phase: it runs before the button's own
    // click handler on every engine.
    const host = el.parentElement ?? el;
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointercancel", onPointerCancel);
    el.addEventListener("contextmenu", onContextMenu);
    host.addEventListener("click", onClickCapture, true);
    el.classList.add("quick-settings-anchor");
    onCleanup(() => {
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerCancel);
      el.removeEventListener("contextmenu", onContextMenu);
      host.removeEventListener("click", onClickCapture, true);
      el.classList.remove("quick-settings-anchor");
      hide();
    });
  },
  { immediate: true },
);
onBeforeUnmount(hide);
</script>

<template>
  <Teleport to="body">
    <Transition name="quick-settings" :duration="FAN_MS">
      <div
        v-if="open"
        class="quick-settings"
        :class="{ 'opens-right': origin.side === 1 }"
        aria-hidden="true"
        :style="{ '--qx': `${origin.x}px`, '--qy': `${origin.y}px` }"
      >
        <div class="quick-veil"></div>
        <span
          v-for="(setting, index) in settings"
          :key="setting.id"
          class="quick-item"
          :class="{
            'is-active': index === active,
            'is-on': setting.on,
            'is-disabled': setting.disabled,
            'is-picked': index === picked,
          }"
          :style="{
            '--x': `${places[index].x}px`,
            '--y': `${places[index].y}px`,
            '--tilt': `${places[index].tilt}deg`,
            '--d': `${index * 35}ms`,
          }"
        >
          <!-- Its name comes out from behind the icon the moment the finger
               is on it, leaning away from the button. -->
          <span class="quick-label">{{ setting.label }}</span>
          <span class="quick-disc">
            <AppIcon v-if="setting.icon" :name="setting.icon" :size="20" />
            <span v-else class="quick-glyph">{{ setting.glyph }}</span>
          </span>
        </span>
      </div>
    </Transition>
  </Teleport>
</template>

<style>
/* On the button itself: a held finger neither scrolls the page nor calls
   the system's own long press. */
.quick-settings-anchor {
  touch-action: none;
  -webkit-touch-callout: none;
  user-select: none;
}
</style>

<style scoped>
.quick-settings {
  position: fixed;
  inset: 0;
  z-index: 70;
  pointer-events: none;
}
.quick-veil {
  position: absolute;
  inset: 0;
  background-color: rgb(var(--veil-ink) / 0.28);
  transition: opacity var(--motion-mid) ease;
}

/* Each setting leaves the button's center and lands at its place with a
   bounce, one after the other. */
.quick-item {
  position: absolute;
  left: var(--qx);
  top: var(--qy);
  width: 3rem;
  height: 3rem;
  margin: -1.5rem 0 0 -1.5rem;
  transform: translate(var(--x), var(--y));
  transition:
    transform 380ms var(--ease-bounce) var(--d),
    opacity var(--motion-fast) ease var(--d);
}
.quick-item.is-active {
  z-index: 1;
}
.quick-disc {
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-pill);
  background-color: var(--color-surface);
  box-shadow: var(--shadow-pop);
  color: var(--color-text-primary);
  transition:
    transform 260ms var(--ease-bounce),
    background-color var(--motion-fast) ease,
    color var(--motion-fast) ease;
}
.quick-glyph {
  font-size: 0.9375rem;
  font-weight: 700;
  line-height: 1;
}
.is-on .quick-disc {
  color: var(--color-primary);
}
.is-disabled .quick-disc {
  opacity: 0.45;
}
/* Under the finger: it grows and takes the brand's fill. */
.is-active .quick-disc {
  transform: scale(1.22);
  background-color: var(--color-brand);
  color: var(--color-on-brand);
}

.quick-settings-enter-from .quick-item,
.quick-settings-leave-to .quick-item {
  transform: translate(0, 0) scale(0.3);
  opacity: 0;
}
/* Folding back is quicker, without the bounce, all together. */
.quick-settings-leave-active .quick-item {
  transition:
    transform var(--motion-exit-slow) var(--ease-exit),
    opacity var(--motion-exit-slow) var(--ease-exit);
}
/* The one let go on stays where it is and bursts. */
.quick-settings-leave-to .quick-item.is-picked {
  transform: translate(var(--x), var(--y)) scale(1.5);
}
.quick-settings-enter-from .quick-veil,
.quick-settings-leave-to .quick-veil {
  opacity: 0;
}

/* The name of a setting, behind its icon: it is held by the icon's center
   and leans away from the button (`--tilt`), so the finger, which comes
   from the button, never covers it. Tucked under the disc until the finger
   is on the setting, then out at once, with the small bounce. */
.quick-label {
  position: absolute;
  top: calc(50% - 1rem);
  right: 50%;
  display: flex;
  height: 2rem;
  align-items: center;
  padding-inline: 0.875rem;
  border-radius: var(--radius-pill);
  background-color: var(--color-surface);
  box-shadow: var(--shadow-pop);
  color: var(--color-text-primary);
  font-size: 0.875rem;
  font-weight: 600;
  white-space: nowrap;
  opacity: 0;
  transform-origin: 100% 50%;
  transform: rotate(var(--tilt)) translateX(-0.75rem) scale(0.85);
  transition:
    opacity var(--motion-exit-fast) ease,
    transform var(--motion-exit-mid) var(--ease-exit);
}
.is-active .quick-label {
  opacity: 1;
  transform: rotate(var(--tilt)) translateX(-2.5rem);
  transition:
    opacity var(--motion-fast) ease,
    transform var(--motion-mid) var(--ease-bounce);
}
/* The fan opened toward the right (the button is on the left): mirrored. */
.opens-right .quick-label {
  right: auto;
  left: 50%;
  transform-origin: 0 50%;
  transform: rotate(var(--tilt)) translateX(0.75rem) scale(0.85);
}
.opens-right .is-active .quick-label {
  transform: rotate(var(--tilt)) translateX(2.5rem);
}
.quick-settings-leave-active .quick-label {
  opacity: 0;
}

/* Lite mode: the settings are simply there, no bounce. */
:root.perf-lite .quick-item,
:root.perf-lite .quick-disc {
  transition: none !important;
}
@media (prefers-reduced-motion: reduce) {
  .quick-item,
  .quick-disc,
  .quick-label,
  .quick-veil {
    transition: none !important;
  }
}
</style>
