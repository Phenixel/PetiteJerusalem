<script setup lang="ts">
/**
 * The books set on a wheel, seen by their spines, that one turns: the one in
 * front is level and at full size, the others follow a circle that is guessed
 * and never drawn (services/bookWheel.ts places them).
 *
 * The scrolling is the browser's own, with its inertia, its wheel and its
 * snapping: an empty rail is what scrolls, one notch per book, and the books
 * stand still in front of it (`sticky`) and are placed again at each frame.
 * They never lag behind a page that has already moved, and no library is
 * needed to drive them.
 *
 * The bindings are the library shelf's (config/bindings.ts): the same book,
 * turned to its spine, with the ribbon of its bookmark coming out of it.
 *
 * The book in front answers the hand like a row of a list (useSwipe): pulled
 * out of the wheel to one side or the other, it is taken away (`remove`);
 * held, it opens a little on its verse (`preview`). The keyboard has both:
 * Delete takes the focused book away, the context menu key opens it. Each
 * book that comes to the front ticks under the finger, like a notch.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { RouteLocationRaw } from "vue-router";
import { useI18n } from "vue-i18n";
import { bindingOf } from "../config/bindings";
import { prefersLessMotion, prefersReducedMotion } from "../composables/useMotion";
import { MARK_SWIPE_THRESHOLD, swipeCue, useSwipe } from "../composables/useSwipe";
import { bookTouched } from "../router/bookOpening";
import { haptic } from "../services/haptics";
import AppIcon from "./icons/AppIcon.vue";
import {
  bookAt,
  wayTo,
  wheelLoops,
  wheelPlaces,
  wheelSize,
  type WheelSize,
} from "../services/bookWheel";

export interface WheelBook {
  id: string;
  to: RouteLocationRaw;
  /** The title written on the spine. */
  title: string;
  /** The shelf it comes from (« Talmud »), at the foot of the spine. */
  shelf: string;
  corpus: string;
  ariaLabel: string;
}

const props = defineProps<{
  books: WheelBook[];
  /** The book to start on: the one just closed, on the way back. */
  startId?: string | null;
}>();

const { t } = useI18n();

const emit = defineEmits<{
  /** The book in the middle has changed. */
  focus: [index: number];
  open: [index: number];
  /** The book was pulled out of the wheel (or Delete was pressed on it). */
  remove: [index: number];
  /** The book was held (or its context menu asked for): a look at its verse. */
  preview: [index: number];
}>();

/** The turn of the wheel on arrival: the length of `--motion-spring`. */
const ARRIVAL_MS = 560;
/** Where that turn starts from, in radians. */
const ARRIVAL_TURN = 0.8;

const scroller = ref<HTMLElement | null>(null);
const spines: HTMLElement[] = [];
function setSpine(index: number, el: unknown): void {
  const link = (el as { $el?: unknown } | null)?.$el ?? el;
  if (link instanceof HTMLElement) spines[index] = link;
}

/** The sizes follow the room there is: a phone, a tablet, a wide window. */
const size = ref<WheelSize & { step: number }>({ ...wheelSize(375, 600), step: 66 });
/**
 * The notches of the rail. A wheel that closes on itself has the same books
 * again and again on both sides of the start: enough turns for no one to reach
 * the end of the rail.
 */
const TURNS_NOTCHES = 240;
const turns = computed(() => {
  const count = props.books.length;
  return wheelLoops(count) ? 2 * Math.ceil(TURNS_NOTCHES / count / 2) + 1 : 1;
});
const notches = computed(() => props.books.length * turns.value);
/** The notch of the first book, in the middle of the rail. */
const firstNotch = computed(() => ((turns.value - 1) / 2) * props.books.length);

/** The hub is on the side where the reading starts. */
let side = 1;
function measure(): void {
  const el = scroller.value;
  if (!el) return;
  const fitted = wheelSize(el.clientWidth, el.clientHeight);
  // One notch is about a book's thickness: the wheel turns under the finger.
  size.value = { ...fitted, step: Math.round(Math.max(56, fitted.height * 0.95)) };
  side = getComputedStyle(el).direction === "rtl" ? -1 : 1;
}

/** The title fills its compartment without leaving it; two lines at worst. */
function titleSize(book: WheelBook): number {
  // The middle compartment (66 %), without its margins nor its bands.
  const room = size.value.width * 0.66 - 32;
  const oneLine = room / (book.title.length * 0.56);
  return Math.round(
    Math.max(size.value.height * 0.19, Math.min(size.value.height * 0.31, oneLine)),
  );
}

let frame = 0;
let arrivedAt = 0;
/** The notch the scrolling is at, and the book it puts in front. */
let notch = 0;
let focused = -1;

/** What is left of the turn of the arrival, from 1 to 0. */
function arrival(): number {
  if (!arrivedAt) return 0;
  const t = Math.min(1, (performance.now() - arrivedAt) / ARRIVAL_MS);
  if (t === 1) arrivedAt = 0;
  return (1 - t) ** 4;
}

function layOut(): void {
  frame = 0;
  const el = scroller.value;
  if (!el || props.books.length === 0) return;
  const count = props.books.length;
  const scrolled = Math.min(notches.value - 1, Math.max(0, el.scrollTop / size.value.step));
  notch = Math.round(scrolled);
  // Less motion: the wheel does not roll, it goes from one book to the next.
  const position = prefersReducedMotion() ? notch : scrolled;
  const left = arrival();
  const places = wheelPlaces(count, position, size.value, left * ARRIVAL_TURN);
  places.forEach(({ x, y, angle, scale, opacity }, index) => {
    const spine = spines[index];
    if (!spine) return;
    const shown = opacity > 0.01;
    spine.style.visibility = shown ? "" : "hidden";
    if (!shown) return;
    spine.style.transform = `translate(-50%, -50%) translate(${(x * side).toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(angle * side).toFixed(4)}rad) scale(${scale.toFixed(4)})`;
    spine.style.opacity = (opacity * (1 - left)).toFixed(3);
    spine.style.zIndex = String(1000 - Math.round(Math.abs(wayTo(index, position, count)) * 2));
  });
  const book = bookAt(notch, count);
  if (book !== focused) {
    // A book that comes to the front ticks, as a notch would; not the first
    // one, placed by the page itself.
    if (focused !== -1) haptic("tick");
    focused = book;
    emit("focus", book);
  }
  if (arrivedAt) schedule();
}

function schedule(): void {
  if (!frame) frame = requestAnimationFrame(layOut);
}

function goTo(target: number, smooth = true): void {
  scroller.value?.scrollTo({
    top: Math.min(notches.value - 1, Math.max(0, target)) * size.value.step,
    behavior: smooth && !prefersReducedMotion() ? "smooth" : "auto",
  });
}
/** The nearest notch that puts this book in front. */
const notchOf = (index: number): number => notch + wayTo(index, notch, props.books.length);

const KEYS: Record<string, () => number> = {
  ArrowDown: () => notch + 1,
  ArrowUp: () => notch - 1,
  Home: () => notchOf(0),
  End: () => notchOf(props.books.length - 1),
};
function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Delete" || event.key === "Backspace") {
    const index = spines.indexOf(event.target as HTMLElement);
    if (index === -1) return;
    event.preventDefault();
    // The keyboard goes to the book that takes its place.
    refocus = true;
    emit("remove", index);
    return;
  }
  const target = KEYS[event.key];
  if (!target || event.metaKey || event.ctrlKey || event.altKey) return;
  event.preventDefault();
  goTo(target());
}

/** The keyboard walks from book to book: the wheel follows. */
function onFocus(event: FocusEvent, index: number): void {
  if ((event.target as HTMLElement).matches(":focus-visible")) goTo(notchOf(index));
}

// --- The hand on the book in front: pulled out, or held ---

/** The book the gesture started on: only the one in front moves. */
const gestureIndex = ref<number | null>(null);
/** The book let go past the threshold, on its way out, and to which side. */
const leaving = ref<{ index: number; side: 1 | -1 } | null>(null);
/** How long a book takes to leave the wheel before it is gone. */
const LEAVE_MS = 220;
let leaveTimer: ReturnType<typeof setTimeout> | undefined;
/** Delete was pressed on a book: the keyboard follows to the next one. */
let refocus = false;

const swipe = useSwipe({
  x: true,
  threshold: MARK_SWIPE_THRESHOLD,
  onSwipe(direction) {
    const index = gestureIndex.value;
    if (index === null || (direction !== "left" && direction !== "right")) return;
    haptic("undo");
    if (prefersReducedMotion()) {
      emit("remove", index);
      return;
    }
    leaving.value = { index, side: direction === "right" ? 1 : -1 };
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => {
      leaving.value = null;
      emit("remove", index);
    }, LEAVE_MS);
  },
  onLongPress() {
    const index = gestureIndex.value;
    if (index === null) return;
    haptic("press");
    emit("preview", index);
  },
});

function onSpinePointerdown(event: PointerEvent, index: number): void {
  // The books on the sides lean: they open when touched, nothing more.
  if (index !== focused || leaving.value) return;
  gestureIndex.value = index;
  swipe.listeners.onPointerdown(event);
}

/** How far the book in front follows the finger, while it is pulled. */
const pulled = computed(() =>
  gestureIndex.value !== null && swipe.dragging.value && swipe.axis.value === "x"
    ? swipe.dx.value
    : 0,
);
/** What letting go will do, said where the book leaves its place. */
const cue = computed(() => swipeCue(Math.abs(pulled.value)));
watch(
  () => cue.value?.armed ?? false,
  (armed) => {
    if (armed) haptic("tick");
  },
);

/** The book that moves: under the finger, or on its way out. */
function bodyStyle(index: number): Record<string, string> | undefined {
  if (leaving.value?.index === index) {
    return { transform: `translateX(${leaving.value.side * 115}%)`, opacity: "0" };
  }
  if (index !== gestureIndex.value || !pulled.value) return undefined;
  const fade = Math.min(0.55, Math.abs(pulled.value) / (size.value.width * 1.2));
  return { transform: `translateX(${pulled.value}px)`, opacity: String(1 - fade) };
}

/**
 * The context menu: the mouse's right button and the keyboard's menu key open
 * the book a little. Under a finger the menu comes from the long press, which
 * already did it.
 */
function onContextmenu(event: MouseEvent, index: number): void {
  event.preventDefault();
  const type = (event as PointerEvent).pointerType;
  if (type === "touch" || type === "pen") return;
  emit("preview", index);
}

/** The page opens from the spine that was touched (router/bookOpening). */
function onOpen(event: MouseEvent, index: number): void {
  emit("open", index);
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return;
  bookTouched(event.currentTarget as HTMLElement, props.books[index].id);
}

let observer: ResizeObserver | null = null;

/** Another size of window: the same book stays in the middle. */
async function resized(): Promise<void> {
  const kept = notch;
  const before = size.value;
  measure();
  if (before.width === size.value.width && before.radius === size.value.radius) return schedule();
  await nextTick();
  goTo(kept, false);
  schedule();
}

onMounted(async () => {
  measure();
  await nextTick();
  const start = props.books.findIndex((book) => book.id === props.startId);
  goTo(firstNotch.value + Math.max(0, start), false);
  // The wheel turns into place in answer to the button that was pressed;
  // coming back from a book, it is already there, and the page folds into it.
  if (start === -1 && !prefersLessMotion()) arrivedAt = performance.now();
  layOut();
  if (typeof ResizeObserver !== "undefined" && scroller.value) {
    observer = new ResizeObserver(() => void resized());
    observer.observe(scroller.value);
  }
});

/**
 * The book to put in front once some were taken away: the same one if it is
 * still there, else the one that followed it on the wheel.
 */
function keptAfterRemoval(before: string[], now: string[], front: number): number {
  for (let step = 0; step < before.length; step++) {
    const index = now.indexOf(before[(front + step) % before.length]);
    if (index !== -1) return index;
  }
  return 0;
}

// Bookmarks that arrive from the account, after the page is shown: the latest
// one in front. A book taken away leaves the next one in its place.
watch(
  () => props.books.map((book) => book.id).join("\n"),
  async (nowIds, beforeIds) => {
    const now = nowIds ? nowIds.split("\n") : [];
    const before = beforeIds ? beforeIds.split("\n") : [];
    const removal = now.length > 0 && now.every((id) => before.includes(id));
    const start = removal ? keptAfterRemoval(before, now, Math.max(0, focused)) : 0;
    gestureIndex.value = null;
    await nextTick();
    goTo(firstNotch.value + start, false);
    focused = -1;
    layOut();
    if (refocus) {
      refocus = false;
      spines[start]?.focus({ preventScroll: true });
    }
  },
);

onBeforeUnmount(() => {
  observer?.disconnect();
  clearTimeout(leaveTimer);
  if (frame) cancelAnimationFrame(frame);
});
</script>

<template>
  <div ref="scroller" class="wheel" @scroll.passive="schedule" @keydown="onKeydown">
    <ul
      class="wheel-stage"
      :style="{ '--spine-height': `${size.height}px`, '--shelf-size': `${size.height * 0.15}px` }"
    >
      <li v-for="(book, index) in books" :key="book.id" class="contents">
        <RouterLink
          :ref="(el) => setSpine(index, el)"
          :to="book.to"
          class="spine"
          :style="{
            width: `${size.width}px`,
            height: `${size.height}px`,
            '--binding': bindingOf(book.corpus),
          }"
          :data-book="book.id"
          :aria-label="book.ariaLabel"
          draggable="false"
          @pointerdown="onSpinePointerdown($event, index)"
          @pointermove="swipe.listeners.onPointermove"
          @pointerup="swipe.listeners.onPointerup"
          @pointercancel="swipe.listeners.onPointercancel"
          @click.capture="swipe.listeners.onClickCapture"
          @click="onOpen($event, index)"
          @contextmenu="onContextmenu($event, index)"
          @focus="onFocus($event, index)"
        >
          <!-- Where the book leaves its place: what letting go will do. -->
          <span
            v-if="cue && index === gestureIndex"
            class="spine-cue"
            :class="{ 'is-armed': cue.armed, 'is-right': pulled < 0 }"
            :style="{ opacity: cue.strength }"
            aria-hidden="true"
          >
            <AppIcon name="trash" :size="Math.round(size.height * 0.24)" />
            {{ t("study.bookmarks.remove") }}
          </span>
          <span
            class="spine-body"
            :class="{
              'is-pulled': index === gestureIndex && pulled !== 0,
              'is-leaving': leaving?.index === index,
            }"
            :style="bodyStyle(index)"
          >
            <!-- The ribbon of the bookmark: it comes out of the pages at the
                 foot of the book, and hangs. -->
            <svg class="spine-ribbon" viewBox="0 0 30 64" aria-hidden="true">
              <path class="ribbon" d="M0 8H14Q24 8 24 20V62L18.5 56 13 62V22Q13 19 10 19H0Z" />
              <path class="ribbon-fold" d="M14 8Q24 8 24 20V25Q20 15 13 19.5Q12.5 19 10 19Z" />
            </svg>
            <span class="spine-cover">
              <span class="spine-cap" />
              <span class="spine-title" :style="{ fontSize: `${titleSize(book)}px` }">
                <span>{{ book.title }}</span>
              </span>
              <span class="spine-foot">{{ book.shelf }}</span>
            </span>
          </span>
        </RouterLink>
      </li>
    </ul>
    <!-- What scrolls: one notch per book. -->
    <div class="wheel-rail" :style="{ height: `${(notches - 1) * size.step}px` }">
      <span
        v-for="n in notches"
        :key="n"
        class="wheel-notch"
        :style="{ top: `${(n - 1) * size.step}px` }"
      />
    </div>
  </div>
</template>

<style scoped>
.wheel {
  position: relative;
  height: 100%;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-snap-type: y mandatory;
  scrollbar-width: none;
}
.wheel::-webkit-scrollbar {
  display: none;
}
.wheel-stage {
  position: sticky;
  top: 0;
  height: 100%;
  overflow: hidden;
}
/* --- A spine ---
   Outside the theme, like the volumes of the shelf: an object, the same in
   dark mode. Solid tints laid flat: the light on the edge above, the shade on
   the edge below, the raised bands of the binding. */
.spine {
  position: absolute;
  top: 50%;
  left: 50%;
  display: block;
  /* Placed at each frame by the scrolling: the transition every link has
     (main.css, 0.3 s) would make the wheel trail behind the finger, and the
     page coming back fold into a book that is not there yet. */
  transition: none;
  will-change: transform, opacity;
  -webkit-tap-highlight-color: transparent;
  -webkit-touch-callout: none;
  user-select: none;
  /* The wheel keeps scrolling up and down; the sides are the book's (useSwipe). */
  touch-action: pan-y;
}
.spine:focus-visible {
  outline-color: #ecdfc4;
  outline-offset: 4px;
  border-radius: 5px;
}
.spine-body {
  position: relative;
  display: block;
  height: 100%;
  transition: transform var(--motion-mid) var(--ease-enter);
}
/* Pulled a little out of the wheel, the way one takes a book. */
.spine:hover .spine-body {
  transform: translateX(10px);
}
[dir="rtl"] .spine:hover .spine-body {
  transform: translateX(-10px);
}
.spine:active .spine-body {
  transform: scale(0.98);
}
/* Under the finger, the book follows it at once; let go, it goes back or
   leaves the wheel (bodyStyle). */
.spine-body.is-pulled {
  transition: none;
}
.spine-body.is-leaving {
  transition:
    transform var(--motion-mid) var(--ease-exit),
    opacity var(--motion-mid) ease;
}
/* What letting go will do, in the place the book leaves: on its left when it
   goes to the right, and the other way. */
.spine-cue {
  position: absolute;
  inset-block: 0;
  left: 0;
  display: flex;
  align-items: center;
  gap: 0.4em;
  padding-inline: 1em;
  font-size: calc(var(--spine-height) * 0.2);
  font-weight: 800;
  color: #b5a78f;
  pointer-events: none;
  white-space: nowrap;
}
.spine-cue.is-right {
  left: auto;
  right: 0;
}
.spine-cue.is-armed {
  color: var(--color-ribbon);
}
.spine-cover {
  position: relative;
  display: grid;
  grid-template-columns: 13% 1fr 21%;
  height: 100%;
  overflow: hidden;
  border-radius: 5px;
  background: var(--binding);
  color: #f3ead6;
  box-shadow:
    inset 0 3px 0 rgb(255 255 255 / 0.13),
    inset 0 -6px 0 rgb(0 0 0 / 0.16),
    0 2px 6px rgb(0 0 0 / 0.5);
}
/* The raised bands, between the compartments: a ridge, and a gilded fillet on
   each side of it. */
.spine-title {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  padding-inline: 14px;
  font-family: var(--font-serif);
  font-weight: 600;
  line-height: 1.12;
  text-align: center;
}
.spine-title::before,
.spine-title::after {
  content: "";
  position: absolute;
  inset-block: 0;
  width: 7px;
  background: rgb(0 0 0 / 0.17);
  box-shadow:
    -3px 0 0 -1px rgb(236 223 196 / 0.5),
    3px 0 0 -1px rgb(236 223 196 / 0.5);
}
.spine-title::before {
  inset-inline-start: 0;
}
.spine-title::after {
  inset-inline-end: 0;
}
.spine-title > span {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
[lang="he"] .spine-title {
  font-family: var(--font-hebrew);
}
/* The head of the book: a small gilded lozenge, the shelf volumes' ornament. */
.spine-cap {
  position: relative;
}
.spine-cap::before {
  content: "";
  position: absolute;
  top: 50%;
  left: 50%;
  width: 9px;
  height: 9px;
  background: #ecdfc4;
  opacity: 0.6;
  transform: translate(-50%, -50%) rotate(45deg);
}
.spine-foot {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  font-family: var(--font-serif);
  font-size: var(--shelf-size);
  color: #ecdfc4;
  opacity: 0.85;
}

/* The ribbon, in the red of the bookmarks (BookmarkRibbon.vue). */
.spine-ribbon {
  position: absolute;
  top: 38%;
  inset-inline-end: calc(var(--spine-height) * -0.27);
  width: calc(var(--spine-height) * 0.36);
  height: auto;
  overflow: visible;
}
[dir="rtl"] .spine-ribbon {
  transform: scaleX(-1);
}
.ribbon {
  fill: var(--color-ribbon);
}
.ribbon-fold {
  fill: #000;
  opacity: 0.22;
}

/* A notch of the rail: where the scrolling stops. It is placed from the top
   of the whole wheel, not of the rail, which only begins under the stage. */
.wheel-notch {
  position: absolute;
  inset-inline: 0;
  height: 1px;
  scroll-snap-align: start;
  pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
  .spine-body {
    transition: none;
  }
}
</style>
