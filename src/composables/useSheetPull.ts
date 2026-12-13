import { nextTick, ref, watch, type Ref } from "vue";

/**
 * A sheet pulled down by the finger, from anywhere on it, as long as what is
 * under the finger is not scrolled (a tall sheet scrolls first, then the
 * gesture is the sheet's). It follows the finger, the veil clearing with it;
 * released past a third of its height, or flicked down, it closes and keeps
 * going down from there, otherwise it comes back up.
 *
 * The sheet's styles do the moving: `--sheet-drag` (px) on the panel,
 * `--sheet-veil` (1 to 0) on the veil, and the two flags returned here for
 * the classes (`held`: it has an offset; `dragging`: under the finger, no
 * easing).
 */

/** A finger moves a little anyway: below this, it has not chosen a direction. */
const SLOP = 4;
/** Faster than this downward (px/ms), the release closes, wherever it is. */
const FLICK = 0.5;
/** Released lower than this share of its height, it closes. */
const CLOSE_SHARE = 0.33;

export function useSheetPull(options: {
  /** What moves and listens: the gesture is taken on all of it, margins included. */
  panel: Ref<HTMLElement | null>;
  /** What darkens behind. */
  veil: () => HTMLElement | null;
  /** What scrolls the sheet as a whole: scrolled, it scrolls back first. */
  scroller: () => HTMLElement | null;
  onClose: () => void;
}): { held: Ref<boolean>; dragging: Ref<boolean>; reset: () => void } {
  /** Under the finger: no easing. */
  const dragging = ref(false);
  /** Pulled at least once since it opened: the panel takes its offset. */
  const held = ref(false);

  let gesture: { x: number; y: number; claimed: boolean; height: number } | null = null;
  let offset = 0;
  let last = { y: 0, t: 0 };
  let speed = 0;

  /** What scrolls under the finger and is not at its top: it scrolls back first. */
  function scrolledUnder(target: Element): boolean {
    const stop = options.panel.value;
    for (let el: Element | null = target; el && el !== stop; el = el.parentElement) {
      if (el.scrollTop > 0) return true;
    }
    return (options.scroller()?.scrollTop ?? 0) > 0;
  }

  function place(px: number): void {
    offset = px;
    options.panel.value?.style.setProperty("--sheet-drag", `${px}px`);
    const share = gesture?.height ? Math.min(1, px / gesture.height) : 0;
    options.veil()?.style.setProperty("--sheet-veil", String(1 - share));
  }

  function onTouchStart(event: TouchEvent): void {
    gesture = null;
    const touch = event.touches[0];
    const target = event.target instanceof Element ? event.target : null;
    if (event.touches.length > 1 || !touch || !target) return;
    if (target.closest("input, textarea, select, [role='slider'], [data-sheet-nodrag]")) return;
    if (scrolledUnder(target)) return;
    const top = options.panel.value?.getBoundingClientRect().top ?? 0;
    gesture = {
      x: touch.clientX,
      y: touch.clientY,
      claimed: false,
      height: Math.max(1, window.innerHeight - top),
    };
    last = { y: touch.clientY, t: event.timeStamp };
    speed = 0;
  }

  function onTouchMove(event: TouchEvent): void {
    const touch = event.touches[0];
    if (!gesture || !touch) return;
    const dy = touch.clientY - gesture.y;
    if (!gesture.claimed) {
      const dx = touch.clientX - gesture.x;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
      // The first clear move decides: down and vertical, the gesture is the
      // sheet's; up (a tall sheet unfolding) or sideways, the page keeps it.
      if (dy <= 0 || Math.abs(dy) < Math.abs(dx)) {
        gesture = null;
        return;
      }
      gesture.claimed = true;
      held.value = true;
      dragging.value = true;
    }
    event.preventDefault();
    const dt = event.timeStamp - last.t;
    if (dt > 0) speed = (touch.clientY - last.y) / dt;
    last = { y: touch.clientY, t: event.timeStamp };
    place(Math.max(0, dy));
  }

  function onTouchEnd(): void {
    const done = gesture;
    gesture = null;
    if (!done?.claimed) return;
    dragging.value = false;
    if (speed > FLICK || (offset > done.height * CLOSE_SHARE && speed > -FLICK)) {
      // The offset stays: the leave transition carries it down from here.
      // Told once the sheet and the veil have dropped `sheet-dragging`:
      // removed with it, they would have no transition and vanish at once.
      void nextTick(options.onClose);
      return;
    }
    place(0);
  }

  // Listened to actively: a pull down must not scroll what is behind.
  watch(
    options.panel,
    (target, _, onCleanup) => {
      if (!target) return;
      target.addEventListener("touchstart", onTouchStart, { passive: true });
      target.addEventListener("touchmove", onTouchMove, { passive: false });
      target.addEventListener("touchend", onTouchEnd);
      target.addEventListener("touchcancel", onTouchEnd);
      onCleanup(() => {
        target.removeEventListener("touchstart", onTouchStart);
        target.removeEventListener("touchmove", onTouchMove);
        target.removeEventListener("touchend", onTouchEnd);
        target.removeEventListener("touchcancel", onTouchEnd);
      });
    },
    { immediate: true },
  );

  return {
    held,
    dragging,
    /** A sheet that opens again starts from its place. */
    reset: () => {
      held.value = false;
    },
  };
}
