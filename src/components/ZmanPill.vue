<script setup lang="ts">
/**
 * The pill of a moment of prayer: the sky of the moment in a small disc,
 * then what matters now (« Min'ha jusqu'à 18:51 · encore 2 h 21 »). In the
 * theme color, like the other commands placed in a text (see docs/design.md,
 * "The time of a moment of prayer is a pill").
 *
 * Shared by the reader (TextReading/TefilaZman.vue) and the times page
 * (Zmanim/TefilaDay.vue); what it opens is theirs.
 */
import ArtSky, { type SkyMoment } from "./art/ArtSky.vue";

defineProps<{
  moment: SkyMoment;
  text: string;
  /** How long until the time it names, after a « · »; empty once it has passed. */
  left?: string;
}>();
</script>

<template>
  <button type="button" class="tap-area zman-pill" aria-haspopup="dialog">
    <span class="zman-disc" aria-hidden="true"><ArtSky :moment="moment" /></span>
    <span class="min-w-0">
      {{ text
      }}<template v-if="left"
        >{{ " · " }}<span class="whitespace-nowrap">{{ left }}</span></template
      >
    </span>
  </button>
</template>

<style scoped>
.zman-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  max-width: 100%;
  padding: 0.25rem 0.85rem 0.25rem 0.25rem;
  border-radius: var(--radius-pill);
  background-color: color-mix(in srgb, var(--color-primary) 10%, transparent);
  color: var(--color-primary);
  font-family: var(--font-sans);
  font-size: 0.875rem;
  font-weight: 700;
  line-height: 1.3;
  text-align: start;
  font-variant-numeric: tabular-nums;
  transition: background-color 0.15s ease;
}
.zman-pill:hover {
  background-color: color-mix(in srgb, var(--color-primary) 16%, transparent);
}

.zman-disc {
  flex: none;
  width: 1.75rem;
  height: 1.75rem;
  overflow: hidden;
  border-radius: var(--radius-pill);
}
.zman-disc :deep(svg) {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
