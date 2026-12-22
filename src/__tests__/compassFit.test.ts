import { describe, expect, it } from "vitest";
import { compassFit, fieldError } from "../services/compassFit";
import { turned, type Quaternion, type Vec3 } from "../services/moonFinder";

/**
 * The compass calibrated by the app (services/compassFit.ts), on a phone
 * simulated: its magnets, the Earth's field, and the hand that turns it.
 */

// Near Paris in 2026: 21 µT along the ground, 44 µT down, north 2° to the east.
const EARTH = { horizontal: 21, down: 44, declination: 2 };
const RAD = Math.PI / 180;

const about = (axis: 0 | 1 | 2, deg: number): Quaternion => {
  const q = [0, 0, 0, Math.cos((deg / 2) * RAD)] as [number, number, number, number];
  q[axis] = Math.sin((deg / 2) * RAD);
  return q;
};
const times = (a: Quaternion, b: Quaternion): Quaternion => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const back = ([x, y, z, w]: Quaternion): Quaternion => [-x, -y, -z, w];

/** Ten seconds of figure 8: the phone swings on its three axes. */
const eight = (i: number): Quaternion => {
  const s = (i / 200) * 2 * Math.PI * 3;
  const swing = times(about(0, 50 + 45 * Math.sin(2 * s)), about(1, 50 * Math.cos(s)));
  return times(about(2, 70 * Math.sin(s)), swing);
};
/** Upright, turning on oneself by `sweep` degrees. */
const turning =
  (sweep: number) =>
  (i: number): Quaternion =>
    times(about(2, (i / 200) * sweep), about(0, 95));

/** The gyroscope counts from anywhere: here, 130° from true north. */
const TURN = 130;
function readings(hold: (i: number) => Quaternion, own: Vec3, around: Vec3 = [0, 0, 0]) {
  const fit = compassFit(EARTH);
  const d = EARTH.declination * RAD;
  const field: Vec3 = [
    EARTH.horizontal * Math.sin(d) + around[0],
    EARTH.horizontal * Math.cos(d) + around[1],
    -EARTH.down + around[2],
  ];
  for (let i = 0; i < 200; i++) {
    const attitude = hold(i);
    const inSky = times(about(2, TURN), attitude);
    const seen = turned(back(inSky), field);
    const noise = (k: number) => 0.6 * Math.sin(i * 12.9898 + k * 78.233);
    fit.add(attitude, [
      seen[0] + own[0] + noise(1),
      seen[1] + own[1] + noise(2),
      seen[2] + own[2] + noise(3),
    ]);
  }
  return fit.solve();
}
const off = (turn: number) => Math.abs(((turn - TURN + 540) % 360) - 180);

describe("the compass calibrated by the app", () => {
  it("finds true north through the phone's own magnets, as strong as the Earth", () => {
    const north = readings(eight, [-60, 35, 80])!;
    expect(off(north.turn)).toBeLessThan(2);
    expect(north.error).toBeLessThan(8);
  });

  it("turning on oneself, the phone upright, is enough", () => {
    const north = readings(turning(300), [-60, 35, 80])!;
    expect(off(north.turn)).toBeLessThan(3);
    expect(north.error).toBeLessThan(15);
  });

  it("so is a quarter turn: following the arrow calibrates by itself", () => {
    const north = readings(turning(90), [-60, 35, 80])!;
    expect(off(north.turn)).toBeLessThan(5);
    expect(north.error).toBeLessThan(15);
  });

  it("metal around, that bends the Earth's field itself, is seen", () => {
    const north = readings(eight, [10, 5, 0], [12, 0, 6])!;
    expect(off(north.turn)).toBeGreaterThan(20);
    expect(north.error).toBeGreaterThan(15);
  });

  it("says nothing before the phone has turned", () => {
    expect(readings(() => about(0, 90), [0, 0, 0])).toBeNull();
  });
});

describe("metal, betrayed by the field it adds", () => {
  it("nothing to fear from the Earth's field alone; 13 µT more, some thirty degrees", () => {
    expect(fieldError({ horizontal: 21.5, down: 43.5 }, EARTH)).toBeLessThan(3);
    expect(fieldError({ horizontal: 21, down: 57 }, EARTH)).toBeCloseTo(31.8, 0);
  });
});
