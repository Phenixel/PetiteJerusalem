import { computed, ref } from "vue";
import { analyticsService } from "../services/analyticsService";

/**
 * « Trouver la lune »: the back camera, with an arrow on the edge of the
 * screen that leads to the moon, and the moon itself drawn over the picture
 * once it is in view (MoonFinder.vue).
 *
 * Birkat halevana is said outside, under the moon, and the moon is not
 * always where one looks: behind a building, low over the street, or behind
 * clouds that hide it from the eye but not from the arrow. The finder says
 * where it is; the reader goes out of the way of what hides it.
 *
 * Opened from the title of Birkat halevana, the reading menu while that
 * text is read, and the Sidour tools on the nights it is said. Same shape as
 * the Kotel compass (useKotelCompass): a state shared across the app, since
 * the title that opens the window and the window itself live in two
 * separate trees of components.
 */

const open = ref(false);

/** The window is open. */
export const moonFinderOpen = computed(() => open.value);

/** Where the finder is opened from: the text's title, the reading menu, the Sidour. */
export type MoonFinderSource = "title" | "menu" | "sidour";

export function openMoonFinder(source: MoonFinderSource): void {
  open.value = true;
  analyticsService.capture("moon_finder_opened", { source });
}

export function closeMoonFinder(): void {
  open.value = false;
}

// Readers on screen that carry Birkat halevana: a counter rather than a
// flag, while one reading page replaces another (the next one mounts before
// the previous one unmounts).
const offering = ref(0);

export function addMoonOffer(): void {
  offering.value += 1;
}

export function removeMoonOffer(): void {
  offering.value = Math.max(0, offering.value - 1);
}

/** The text read is Birkat halevana: the reading menu offers the finder. */
export const moonFinderOffered = computed(() => offering.value > 0);
