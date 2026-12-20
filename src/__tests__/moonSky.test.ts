import { describe, expect, it } from "vitest";
import {
  moonAgeAt,
  moonSky,
  moonTopocentric,
  nextMoonCrossing,
  refraction,
  sunPosition,
} from "../services/moonSky";

/**
 * Where the moon stands, for « Trouver la lune » (services/moonSky.ts).
 *
 * The reference values come from PyEphem 4 (`ephem.Moon(observer)`, the
 * observer at sea level), which anyone can rerun:
 *
 *   o = ephem.Observer(); o.lat, o.lon = "48.8566", "2.3522"
 *   o.date = "2026/12/24 19:00:00"; o.pressure = 0   # no refraction
 *   m = ephem.Moon(o); degrees(m.az), degrees(m.alt)
 *
 * The finder needs a degree at most (a phone's compass is good to a few);
 * the tolerance here is a tenth, to catch a wrong term rather than to boast.
 */

const PARIS = [48.8566, 2.3522] as const;
const JERUSALEM = [31.7683, 35.2137] as const;
const NEW_YORK = [40.7128, -74.006] as const;
const SYDNEY = [-33.87, 151.21] as const;
const LONDON = [51.5, -0.12] as const;

/** Azimuths compared the short way round. */
const azGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

describe("the moon from a place, against PyEphem", () => {
  const cases: [string, readonly [number, number], number, number, number, number][] = [
    // instant (UTC), place, moon azimuth, moon altitude, sun azimuth, sun altitude
    ["2026-12-24T19:00:00Z", PARIS, 76.2, 21.9, 266.45, -28.69],
    ["2026-12-28T22:30:00Z", JERUSALEM, 106.44, 31.28, 54.93, -76.19],
    ["2027-01-20T04:00:00Z", NEW_YORK, 236.15, 69.23, 320.27, -65.01],
    ["2026-12-20T12:00:00Z", SYDNEY, 331.72, 30.84, 209.03, -26.74],
    ["2027-03-15T01:00:00Z", LONDON, 304.44, 7.17, 16.46, -39.67],
  ];

  it.each(cases)("%s", (iso, [lat, lon], moonAz, moonAlt, sunAz, sunAlt) => {
    const date = new Date(iso);
    const moon = moonTopocentric(date, lat, lon);
    expect(azGap(moon.azimuth, moonAz)).toBeLessThan(0.1);
    expect(Math.abs(moon.altitude - moonAlt)).toBeLessThan(0.1);
    const sun = sunPosition(date, lat, lon);
    expect(azGap(sun.azimuth, sunAz)).toBeLessThan(0.1);
    expect(Math.abs(sun.altitude - sunAlt)).toBeLessThan(0.1);
  });

  it("the moon as the eye sees it is raised by refraction near the horizon", () => {
    // London, 15 March 2027 at 1:00: 7.17° geometric, 7.29° to the eye (PyEphem).
    const seen = moonSky(new Date("2027-03-15T01:00:00Z"), ...LONDON);
    expect(Math.abs(seen.altitude - 7.29)).toBeLessThan(0.1);
    expect(refraction(0)).toBeGreaterThan(0.45);
    expect(refraction(45)).toBeLessThan(0.02);
    expect(refraction(-5)).toBe(0);
  });
});

describe("the moon's age and light", () => {
  it("is full on 24 December 2026, and a thin crescent on 10 January 2027", () => {
    // PyEphem: 99.1 % lit, and 6.1 % lit.
    const full = moonSky(new Date("2026-12-24T19:00:00Z"), ...PARIS);
    expect(full.illumination).toBeGreaterThan(0.98);
    const crescent = moonSky(new Date("2027-01-10T12:00:00Z"), ...PARIS);
    expect(Math.abs(crescent.illumination - 0.061)).toBeLessThan(0.01);
    // Waxing: a day or two after the new moon of 7 January 2027.
    expect(moonAgeAt(new Date("2027-01-10T12:00:00Z"))).toBeGreaterThan(2);
    expect(moonAgeAt(new Date("2027-01-10T12:00:00Z"))).toBeLessThan(4);
  });
});

describe("when the moon rises and sets", () => {
  const minutes = (a: Date | null, iso: string) =>
    Math.abs((a?.getTime() ?? NaN) - new Date(iso).getTime()) / 60_000;

  it("within two minutes of PyEphem (with its standard refraction)", () => {
    const from = new Date("2026-12-24T19:00:00Z");
    expect(minutes(nextMoonCrossing("rise", from, ...PARIS), "2026-12-25T17:41:46Z")).toBeLessThan(
      2,
    );
    expect(minutes(nextMoonCrossing("set", from, ...PARIS), "2026-12-25T09:15:38Z")).toBeLessThan(
      2,
    );
    const sydney = new Date("2026-12-20T12:00:00Z");
    expect(
      minutes(nextMoonCrossing("rise", sydney, ...SYDNEY), "2026-12-21T06:05:32Z"),
    ).toBeLessThan(2);
  });

  it("null when it does not cross in the time given", () => {
    expect(nextMoonCrossing("rise", new Date("2026-12-24T19:00:00Z"), ...PARIS, 2)).toBeNull();
  });
});
