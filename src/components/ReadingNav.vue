<script setup lang="ts">
// Prev / middle / next navigation bar used in the reading page (top and bottom).
// A label set to null/undefined hides its button (e.g. at the first/last item).
// A long name goes on a second line inside its button. On a narrow row (a small
// phone, large text) the middle link goes under the two others: nothing is cut,
// nor pushes the page sideways.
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
  <nav
    class="flex items-center justify-between"
    :class="compact ? 'gap-1' : ['@container gap-3', { 'flex-wrap': middleLabel }]"
  >
    <button
      v-if="prevLabel"
      @click="$emit('prev')"
      :class="compact ? 'icon-btn' : 'btn btn-soft tap-area min-w-0 max-w-full !px-4 !py-2 text-sm'"
      :aria-label="prevLabel"
    >
      <AppIcon name="chevron-left" :size="compact ? 18 : 14" class="flex-shrink-0 rtl:rotate-180" />
      <span v-if="!compact" class="min-w-0">{{ prevLabel }}</span>
    </button>
    <span v-else-if="!compact"></span>

    <button
      v-if="middleLabel"
      @click="$emit('middle')"
      :class="
        compact
          ? 'icon-btn'
          : 'tap-area order-last w-full min-w-0 text-sm text-text-secondary @xs:order-none @xs:w-auto @xs:flex-1 hover:text-primary transition-colors'
      "
      :aria-label="middleLabel"
    >
      <AppIcon v-if="compact" name="list" :size="18" />
      <template v-else>{{ middleLabel }}</template>
    </button>

    <button
      v-if="nextLabel"
      @click="$emit('next')"
      :class="
        compact
          ? 'icon-btn'
          : 'btn btn-soft tap-area ms-auto min-w-0 max-w-full !px-4 !py-2 text-sm'
      "
      :aria-label="nextLabel"
    >
      <span v-if="!compact" class="min-w-0">{{ nextLabel }}</span>
      <AppIcon
        name="chevron-right"
        :size="compact ? 18 : 14"
        class="flex-shrink-0 rtl:rotate-180"
      />
    </button>
    <span v-else-if="!compact"></span>
  </nav>
</template>
