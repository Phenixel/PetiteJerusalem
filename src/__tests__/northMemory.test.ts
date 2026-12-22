import { describe, expect, it } from "vitest";
import { northMemory } from "../services/northMemory";

/**
 * The north of « Trouver la lune » (services/northMemory.ts): taken where the
 * compass is right, kept where metal bends it.
 */

/** Twenty readings a second, as the Android app gives them. */
function hear(
  north: ReturnType<typeof northMemory>,
  from: number,
  seconds: number,
  gap: number,
  error: number,
) {
  const end = from + seconds * 1000;
  for (let at = from; at < end; at += 50) north.add(gap, error, at);
  return end;
}

describe("the north kept", () => {
  it("learned a few steps away, holds back at the window that bends it by 33°", () => {
    const north = northMemory();
    const back = hear(north, 0, 5, 100, 6);
    hear(north, back, 30, 133, 40);
    expect(Math.abs(north.gap()! - 100)).toBeLessThan(8);
    expect(north.error()).toBeLessThan(10);
  });

  it("opened at the window, is corrected within seconds of a good reading", () => {
    const north = northMemory();
    const away = hear(north, 0, 10, 133, 40);
    expect(north.error()).toBeCloseTo(40, 0);
    hear(north, away, 5, 100, 6);
    expect(Math.abs(north.gap()! - 100)).toBeLessThan(2);
    expect(north.error()).toBeLessThan(8);
  });

  it("goes the short way round the north", () => {
    const north = northMemory();
    const end = hear(north, 0, 1, 350, 10);
    hear(north, end, 10, 10, 10);
    expect(Math.abs(((north.gap()! - 10 + 540) % 360) - 180)).toBeLessThan(1);
  });
});
