import { readonly, ref } from "vue";
import { devicePreference } from "../services/devicePreference";

/**
 * The width of what stands next to the text, when it was chosen by pulling
 * its edge (PanelResizer.vue): the commentaries' column of a wide screen
 * (`useStudyWidth`, CommentaryPanel.vue) and the volet of the study desk
 * (`useDeskWidth`, StudyVolet.vue).
 *
 * Without a choice, main.css gives the width: what the text leaves free for
 * the column, half of the screen for the volet. A choice writes a variable on
 * the root, in pixels; the text, laid out from the same variable, follows.
 *
 * The width is kept on the device (devicePreference), like the size of the
 * text: the screen decides. It is brought back, at each reading, to what the
 * screen of the moment allows: neither narrower than what can be read, nor
 * wide enough to leave the text less than 20 rem.
 */

/** The narrowest column: enough to read a Tossafot (17 rem). */
export const STUDY_MIN = 272;
/** The narrowest volet: its three tabs on one line (22 rem). */
export const DESK_MIN = 352;
/** What is always left to the text: 20 rem, and the 2 rem that set it apart. */
export const TEXT_ROOM = 352;

/** A wanted width, brought back to what the screen allows. */
export function clampStudyWidth(width: number, viewport: number, min = STUDY_MIN): number {
  const max = Math.max(min, viewport - TEXT_ROOM);
  return Math.round(Math.min(max, Math.max(min, width)));
}

function viewport(): number {
  return typeof window !== "undefined" ? window.innerWidth : 0;
}

/** A width kept under `key`, written on the root as `variable`. */
function chosenWidth(key: string, variable: string, min: number) {
  const store = devicePreference(
    key,
    (raw) => {
      const n = Number(raw);
      return raw && Number.isFinite(n) && n > 0 ? n : null;
    },
    (width: number) => String(Math.round(width)),
  );
  const chosen = ref<number | null>(store.read());
  let restored = chosen.value !== null;
  const root = typeof document !== "undefined" ? document.documentElement : null;

  /** Writes the chosen width on the root, or hands back to main.css. */
  function apply(): void {
    if (!root) return;
    if (chosen.value === null) root.style.removeProperty(variable);
    else root.style.setProperty(variable, `${clampStudyWidth(chosen.value, viewport(), min)}px`);
  }

  apply();
  if (typeof window !== "undefined") window.addEventListener("resize", apply);

  async function restoreFromDevice(): Promise<void> {
    if (restored) return;
    restored = true;
    const saved = await store.restore();
    if (saved !== null && chosen.value === null) {
      chosen.value = saved;
      apply();
    }
  }

  /** During the gesture: the width follows the finger, nothing is kept yet. */
  function preview(width: number): void {
    chosen.value = clampStudyWidth(width, viewport(), min);
    // At once, not at the next render: the text follows the finger.
    apply();
  }

  /** The gesture over: the width reached becomes the device's. */
  function commit(): void {
    if (chosen.value !== null) store.write(chosen.value);
  }

  /** Back to the original width, main.css's. */
  function reset(): void {
    chosen.value = null;
    apply();
    store.clear();
  }

  return () => {
    void restoreFromDevice();
    return { chosen: readonly(chosen), preview, commit, reset };
  };
}

/** The commentaries' column. */
export const useStudyWidth = chosenWidth("pj-study-width", "--study-width", STUDY_MIN);
/** The volet of the study desk, without the tabs' rail next to it. */
export const useDeskWidth = chosenWidth("pj-desk-width", "--desk-width-chosen", DESK_MIN);
