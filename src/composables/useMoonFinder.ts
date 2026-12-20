import { ref } from "vue";
import { toolWindow } from "./toolWindow";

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
 * Opened from the start of Birkat halevana, the reading menu while that
 * text is read, and the Sidour tools.
 */

/** Where the finder is opened from: the text's title, the reading menu, the Sidour. */
export type MoonFinderSource = "title" | "menu" | "sidour";

const moon = toolWindow<MoonFinderSource>("moon_finder_opened");

export const moonFinderOpen = moon.isOpen;
export const openMoonFinder = moon.open;
export const closeMoonFinder = moon.close;
export const addMoonOffer = moon.addOffer;
export const removeMoonOffer = moon.removeOffer;
/** The text read is Birkat halevana: the reading menu offers the finder. */
export const moonFinderOffered = moon.offered;

/**
 * The drawing made see-through, to look at the real moon behind it: the ring
 * stays, and says where to look. Kept from one opening to the next while the
 * app is open: who wants to see the sky through it wants it every time.
 */
export const moonSeeThrough = ref(false);
