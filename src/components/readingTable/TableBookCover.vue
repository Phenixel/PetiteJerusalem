<script setup lang="ts">
import { computed } from "vue";
import { bindingOf } from "../../config/bindings";

/**
 * A book of the study table, seen from the front: the cover in the binding
 * of its shelf, a double cream line, the title as if stamped in gold, and
 * the edge of the pages showing at the end, as on the library's shelf
 * (LibraryShelf). It fills the box it is given: standing on the table's bar
 * (ReadingTableBar), at the head of a line on the study desk (StudyTable).
 */
const props = defineProps<{ title: string; corpus: string }>();

/**
 * The size of the title on the cover: a word is never cut there
 * (« Berakho / t »). The longest word of the title decides, from 6.5 to
 * 10 px.
 */
const titleSize = computed(() => {
  const longest = Math.max(...props.title.split(/\s+/).map((word) => word.length), 1);
  return `${Math.min(10, Math.max(6.5, 74 / longest)).toFixed(1)}px`;
});
</script>

<template>
  <span :style="{ '--binding': bindingOf(corpus), '--title-size': titleSize }">
    <span class="table-book-pages" aria-hidden="true"></span>
    <span class="table-book-cover">
      <span dir="auto" class="table-book-title">{{ title }}</span>
    </span>
  </span>
</template>

<style scoped>
.table-book-pages {
  position: absolute;
  inset-block: 2px;
  inset-inline-end: 0;
  width: 5px;
  border-radius: 2px;
  background: #efe5d0;
  box-shadow: inset -1.5px 0 0 #d6c8ab;
}
/* The cover and its double cream line, stamped as on the shelf. */
.table-book-cover {
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  inset-inline-end: 3px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.45rem 0.3rem;
  border-radius: 3px;
  background-color: var(--binding);
  box-shadow:
    inset 0 0 0 3px var(--binding),
    inset 0 0 0 4px rgb(236 223 196 / 0.5),
    inset 0 0 0 5.5px var(--binding),
    inset 0 0 0 6px rgb(236 223 196 / 0.28),
    0 1px 2px rgb(30 26 18 / 0.25);
}
/* The title, as if stamped: in serif, centered, on two or three lines. */
.table-book-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
  color: #f3ead6;
  font-family: var(--font-serif);
  font-size: calc(var(--title-size, 10px) * var(--cover-scale, 1));
  font-weight: 600;
  line-height: 1.15;
  text-align: center;
  /* The rule of [dir="auto"] (assets/main.css) breaks a word too long for
     its line: on a cover, the title shrinks instead (titleSize). */
  overflow-wrap: normal;
}
</style>
