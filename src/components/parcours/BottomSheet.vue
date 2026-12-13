<script setup lang="ts">
/**
 * The bottom sheet of Mon parcours: a card's sheet, a day of the wall, the
 * catch-up. It rises from the foot of the screen, with its handle; the veil
 * or Escape close it (AppModal does the rest: keyboard, Android back,
 * scrolling locked behind).
 *
 * It behaves like the system's sheets: it slides up from below the screen
 * and goes back down when closed, and it can be pulled down by the finger,
 * from anywhere on it, as long as what is under the finger is not scrolled
 * (a tall sheet scrolls first, then the gesture is the sheet's). It follows
 * the finger, the veil clearing with it; released past a third of its
 * height, or flicked down, it closes and keeps going down from there,
 * otherwise it comes back up. The motion is in main.css (`.sheet-panel`).
 *
 * Every sheet shows a way out, the same as the windows': the cross, in the
 * top corner at the end of the line, level with the handle (docs/design.md,
 * "A window closes the same way everywhere").
 *
 * `tall`, for a sheet taller than the screen (Mes lumières): it opens at
 * half height, its beginning in view; swiped up, it unfolds to the top of
 * the screen, then its content scrolls. Without it, it opened at the top,
 * already unfolded.
 */
import { computed, ref, watch } from "vue";
import AppModal from "../AppModal.vue";
import AppIcon from "../icons/AppIcon.vue";
import { useSheetPull } from "../../composables/useSheetPull";

const props = withDefaults(defineProps<{ open: boolean; label?: string; tall?: boolean }>(), {
  tall: false,
});
const emit = defineEmits<{ (e: "close"): void }>();

/** The content's wrapper: its parent is AppModal's panel, then the veil. */
const root = ref<HTMLElement | null>(null);
/** AppModal's panel: the gesture is listened to on all of it, margins included. */
const panel = computed(() => root.value?.parentElement ?? null);
const veil = (): HTMLElement | null => panel.value?.parentElement ?? null;
const { held, dragging, reset } = useSheetPull({
  panel,
  veil,
  scroller: veil,
  onClose: () => emit("close"),
});

const panelClass = computed(() =>
  [
    "sheet-panel",
    props.tall && "sheet-panel-tall",
    held.value && "sheet-held",
    dragging.value && "sheet-dragging",
  ]
    .filter(Boolean)
    .join(" "),
);
const overlayClass = computed(() =>
  dragging.value ? "sheet-overlay sheet-dragging" : "sheet-overlay",
);

watch(
  () => props.open,
  (open) => {
    if (open) reset();
  },
);
</script>

<template>
  <AppModal
    :open="open"
    :label="label"
    transition="sheet-modal"
    :overlay-class="overlayClass"
    :panel-class="panelClass"
    @close="emit('close')"
  >
    <div ref="root">
      <div class="mx-auto mb-7 h-1 w-10 rounded-pill bg-line-strong" aria-hidden="true" />
      <slot />
      <!-- After the content: the keyboard still lands on the sheet's first
           control, not on the cross. -->
      <button
        type="button"
        class="icon-btn sheet-cross"
        :aria-label="$t('common.close')"
        @click="emit('close')"
      >
        <AppIcon name="x" :size="18" />
      </button>
    </div>
  </AppModal>
</template>
