<script setup lang="ts">
/**
 * Native app: the window the times (and their calendar) come in when they
 * are opened from a page other than home (router/pageSheet.ts).
 *
 * It grows out of the round button of the tab bar and stops short of the
 * screen's edges: the page it was opened from stays in view around it, under
 * a veil. The round button (now a cross), the veil, the back gesture, Escape
 * or a pull down close it; closing it folds it back into the button.
 *
 * The page underneath is not left: App.vue keeps it, and this window draws
 * the route of the address bar. The tab bar stays above, and usable.
 */
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { RouterView, useRouter, type RouteLocationNormalizedLoaded } from "vue-router";
import { useI18n } from "vue-i18n";
import RouteScope from "./RouteScope";
import { closePageSheet, isOverlayPath, pageSheetUnder } from "../router/pageSheet";
import { dropRevealOrigin } from "../composables/useRevealOrigin";
import { useSheetPull } from "../composables/useSheetPull";
import { analyticsService } from "../services/analyticsService";

const { t } = useI18n();
const router = useRouter();

const open = computed(() => pageSheetUnder.value !== null);

// What the window shows: the address bar's route while it is the times' or
// the calendar's. Kept while the window closes: the address is already the
// page's underneath, and that page must not be drawn a second time in here.
const shown = shallowRef<RouteLocationNormalizedLoaded>(router.currentRoute.value);
watch(
  router.currentRoute,
  (current) => {
    if (isOverlayPath(current.path)) shown.value = current;
  },
  { immediate: true },
);

const panel = ref<HTMLElement | null>(null);
const veil = ref<HTMLElement | null>(null);

// One tab to the other (times, calendar): the new one starts at its top.
watch(
  () => shown.value.path,
  () => void nextTick(() => panel.value?.scrollTo({ top: 0 })),
);

/** Closed by the finger: it keeps going down instead of folding into the button. */
const pulled = ref(false);
function close(source: string): void {
  if (!open.value) return;
  analyticsService.capture("zmanim_closed", { source });
  closePageSheet(router);
}
const { held, dragging, reset } = useSheetPull({
  panel,
  veil: () => veil.value,
  scroller: () => panel.value,
  onClose: () => {
    pulled.value = true;
    close("pull");
  },
});

/**
 * Where the round button is, seen from the window: the circle it grows out
 * of and folds back into. Without the button on screen (the tab bar hidden),
 * the window slides like a sheet.
 */
const fromButton = ref(false);
function aimAtButton(el: Element): void {
  const sheet = el.querySelector<HTMLElement>(".page-sheet-panel");
  const rect = document.querySelector(".zmanim-fab")?.getBoundingClientRect();
  fromButton.value = Boolean(sheet && rect && rect.width > 0);
  if (!sheet || !rect || !fromButton.value) return;
  const box = sheet.getBoundingClientRect();
  const x = rect.left + rect.width / 2 - box.left;
  const y = rect.top + rect.height / 2 - box.top;
  // Just enough to uncover the farthest corner: a circle sized for the whole
  // screen would have filled the window within two frames.
  const reach = Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y));
  sheet.style.setProperty("--fab-x", `${x}px`);
  sheet.style.setProperty("--fab-y", `${y}px`);
  sheet.style.setProperty("--fab-r", `${rect.width / 2}px`);
  sheet.style.setProperty("--fab-reach", `${Math.ceil(reach)}px`);
}

function onBeforeEnter(): void {
  // The page inside would unveil itself in a circle too (ZmanimPage): here
  // the window does it, once.
  dropRevealOrigin();
  pulled.value = false;
  reset();
}

/**
 * Escape closes the sheet, unless something above it has taken the key: a
 * window opened from the page inside (AppModal, a menu) closes itself and
 * marks the event as handled, and the sheet stays.
 */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape" && open.value && !event.defaultPrevented) close("escape");
}
watch(
  open,
  (isOpen) => {
    if (typeof window === "undefined") return;
    if (isOpen) window.addEventListener("keydown", onKeydown);
    else window.removeEventListener("keydown", onKeydown);
  },
  { immediate: true },
);
onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));

/**
 * How long the window's classes stay: the longest of what moves, written in
 * the style below. In, the circle that grows out of the button
 * (`page-sheet-grow`, 420 ms); out, `--motion-exit-slow` (240 ms).
 */
const SHEET_MS = { enter: 420, leave: 240 };
</script>

<template>
  <Transition
    name="page-sheet"
    :duration="SHEET_MS"
    @before-enter="onBeforeEnter"
    @enter="aimAtButton"
    @before-leave="aimAtButton"
  >
    <div
      v-if="open"
      class="page-sheet"
      :class="{
        'is-from-button': fromButton,
        'is-pulled': pulled,
        'sheet-held': held,
        'sheet-dragging': dragging,
      }"
    >
      <div ref="veil" class="page-sheet-veil" aria-hidden="true" @click="close('veil')"></div>
      <section ref="panel" class="page-sheet-panel" role="dialog" :aria-label="t('zmanim.title')">
        <div class="page-sheet-grip" aria-hidden="true"></div>
        <RouteScope :route="shown">
          <RouterView :route="shown" />
        </RouteScope>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
/* Above what a page keeps fixed on screen (the reader's bars and panels, up
   to 46), under the tab bar (50): the round button stays in reach. */
.page-sheet-veil {
  position: fixed;
  inset: 0;
  z-index: 47;
  background-color: rgb(var(--veil-ink) / calc(0.38 * var(--sheet-veil, 1)));
  transition: background-color var(--motion-slow) var(--ease-sheet);
}
.page-sheet-panel {
  position: fixed;
  z-index: 48;
  top: calc(var(--safe-top) + 1.75rem);
  bottom: calc(var(--tab-bar-height) + var(--safe-bottom) + 0.625rem);
  /* Centered in what the side rail leaves, where there is one: over the
     text and the volet of the study desk alike. */
  --sheet-gutter: max(0.5rem, calc((100% - var(--rail-left) - var(--rail-right) - 40rem) / 2));
  left: calc(var(--rail-left) + var(--sheet-gutter));
  right: calc(var(--rail-right) + var(--sheet-gutter));
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  /* The scroll stops at the window's edge: the page behind does not leave
     with the gesture. Vertical only, as for the other windows. */
  overscroll-behavior-y: contain;
  border-radius: var(--radius-3xl);
  /* The page's own background: the window is a page, laid over another. */
  background-color: var(--color-page);
  box-shadow: var(--shadow-pop);
}
.page-sheet-grip {
  flex: none;
  width: 2.5rem;
  height: 0.25rem;
  margin: 0.625rem auto 0;
  border-radius: var(--radius-pill);
  background-color: var(--color-line-strong);
}

/* Pulled down: the window sits where the finger holds it, the veil clearing
   with it (useSheetPull). No transform at rest. */
.sheet-held .page-sheet-panel {
  transform: translateY(var(--sheet-drag, 0px));
  transition: transform var(--motion-slow) var(--ease-sheet);
}
.sheet-dragging .page-sheet-panel,
.sheet-dragging .page-sheet-veil {
  transition: none;
}

/* The veil comes and goes with the window. */
.page-sheet-enter-from .page-sheet-veil,
.page-sheet-leave-to .page-sheet-veil {
  background-color: rgb(var(--veil-ink) / 0);
}
.page-sheet-leave-active .page-sheet-veil {
  transition-duration: var(--motion-exit-slow);
  transition-timing-function: var(--ease-exit);
}
.page-sheet-leave-active {
  pointer-events: none;
}

/* Out of the round button, and back into it. */
.page-sheet-enter-active.is-from-button .page-sheet-panel {
  /* 420 ms: `SHEET_MS.enter` in the script. */
  animation: page-sheet-grow 420ms var(--ease-sheet) backwards;
}
.page-sheet-leave-active.is-from-button:not(.is-pulled) .page-sheet-panel {
  animation: page-sheet-fold var(--motion-exit-slow) var(--ease-exit) forwards;
}
@keyframes page-sheet-grow {
  from {
    clip-path: circle(var(--fab-r) at var(--fab-x) var(--fab-y));
    opacity: 0.4;
  }
  to {
    clip-path: circle(var(--fab-reach) at var(--fab-x) var(--fab-y));
    opacity: 1;
  }
}
@keyframes page-sheet-fold {
  from {
    clip-path: circle(var(--fab-reach) at var(--fab-x) var(--fab-y));
  }
  to {
    clip-path: circle(var(--fab-r) at var(--fab-x) var(--fab-y));
    opacity: 0.3;
  }
}

/* Without the button on screen, or let go by the finger: a sheet's way,
   from below and back down (from where the finger left it). */
.page-sheet-enter-active:not(.is-from-button) .page-sheet-panel,
.page-sheet-leave-active:not(.is-from-button) .page-sheet-panel,
.page-sheet-leave-active.is-pulled .page-sheet-panel {
  transition: transform var(--motion-slow) var(--ease-sheet);
}
.page-sheet-leave-active:not(.is-from-button) .page-sheet-panel,
.page-sheet-leave-active.is-pulled .page-sheet-panel {
  transition-duration: var(--motion-exit-slow);
  transition-timing-function: var(--ease-exit);
}
.page-sheet-enter-from:not(.is-from-button) .page-sheet-panel,
.page-sheet-leave-to:not(.is-from-button) .page-sheet-panel,
.page-sheet-leave-to.is-pulled .page-sheet-panel {
  transform: translateY(calc(100vh + var(--sheet-drag, 0px)));
}

/* Lite mode keeps it, like a bottom sheet's motion: it says where the window
   comes from. Reduced motion is the system's request: the window is there. */
@media (prefers-reduced-motion: reduce) {
  .page-sheet-panel,
  .page-sheet-veil {
    animation: none !important;
    transition: none !important;
  }
}
</style>
