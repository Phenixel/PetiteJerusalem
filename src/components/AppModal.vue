<script lang="ts">
/**
 * The windows open right now, the last opened on top. A key pressed while
 * the keyboard is outside every window (the button that had it left the
 * page) goes to the top one alone.
 */
const openWindows: symbol[] = [];
</script>

<script setup lang="ts">
import {
  computed,
  inject,
  nextTick,
  onBeforeUnmount,
  ref,
  toRef,
  useId,
  useSlots,
  watch,
} from "vue";
import { routeLocationKey } from "vue-router";
import { useOverlay } from "../composables/useOverlayStack";
import { lockPageScroll } from "../composables/usePageScrollLock";
import AppIcon from "./icons/AppIcon.vue";

/**
 * The common shell of the modal windows.
 *
 * Each window used to redo in its own way what must be the same everywhere:
 * the teleport into <body>, the fade, the veil that closes when touched, the
 * Escape key, closing when the page changes (a navigation would otherwise
 * leave the window over the next page), the document's scrolling held still
 * behind, and Android's back button, which must close the window before it
 * navigates (useOverlayStack). The keyboard comes into the window when it
 * opens (the element marked `data-autofocus`, else the first focusable one)
 * and stays there: Tab goes round inside the window.
 *
 * The content stays with the calling component, which only gives `open` and
 * answers `close` by bringing `open` back to false. A window busy saving
 * simply does not answer.
 *
 * One way to close, drawn here once (docs/design.md, "A window closes the
 * same way everywhere"): with `title` (or the `title` slot), the window gets
 * its heading and the cross, in the top corner at the end of the line; with
 * `cross` alone, the cross sits in that corner over a window that has its
 * own heading. A question that waits for an answer (`role="alertdialog"`)
 * has neither: its buttons are the way out.
 *
 * The classes of the veil and of the frame can be replaced for the windows
 * that have their own dress (the tefillin mirror); the `outside` slot puts
 * content under the frame, in the veil.
 */
const props = withDefaults(
  defineProps<{
    open: boolean;
    role?: "dialog" | "alertdialog";
    label?: string;
    labelledby?: string;
    describedby?: string;
    overlayClass?: string;
    panelClass?: string;
    /** The name of the Transition: the bottom sheet slides instead of fading. */
    transition?: string;
    /** The window's heading: drawn with the cross, and it names the window. */
    title?: string;
    /** The cross alone, in the corner, for a window that draws its own heading. */
    cross?: boolean;
    /** The name of the cross for screen readers, when "Fermer" is not it. */
    closeLabel?: string;
    /** The cross is there but asleep (the window is saving). */
    closeDisabled?: boolean;
    /** The space under the heading. */
    headerClass?: string;
    /**
     * A window with a step inside (a form reached from a list): Escape and
     * Android's back button go back one step instead of closing. Null when
     * the window is on its first step.
     */
    backStep?: (() => void) | null;
  }>(),
  {
    role: "dialog",
    label: undefined,
    labelledby: undefined,
    describedby: undefined,
    overlayClass: "modal-overlay",
    panelClass: "modal-panel animate-[scaleIn_0.3s_ease]",
    transition: "modal",
    title: undefined,
    cross: false,
    closeLabel: undefined,
    closeDisabled: false,
    headerClass: "mb-5",
    backStep: null,
  },
);
const emit = defineEmits<{ close: [] }>();
const close = () => emit("close");
/** Escape and Android's back button: one step back when the window has one. */
const back = () => (props.backStep ? props.backStep() : close());

const slots = useSlots();
const hasHeader = computed(() => props.title !== undefined || Boolean(slots.title));
const titleId = `modal-title-${useId()}`;
/** The heading names the window, unless the caller named it another way. */
const namedBy = computed(
  () => props.labelledby ?? (hasHeader.value && !props.label ? titleId : undefined),
);

const panel = ref<HTMLElement | null>(null);

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(): HTMLElement[] {
  return panel.value ? [...panel.value.querySelectorAll<HTMLElement>(FOCUSABLE)] : [];
}

/** What had the keyboard before the window opened, to give it back after. */
let previouslyFocused: HTMLElement | null = null;

async function focusInitial(): Promise<void> {
  await nextTick();
  const root = panel.value;
  if (!root) return;
  const preferred = root.querySelector<HTMLElement>("[data-autofocus]");
  // A bottom sheet is still below the screen when it takes the keyboard:
  // brought into view, it would scroll the veil instead of rising.
  (preferred ?? focusables()[0] ?? root).focus({
    preventScroll: props.transition === "sheet-modal",
  });
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    back();
    return;
  }
  if (event.key !== "Tab") return;
  const items = focusables();
  if (items.length === 0) {
    event.preventDefault();
    panel.value?.focus();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  const inside = panel.value?.contains(active) ?? false;
  if (event.shiftKey && (active === first || !inside)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || !inside)) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * The page stays still behind the window (usePageScrollLock): the lock is
 * shared with the sheets, the tips and the video, so two windows open one
 * over the other, closed in any order, give the scrolling back only once the
 * last one is gone.
 */
let releaseScroll: (() => void) | null = null;

/**
 * Escape and Tab reach the window through its veil while the keyboard is
 * inside. It is not always: the control that had it may have left the page
 * (a list replaced by a form), and the key then goes to the document. The
 * top window takes it there, so that Escape closes from anywhere.
 */
const self = Symbol("window");
function onDocumentKeydown(event: KeyboardEvent): void {
  if (openWindows[openWindows.length - 1] !== self) return;
  const veil = panel.value?.parentElement;
  if (!veil || veil.contains(event.target as Node | null)) return;
  onKeydown(event);
}
function leaveStack(): void {
  const index = openWindows.indexOf(self);
  if (index !== -1) openWindows.splice(index, 1);
  document.removeEventListener("keydown", onDocumentKeydown);
}

watch(
  () => props.open,
  (open) => {
    if (open && !releaseScroll) {
      previouslyFocused = document.activeElement as HTMLElement | null;
      releaseScroll = lockPageScroll();
      openWindows.push(self);
      document.addEventListener("keydown", onDocumentKeydown);
      void focusInitial();
    } else if (!open && releaseScroll) {
      releaseScroll();
      releaseScroll = null;
      leaveStack();
      previouslyFocused?.focus?.();
      previouslyFocused = null;
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  releaseScroll?.();
  releaseScroll = null;
  leaveStack();
});

// A navigation while the window is open (hardware back, a link, a
// notification) closes it. Outside a router (unit tests), nothing to follow.
const route = inject(routeLocationKey, null);
if (route) {
  watch(
    () => route.fullPath,
    () => {
      if (props.open) close();
    },
  );
}

useOverlay(toRef(props, "open"), back);
</script>

<template>
  <Teleport to="body">
    <!-- `appear`: a window mounted already open (loaded on demand) fades in
         like the others instead of popping up. -->
    <Transition :name="transition" appear>
      <div v-if="open" :class="overlayClass" @click="close" @keydown="onKeydown">
        <div
          ref="panel"
          :class="[panelClass, 'outline-none', cross && !hasHeader && 'modal-panel-cross']"
          :role="role"
          aria-modal="true"
          :aria-label="label"
          :aria-labelledby="namedBy"
          :aria-describedby="describedby"
          tabindex="-1"
          @click.stop
        >
          <div v-if="hasHeader" class="modal-header" :class="headerClass">
            <h3 :id="titleId" class="modal-title">
              <slot name="title">{{ title }}</slot>
            </h3>
            <button
              type="button"
              class="icon-btn modal-cross"
              :aria-label="closeLabel ?? $t('common.close')"
              :disabled="closeDisabled"
              @click="close"
            >
              <AppIcon name="x" :size="18" />
            </button>
          </div>
          <slot />
          <!-- After the content: the keyboard still lands on the window's
               first field, not on the cross. -->
          <button
            v-if="cross && !hasHeader"
            type="button"
            class="icon-btn modal-cross modal-cross-corner"
            :aria-label="closeLabel ?? $t('common.close')"
            :disabled="closeDisabled"
            @click="close"
          >
            <AppIcon name="x" :size="18" />
          </button>
        </div>
        <slot name="outside" />
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* fadeIn is defined globally in main.css */
.modal-enter-active {
  animation: fadeIn var(--motion-mid) var(--ease-enter);
}
/* The way out is shorter than the way in (docs/design.md, "Three speeds,
   and a shorter way out"). */
.modal-leave-active {
  animation: fadeIn var(--motion-exit-mid) var(--ease-enter) reverse;
}
</style>
