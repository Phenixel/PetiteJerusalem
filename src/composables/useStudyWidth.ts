import { readonly, ref } from "vue";
import { devicePreference } from "../services/devicePreference";

/**
 * The width of what stands next to the text, when it was chosen by pulling
 * its edge (PanelResizer.vue): the commentaries' column of a wide screen
 * (`useStudyWidth`, CommentaryPanel.vue) and the volet of the study desk
 * (`useDeskWidth`, StudyVolet.vue).
 *
 * A choice writes a variable on the root, in pixels; main.css makes a width
 * of it (`--study-width`, `--desk-width`), or of what the screen allows when
 * nothing was chosen, and the text, laid out from the same measure, follows.
 * The bounds are there too, so that a width chosen on a large screen still
 * leaves the text its room on a small one.
 *
 * The width is kept on the device (devicePreference), like the size of the
 * text: the screen decides.
 */

/** The narrowest column: enough to read a Tossafot (17 rem). */
export const STUDY_MIN = 272;
/** The narrowest volet: its three tabs on one line (22 rem). */
export const DESK_MIN = 352;
/** What is always left to the text: 20 rem, and the 2 rem that set it apart. */
export const TEXT_ROOM = 352;

/** A width kept under `key`, written on the root as `variable`. */
function chosenWidth(key: string, variable: string) {
  const store = devicePreference(
    key,
    (raw) => {
      const n = Number(raw);
      return raw && Number.isFinite(n) && n > 0 ? n : null;
    },
    (width: number) => String(width),
  );
  const chosen = ref<number | null>(null);
  let restored = false;

  function choose(width: number | null): void {
    chosen.value = width === null ? null : Math.round(width);
    if (typeof document === "undefined") return;
    // At once, not at the next render: the text follows the finger.
    const { style } = document.documentElement;
    if (chosen.value === null) style.removeProperty(variable);
    else style.setProperty(variable, `${chosen.value}px`);
  }
  choose(store.read());

  async function restoreFromDevice(): Promise<void> {
    if (restored || chosen.value !== null) return;
    restored = true;
    const saved = await store.restore();
    if (saved !== null && chosen.value === null) choose(saved);
  }

  /** The gesture over: the width reached becomes the device's. */
  function commit(): void {
    if (chosen.value !== null) store.write(chosen.value);
  }

  /** Back to the original width, main.css's. */
  function reset(): void {
    choose(null);
    store.clear();
  }

  return () => {
    void restoreFromDevice();
    // `preview`: during the gesture, nothing is kept yet.
    return { chosen: readonly(chosen), preview: choose, commit, reset };
  };
}

/** The commentaries' column. */
export const useStudyWidth = chosenWidth("pj-study-width", "--study-width-chosen");
/** The volet of the study desk, without the tabs' rail next to it. */
export const useDeskWidth = chosenWidth("pj-desk-width", "--desk-width-chosen");
