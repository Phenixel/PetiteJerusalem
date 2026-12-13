<script setup lang="ts">
/**
 * The ring of "read" as a button on its own: the one every list of readings
 * ticks with (docs/design.md, "Read is a ring"). It holds the name, the
 * focus and the keyboard; CheckMark only draws.
 *
 * The hand is answered here, at the touch, and nowhere else: the page that
 * listens to `toggle` writes, it does not vibrate again. The controls that
 * tick by a gesture (SwipeRow, ReadSlider) follow the same rule.
 */
import { haptic } from "../services/haptics";
import CheckMark from "./CheckMark.vue";

const props = withDefaults(
  defineProps<{
    checked: boolean;
    /** What the ring marks, for screen readers ("Mark as read", "Rishon read"...). */
    label: string;
    /** Being saved, or not markable by this reader. */
    disabled?: boolean;
    /** The side of the touch target, in pixels. */
    target?: number;
    /** The side of the ring drawn inside it, in pixels. */
    size?: number;
  }>(),
  { target: 44, size: 22 },
);

const emit = defineEmits<{ (e: "toggle", checked: boolean): void }>();

function toggle(): void {
  const next = !props.checked;
  haptic(next ? "done" : "undo");
  emit("toggle", next);
}
</script>

<template>
  <button
    type="button"
    role="checkbox"
    class="check-ring"
    :style="{ width: `${target}px`, height: `${target}px` }"
    :aria-checked="checked"
    :aria-label="label"
    :disabled="disabled"
    @click.stop="toggle"
  >
    <CheckMark :checked="checked" :size="size" />
  </button>
</template>

<style scoped>
.check-ring {
  display: grid;
  flex: none;
  place-items: center;
  border-radius: var(--radius-pill);
}
.check-ring:disabled {
  opacity: 0.5;
}
</style>
