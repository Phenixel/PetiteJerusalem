<script setup lang="ts">
/**
 * One message of the stack (ToastContainer). It rises from the bottom; when
 * another one comes, it steps back behind it, a little higher and a little
 * smaller; a swipe to either side sends it away, as a card of the home stack
 * is swiped (docs/design.md, "Motion answers a gesture"). The cross stays:
 * the swipe is never the only way.
 */
import { computed, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import { runToastAction, type Toast } from "../composables/useToast";
import { haptic } from "../services/haptics";
import { useSwipe } from "../composables/useSwipe";
import AppIcon from "./icons/AppIcon.vue";

const props = defineProps<{
  toast: Toast;
  /** How many messages came after this one: 0 for the one in front. */
  back: number;
}>();
const emit = defineEmits<{ (e: "dismiss", id: number): void }>();

const { t } = useI18n();

/** Beyond, the message is hidden behind the stack until those in front leave. */
const MAX_BEHIND = 2;
/**
 * How far a message is swiped before letting go sends it away: less than
 * what marks a reading (MARK_SWIPE_THRESHOLD), since nothing is at stake.
 */
const SWIPE_THRESHOLD = 70;
/**
 * The time the message takes to leave the screen once swiped: the
 * transition of `.is-gone` below (`--motion-exit-slow`, 240 ms).
 */
const SWIPE_OUT_MS = 240;

/** Swiped away: the side it leaves by, while it is still on its way out. */
const gone = ref<"left" | "right" | null>(null);
let goneTimer: ReturnType<typeof setTimeout> | undefined;
onBeforeUnmount(() => clearTimeout(goneTimer));

const swipe = useSwipe({
  x: true,
  threshold: SWIPE_THRESHOLD,
  onSwipe(direction) {
    if (direction !== "left" && direction !== "right") return;
    gone.value = direction;
    goneTimer = setTimeout(() => emit("dismiss", props.toast.id), SWIPE_OUT_MS);
  },
});

/** « Annuler »: the removal is taken back, and the message leaves. */
function act(): void {
  haptic("undo");
  runToastAction(props.toast.id);
}

const style = computed(() => ({
  "--dx": gone.value
    ? `${gone.value === "right" ? 120 : -120}%`
    : `${swipe.axis.value === "x" ? swipe.dx.value : 0}px`,
  "--y": `${props.back * -10}px`,
  "--s": String(1 - Math.min(props.back, MAX_BEHIND + 1) * 0.06),
  zIndex: String(100 - props.back),
}));
</script>

<template>
  <div
    role="status"
    class="toast-item"
    :class="{
      'is-dragging': swipe.dragging.value,
      'is-gone': gone !== null,
      'is-hidden': back > MAX_BEHIND,
    }"
    :style="style"
    v-bind="swipe.listeners"
  >
    <p class="flex-1 text-sm font-medium text-text-primary">
      {{ toast.message }}
    </p>
    <button v-if="toast.action" type="button" class="toast-action" @click="act">
      {{ toast.action.label }}
    </button>
    <button
      type="button"
      :aria-label="t('common.close')"
      class="tap-area w-6 h-6 shrink-0 flex items-center justify-center rounded-full text-text-secondary hover:bg-black/5 hover:text-text-primary transition-colors dark:hover:bg-white/10"
      @click="emit('dismiss', toast.id)"
    >
      <AppIcon name="x" :size="14" />
    </button>
  </div>
</template>

<style scoped>
/* All the messages sit on the same spot, the last one in front: those behind
   show their top edge above it. `touch-action: pan-y` leaves the sideways
   drag to us (useSwipe). */
.toast-item {
  position: absolute;
  inset-inline: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  border-radius: var(--radius-xl);
  background: var(--color-surface);
  box-shadow: var(--shadow-pop);
  pointer-events: auto;
  touch-action: pan-y;
  user-select: none;
  -webkit-user-select: none;
  transform-origin: center bottom;
  translate: var(--dx, 0px) var(--y, 0px);
  scale: var(--s, 1);
  transition:
    translate var(--motion-slow) var(--ease-enter),
    scale var(--motion-slow) var(--ease-enter),
    opacity var(--motion-mid) ease;
}
.toast-item.is-dragging {
  transition: none;
}
/* What the message offers to do (« Annuler »): the one word in the theme
   color, with a full touch target. */
.toast-action {
  flex: none;
  min-height: 2.75rem;
  margin-block: -0.5rem;
  padding-inline: 0.5rem;
  border-radius: var(--radius-pill);
  color: var(--color-primary);
  font-size: 0.875rem;
  font-weight: 800;
}
.toast-item.is-gone {
  opacity: 0;
  pointer-events: none;
  transition:
    translate var(--motion-exit-slow) var(--ease-exit),
    opacity var(--motion-exit-slow) var(--ease-exit);
}
.toast-item.is-hidden {
  opacity: 0;
  pointer-events: none;
}
:root.perf-lite .toast-item {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .toast-item {
    transition: none;
  }
}
</style>
