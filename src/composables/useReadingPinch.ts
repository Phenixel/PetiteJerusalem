import { onBeforeUnmount, onMounted } from "vue";
import { isNativeApp } from "./useNativeApp";
import { hasOpenOverlay } from "./useOverlayStack";
import { useReadingSizeControl } from "./useReadingSize";
import { analyticsService } from "../services/analyticsService";

/**
 * Native app: on a text page, pinching enlarges the TEXT being read, not the
 * page. The webview's zoom is disabled (see main.ts) because it enlarges
 * everything, bars included, and leaves the page shifted; the pinch reflex is
 * still the right one, so here it drives the same setting as the A− / A+
 * buttons (useReadingSizeControl: the text's size, or the page form's while
 * one is on screen).
 *
 * To be called in the views that carry this setting: the listeners only live
 * while they are mounted, so the gesture has no effect anywhere else.
 *
 * Nor while a window is open over the text (a parchment's photo, a sheet,
 * the compass): the fingers are on the window, and pinching the photo to
 * zoom into it enlarged the text behind it.
 *
 * Nor with a phantom finger. The webview sometimes keeps a touch it never saw
 * end (a native screen passing over the page in the middle of a gesture is
 * the usual cause): it then reports two fingers while one moves. Taken for a
 * pinch, every stroke of that one finger stopped the page from scrolling and
 * changed the text's size, at wide strokes, until the app was killed. A pinch
 * is two fingers that both came down on this page, close together in time: a
 * touch that began before the page was mounted, or long before the other
 * one, is not a finger of a pinch, and the page scrolls (see docs/design.md,
 * "A phantom finger never holds the page").
 */

/** Relative spreads of the fingers worth one size step (in / out). */
const STEP_IN = 1.22;
const STEP_OUT = 0.82;

/**
 * The longest gap between the two fingers of a pinch, in ms. A finger rested
 * on the screen this long before the other is not pinching; a phantom one is
 * minutes old.
 */
export const PINCH_MAX_GAP = 5_000;

function distance(touches: TouchList): number {
  const [a, b] = [touches[0], touches[1]];
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

export function useReadingPinch(): void {
  if (!isNativeApp) return;
  const readingSize = useReadingSizeControl();
  // Spread at the start of the current gesture; 0 when no pinch is active.
  let baseline = 0;

  // When each touch seen on this page came down (event.timeStamp), by its
  // identifier. A touch missing here began before the page was mounted.
  const startedAt = new Map<number, number>();
  // A phantom finger is reported once per page, not at every touch.
  let phantomReported = false;

  // The move listener is set ONLY during a two-finger gesture. Not passive
  // (it must be able to stop the scrolling), it would otherwise make the
  // browser wait for the script before every one-finger scroll, during the
  // whole reading: the text "sticks" under the finger on small phones.
  // Outside a pinch, nothing is registered.
  let listening = false;

  function listen(active: boolean) {
    if (active === listening) return;
    listening = active;
    if (active) document.addEventListener("touchmove", onMove, { passive: false });
    else document.removeEventListener("touchmove", onMove);
  }

  /** True if both fingers came down on this page, close together in time. */
  function bothFingersReal(event: TouchEvent): boolean {
    const starts = [event.touches[0], event.touches[1]]
      .map((touch) => startedAt.get(touch.identifier))
      .filter((start): start is number => start !== undefined);
    if (starts.length === 2 && Math.abs(starts[0] - starts[1]) <= PINCH_MAX_GAP) return true;
    if (!phantomReported) {
      phantomReported = true;
      analyticsService.capture("reading_pinch_phantom_touch", {
        // How long the phantom finger had been down, in seconds; null when it
        // came down before this page was mounted.
        age_s:
          starts.length === 2 ? Math.round((event.timeStamp - Math.min(...starts)) / 1000) : null,
      });
    }
    return false;
  }

  // The baseline is taken again at every change of hands: otherwise, lifting
  // one finger out of three would leave the baseline of a geometry that no
  // longer exists, and the first two-finger move would jump a step at once.
  function reframe(event: TouchEvent) {
    const pinching = event.touches.length === 2 && !hasOpenOverlay() && bothFingersReal(event);
    baseline = pinching ? distance(event.touches) : 0;
    listen(pinching);
  }

  function onStart(event: TouchEvent) {
    for (const touch of Array.from(event.changedTouches ?? [])) {
      startedAt.set(touch.identifier, event.timeStamp);
    }
    reframe(event);
  }

  function onEnd(event: TouchEvent) {
    for (const touch of Array.from(event.changedTouches ?? [])) {
      startedAt.delete(touch.identifier);
    }
    reframe(event);
  }

  function onMove(event: TouchEvent) {
    if (event.touches.length !== 2 || baseline === 0 || hasOpenOverlay()) return;
    // The gesture drives the size: it must not also scroll the page.
    event.preventDefault();
    const current = distance(event.touches);
    const ratio = current / baseline;
    if (ratio > STEP_IN) readingSize.increase();
    else if (ratio < STEP_OUT) readingSize.decrease();
    else return;
    // New baseline: a continuous pinch chains the steps one by one.
    baseline = current;
  }

  onMounted(() => {
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", onEnd, { passive: true });
  });

  onBeforeUnmount(() => {
    document.removeEventListener("touchstart", onStart);
    document.removeEventListener("touchend", onEnd);
    document.removeEventListener("touchcancel", onEnd);
    listen(false);
  });
}
