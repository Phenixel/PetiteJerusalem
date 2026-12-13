import { describe, expect, it } from "vitest";
import { skyPhaseAt } from "../services/skyPhase";
import { computeZmanim, DEFAULT_PLACE, type ZmanimPlace } from "../services/zmanimService";

/**
 * The sky drawn around the clock of the round button (SkyClockIcon): the
 * times of the place decide, at their very minute.
 */
const MINUTE = 60_000;

function timeOf(place: ZmanimPlace, day: Date, key: string): number {
  return computeZmanim(place, day)
    .find((time) => time.key === key)!
    .date.getTime();
}

const phase = (place: ZmanimPlace, time: number) => skyPhaseAt(place, new Date(time));

describe("the sky of the hour", () => {
  for (const day of [new Date("2026-12-13T12:00:00Z"), new Date("2026-06-21T12:00:00Z")]) {
    it(`follows the sun in Paris on ${day.toISOString().slice(0, 10)}`, () => {
      const at = (key: string) => timeOf(DEFAULT_PLACE, day, key);
      const p = (time: number) => phase(DEFAULT_PLACE, time);
      expect(p(at("alotHaShachar") - MINUTE)).toBe("night");
      expect(p(at("alotHaShachar"))).toBe("sunrise");
      expect(p(at("sunrise") + 44 * MINUTE)).toBe("sunrise");
      expect(p(at("sunrise") + 45 * MINUTE)).toBe("day");
      expect(p(at("chatzot"))).toBe("day");
      expect(p(at("sunset") - 46 * MINUTE)).toBe("day");
      expect(p(at("sunset") - 45 * MINUTE)).toBe("sunset");
      expect(p(at("tzeit") - MINUTE)).toBe("sunset");
      expect(p(at("tzeit"))).toBe("night");
    });
  }

  it("reads the clock of the place where the sun does not rise or set", () => {
    const tromso: ZmanimPlace = {
      ...DEFAULT_PLACE,
      latitude: 69.65,
      longitude: 18.96,
      tzid: "Europe/Oslo",
    };
    expect(
      computeZmanim(tromso, new Date("2026-12-21T11:00:00Z")).some((z) => z.key === "sunrise"),
    ).toBe(false);
    expect(skyPhaseAt(tromso, new Date("2026-12-21T11:00:00Z"))).toBe("day");
    expect(skyPhaseAt(tromso, new Date("2026-12-21T20:00:00Z"))).toBe("night");
  });
});
