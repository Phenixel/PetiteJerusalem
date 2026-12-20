<script setup lang="ts">
import { useHolidayTheme } from "../../composables/useHolidayTheme";
import { HOLIDAY_ORNAMENTS } from "./ornaments";

/**
 * The ornaments of the holiday laid in the top corners of the page, as a
 * watermark in the theme's color, behind everything else: they dress the
 * site and the app from one page to the next without each page having to see
 * to it. Discreet on purpose (strong transparency): they tint the background,
 * they are not read; the page stays what one looks at.
 *
 * Fixed, like the stone wall: they do not scroll with the page. App.vue
 * removes them where the wall steps aside (the reading pages, where the text
 * is alone on the background) and on the home page, which already carries the
 * holiday at its head.
 *
 * The layer covers the screen and clips what sticks out of it: the ornament
 * of the end side hangs past the edge (inset -1rem, rotated, 24 px out on a
 * phone), and nothing drawn may reach past the side of the screen, where a
 * WebView could offer to scroll to it (docs/design.md, "No page scrolls
 * sideways").
 */
const { activeHolidayTheme } = useHolidayTheme();
</script>

<template>
  <div
    v-if="activeHolidayTheme"
    class="holiday-backdrop pointer-events-none fixed inset-0 z-[-1] overflow-hidden text-primary"
    aria-hidden="true"
  >
    <span class="ornament ornament-start">
      <component :is="HOLIDAY_ORNAMENTS[activeHolidayTheme.id][0]" />
    </span>
    <span class="ornament ornament-end">
      <component :is="HOLIDAY_ORNAMENTS[activeHolidayTheme.id][1]" />
    </span>
  </div>
</template>

<style scoped>
/* Sur un téléphone, à hauteur des onglets de page (Lecture / Partage,
   Horaires / Calendrier), qui sont centrés et laissent les côtés libres :
   plus bas, ils passaient sous le champ de recherche. */
.ornament {
  position: absolute;
  top: calc(var(--safe-top, 0px) + 1rem);
  width: 6.5rem;
  height: 6.5rem;
  opacity: 0.14;
}
.ornament-start {
  inset-inline-start: -1rem;
  transform: rotate(-12deg);
}
.ornament-end {
  inset-inline-end: -1rem;
  transform: rotate(10deg);
}
@media (min-width: 768px) {
  .ornament {
    top: 7rem;
    width: 11rem;
    height: 11rem;
  }
  .ornament-start {
    inset-inline-start: 1.5rem;
  }
  .ornament-end {
    inset-inline-end: 1.5rem;
  }
}
</style>
