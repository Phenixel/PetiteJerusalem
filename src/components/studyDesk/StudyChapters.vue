<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from "vue";

/**
 * The first tab of the study desk: the chapters of the book being read, its
 * aliyot, its se'ifim, or the other psalms. One line each, its name and its
 * first words, the one being read in the color of the theme. A touch changes
 * the text on the other side; the list stays.
 */
export interface DeskChapter {
  id: string;
  label: string;
  /** Its opening words, in Hebrew, when the text holds them. */
  excerpt?: string;
}

const props = defineProps<{ items: DeskChapter[]; current: string | null; label: string }>();
const emit = defineEmits<{ (e: "pick", id: string): void }>();

/**
 * The line being read is kept in sight. Moved by hand rather than with
 * scrollIntoView, which would also scroll the page around the volet.
 */
const list = ref<HTMLElement | null>(null);
function reveal(center: boolean): void {
  const box = list.value;
  const row = box?.querySelector<HTMLElement>('[aria-current="true"]');
  if (!box || !row) return;
  const top = row.offsetTop - box.offsetTop;
  const bottom = top + row.offsetHeight;
  if (top >= box.scrollTop && bottom <= box.scrollTop + box.clientHeight) return;
  if (center) box.scrollTop = top - (box.clientHeight - row.offsetHeight) / 2;
  else if (top < box.scrollTop) box.scrollTop = top;
  else box.scrollTop = bottom - box.clientHeight;
}
onMounted(() => reveal(true));
watch(
  () => props.current,
  () => void nextTick(() => reveal(false)),
);
watch(
  () => props.items,
  () => void nextTick(() => reveal(true)),
);
</script>

<template>
  <nav ref="list" class="min-h-0 flex-1 overflow-y-auto overscroll-contain" :aria-label="label">
    <div class="px-5 pb-6">
      <button
        v-for="item in items"
        :key="item.id"
        type="button"
        class="desk-chapter"
        :aria-current="item.id === current ? 'true' : undefined"
        @click="emit('pick', item.id)"
      >
        <span class="desk-chapter-name">{{ item.label }}</span>
        <span v-if="item.excerpt" dir="rtl" class="desk-chapter-words font-hebrew">{{
          item.excerpt
        }}</span>
      </button>
      <slot />
    </div>
  </nav>
</template>

<style scoped>
.desk-chapter {
  display: flex;
  width: 100%;
  min-height: 3.25rem;
  align-items: center;
  gap: 1rem;
  padding-block: 0.6rem;
  border-bottom: 1px solid var(--color-line);
  font-weight: 600;
  text-align: start;
  transition: color 0.15s ease;
}
.desk-chapter[aria-current="true"] {
  color: var(--color-primary);
}
@media (hover: hover) {
  .desk-chapter:hover {
    color: var(--color-primary);
  }
}
/* The name keeps its line whole as long as it can: the opening words give
   way first. */
.desk-chapter-name {
  min-width: 0;
  flex: 0 1 auto;
  line-height: 1.35;
}
.desk-chapter-words {
  min-width: 3rem;
  flex: 1 1 0;
  overflow: hidden;
  color: var(--color-text-secondary);
  font-size: 1.1rem;
  font-weight: 400;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* At the end of the line, across from the name: on the right, where Hebrew
   starts, and on the left when the whole interface is in Hebrew. */
[dir="rtl"] .desk-chapter-words {
  text-align: end;
}
.desk-chapter[aria-current="true"] .desk-chapter-words {
  color: inherit;
}
</style>
