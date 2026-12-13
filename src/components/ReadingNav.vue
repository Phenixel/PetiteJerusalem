<script setup lang="ts">
// Prev / middle / next navigation bar used in the reading page (top and bottom).
// A label set to null/undefined hides its button (e.g. at the first/last item).
// `compact`: three icons, for the head of a phone turned on its side.
import AppIcon from "./icons/AppIcon.vue";

defineProps<{
  prevLabel?: string | null;
  nextLabel?: string | null;
  middleLabel?: string | null;
  compact?: boolean;
}>();
defineEmits<{ prev: []; next: []; middle: [] }>();
</script>

<template>
  <nav class="flex items-center justify-between" :class="compact ? 'gap-1' : 'gap-3'">
    <button
      v-if="prevLabel"
      @click="$emit('prev')"
      :class="compact ? 'icon-btn' : 'btn btn-soft !px-4 !py-2 text-sm max-w-[45%]'"
      :aria-label="prevLabel"
    >
      <AppIcon name="chevron-left" :size="compact ? 18 : 14" class="flex-shrink-0" />
      <span v-if="!compact" class="truncate">{{ prevLabel }}</span>
    </button>
    <span v-else-if="!compact"></span>

    <button
      v-if="middleLabel"
      @click="$emit('middle')"
      :class="
        compact ? 'icon-btn' : 'text-sm text-text-secondary hover:text-primary transition-colors'
      "
      :aria-label="middleLabel"
    >
      <AppIcon v-if="compact" name="list" :size="18" />
      <template v-else>{{ middleLabel }}</template>
    </button>

    <button
      v-if="nextLabel"
      @click="$emit('next')"
      :class="compact ? 'icon-btn' : 'btn btn-soft !px-4 !py-2 text-sm max-w-[45%]'"
      :aria-label="nextLabel"
    >
      <span v-if="!compact" class="truncate">{{ nextLabel }}</span>
      <AppIcon name="chevron-right" :size="compact ? 18 : 14" class="flex-shrink-0" />
    </button>
    <span v-else-if="!compact"></span>
  </nav>
</template>
