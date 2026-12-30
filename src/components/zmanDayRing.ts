import type { TefilaPart } from "../services/tefilaNow";

/**
 * The ring of each part of the tefila on the dial of the whole day
 * (ZmanDayRing.vue), from the outside in, and its color: the list under the
 * dial (TefilaDay.vue) marks each line with the same color, so the eye goes
 * from a ring to its name. The three services share the outer ring: they
 * never overlap.
 */
export const RING_OF: Record<TefilaPart, number> = {
  amida: 0,
  minha: 0,
  arvit: 0,
  shema: 1,
  psoukeDezimra: 2,
  birkotHachahar: 3,
};

export const RING_COLORS = [
  "var(--color-primary)",
  "var(--color-secondary)",
  "var(--color-brand)",
  "var(--color-secondary-soft)",
];
