<script setup lang="ts">
/**
 * The switch of the settings: the browser's checkbox, dressed.
 *
 * One place for its drawing. It was copied seven times over, with the same
 * long run of classes: the slightest touch to the radius or the color was
 * bound to miss one. It is also the one control for a yes or a no: the
 * hand-made switches and the bare checkboxes of the forms moved onto it
 * (docs/design.md, "A yes or a no is a switch").
 *
 * It is CONTROLLED, not autonomous: it shows what the parent gives it and
 * tells the gesture, the parent being the one to change the value. That is
 * what the settings that may refuse need (the Chabbat reminder, without the
 * system's permission). The browser's checkbox flips by itself on a click:
 * so it is put back in the state the parent holds, or it would lie until
 * the next render, which may never come.
 *
 * The phone answers the flip with one light beat (`tick`), here and nowhere
 * else: a caller does not add its own.
 */
import { nextTick } from "vue";
import { haptic } from "../services/haptics";

const props = defineProps<{
  modelValue: boolean;
  /** Label for screen readers, when no text goes with it. */
  label?: string;
}>();

const emit = defineEmits<{ (e: "update:modelValue", value: boolean): void }>();

function onChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  haptic("tick");
  emit("update:modelValue", input.checked);
  void nextTick(() => {
    input.checked = props.modelValue;
  });
}
</script>

<template>
  <span class="switch relative inline-flex shrink-0 items-center">
    <input
      type="checkbox"
      class="sr-only"
      :checked="modelValue"
      :aria-label="label"
      @change="onChange"
    />
    <span class="switch-track"></span>
  </span>
</template>

<style scoped>
/* The thumb stretches on its way: the edge it travels toward leaves first,
   the other one follows, and the round shape comes back on arrival. It also
   widens under the finger, before the release decides. Two insets rather
   than a transform: a transition cannot go there and back on one property,
   and the thumb is 16 px, its layout costs nothing (docs/design.md, "Motion
   answers a gesture"). A switch already on at load does not move: these are
   transitions, they only play on a change. */
.switch-track {
  position: relative;
  width: 2.5rem;
  height: 1.25rem;
  border-radius: var(--radius-pill);
  background-color: rgb(0 0 0 / 0.15);
  transition: background-color var(--motion-mid) ease;
}
:root.dark .switch-track {
  background-color: rgb(255 255 255 / 0.2);
}
.switch-track::after {
  content: "";
  position: absolute;
  top: 0.125rem;
  bottom: 0.125rem;
  left: 0.125rem;
  right: 1.375rem;
  border-radius: var(--radius-pill);
  background-color: #fff;
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.2);
  transition:
    left 160ms var(--ease-enter),
    right 280ms var(--ease-enter) 30ms;
}
input:checked + .switch-track,
:root.dark input:checked + .switch-track {
  background-color: var(--color-primary);
}
input:checked + .switch-track::after {
  left: 1.375rem;
  right: 0.125rem;
  transition:
    right 160ms var(--ease-enter),
    left 280ms var(--ease-enter) 30ms;
}
.switch:active .switch-track::after,
input:active + .switch-track::after {
  right: 1.125rem;
}
.switch:active input:checked + .switch-track::after,
input:checked:active + .switch-track::after {
  left: 1.125rem;
  right: 0.125rem;
}
input:focus-visible + .switch-track {
  outline: 2px solid var(--color-primary);
}
:root.perf-lite .switch-track::after {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .switch-track,
  .switch-track::after {
    transition: none;
  }
}
</style>
