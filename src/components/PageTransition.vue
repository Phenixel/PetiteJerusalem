<script setup lang="ts">
/**
 * The change of page of the native app (App.vue): an animation when there is
 * one to play (`name`: the times opening and closing over the page), nothing
 * at all otherwise.
 *
 * Nothing at all has to be said to Vue. Left to look for an animation in the
 * styles, a Transition keeps the page being left for two frames before it
 * finds there is none: the new page was drawn under it, below the screen,
 * then jumped up a full screen when the old one went. That jump, on every
 * change of page, was most of the layout shift measured in the app (1.21 at
 * the 75th percentile of the home page, from October to December 2026).
 */
defineProps<{ name: string }>();
</script>

<template>
  <Transition :name="name" :css="name !== ''">
    <slot />
  </Transition>
</template>
