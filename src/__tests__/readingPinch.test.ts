import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, effectScope, h, ref } from "vue";

/**
 * The pinch on a text, in the app, sets the reading size (useReadingPinch);
 * while a window is open over the text, the fingers are the window's: pinching
 * a parchment's photo to zoom into it must not enlarge the text behind it.
 *
 * A phantom finger (a touch the webview kept without ever seeing it end) is
 * not a pinch: one finger moving next to it must scroll the page, not change
 * the size of the text.
 */

const increase = vi.fn();
const decrease = vi.fn();
const { capture } = vi.hoisted(() => ({ capture: vi.fn() }));

vi.mock("../config/platform", () => ({ isNativeApp: true }));
vi.mock("../composables/useReadingSize", () => ({
  useReadingSizeControl: () => ({ increase, decrease }),
}));
vi.mock("../services/analyticsService", () => ({ analyticsService: { capture } }));

import { PINCH_MAX_GAP, useReadingPinch } from "../composables/useReadingPinch";
import { useOverlay } from "../composables/useOverlayStack";

interface Finger {
  identifier: number;
  clientX: number;
  clientY: number;
}

/** Sends a touch event: `touches` are the fingers down, `changed` those this event is about. */
function touch(type: string, at: number, touches: Finger[], changed: Finger[]): TouchEvent {
  const event = new Event(type, { bubbles: true, cancelable: true }) as TouchEvent;
  Object.defineProperty(event, "touches", { value: touches });
  Object.defineProperty(event, "changedTouches", { value: changed });
  Object.defineProperty(event, "timeStamp", { value: at });
  document.dispatchEvent(event);
  return event;
}

const finger = (identifier: number, x: number): Finger => ({
  identifier,
  clientX: x,
  clientY: 200,
});

/** Two fingers down at `at` and `at + gap`, then spread from 100 to `spread` px. */
function pinch(at: number, gap: number, spread: number): TouchEvent {
  const a = finger(1, 100);
  touch("touchstart", at, [a], [a]);
  const b = finger(2, 200);
  touch("touchstart", at + gap, [a, b], [b]);
  const moved = finger(2, 100 + spread);
  return touch("touchmove", at + gap + 50, [a, moved], [moved]);
}

function mountReader() {
  const app = createApp({
    setup() {
      useReadingPinch();
      return () => h("div");
    },
  });
  app.mount(document.createElement("div"));
  return app;
}

describe("le pincement sur un texte", () => {
  afterEach(() => {
    increase.mockClear();
    decrease.mockClear();
    capture.mockClear();
  });

  it("agrandit le texte quand on écarte les doigts", () => {
    const app = mountReader();
    const move = pinch(1_000, 120, 140);
    expect(increase).toHaveBeenCalledTimes(1);
    expect(move.defaultPrevented).toBe(true);
    app.unmount();
  });

  it("ne touche pas au texte derrière une fenêtre ouverte", () => {
    const app = mountReader();
    const scope = effectScope();
    scope.run(() => useOverlay(ref(true), () => {}));

    pinch(1_000, 120, 140);
    const b = finger(2, 160);
    touch("touchmove", 1_300, [finger(1, 100), b], [b]);
    expect(increase).not.toHaveBeenCalled();
    expect(decrease).not.toHaveBeenCalled();

    scope.stop();
    app.unmount();
  });

  it("laisse défiler un doigt seul à côté d'un doigt fantôme venu d'avant la page", () => {
    // The phantom (identifier 7) came down on another page: never seen here.
    const app = mountReader();
    const phantom = finger(7, 50);
    const real = finger(3, 200);
    touch("touchstart", 1_000, [phantom, real], [real]);
    const moved = finger(3, 300);
    const move = touch("touchmove", 1_100, [phantom, moved], [moved]);

    expect(move.defaultPrevented).toBe(false);
    expect(increase).not.toHaveBeenCalled();
    expect(capture).toHaveBeenCalledWith("reading_pinch_phantom_touch", { age_s: null });
    app.unmount();
  });

  it("laisse défiler un doigt seul à côté d'un doigt resté posé depuis longtemps", () => {
    const app = mountReader();
    const stuck = finger(1, 50);
    touch("touchstart", 1_000, [stuck], [stuck]);
    // Its touchend never comes: 90 s later, one finger moves next to it.
    const real = finger(2, 200);
    const later = 1_000 + 90_000;
    touch("touchstart", later, [stuck, real], [real]);
    const moved = finger(2, 320);
    const move = touch("touchmove", later + 100, [stuck, moved], [moved]);

    expect(move.defaultPrevented).toBe(false);
    expect(increase).not.toHaveBeenCalled();
    expect(capture).toHaveBeenCalledWith("reading_pinch_phantom_touch", { age_s: 90 });
    app.unmount();
  });

  it("garde le pincement d'un doigt posé un moment avant l'autre", () => {
    const app = mountReader();
    pinch(1_000, PINCH_MAX_GAP - 500, 140);
    expect(increase).toHaveBeenCalledTimes(1);
    expect(capture).not.toHaveBeenCalled();
    app.unmount();
  });

  it("ne signale le doigt fantôme qu'une fois par page", () => {
    const app = mountReader();
    const phantom = finger(7, 50);
    for (let i = 0; i < 3; i++) {
      const real = finger(10 + i, 200);
      touch("touchstart", 1_000 + i * 1_000, [phantom, real], [real]);
      touch("touchend", 1_500 + i * 1_000, [phantom], [real]);
    }
    expect(capture).toHaveBeenCalledTimes(1);
    app.unmount();
  });
});
