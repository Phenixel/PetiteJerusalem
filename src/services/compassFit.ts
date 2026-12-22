/**
 * The compass calibrated by the app itself, without taking Android's word.
 *
 * A phone carries magnets (speakers, the hinge of a foldable, a case) that
 * add their field to the Earth's. Android takes them away by its own
 * reckoning, and can call the result calibrated while it is thirty degrees
 * off. The raw readings hold enough to do it again: while the phone turns
 * every way, what turns with the phone is its own magnets, what stays still
 * in the room is the Earth. The gyroscope tells how the phone turned.
 *
 * Each reading is `field = the Earth's, seen from the phone + the phone's`:
 * six unknowns (two vectors), found by least squares. The Earth's field at
 * the place is known (the world model): the one found must look like it, or
 * metal around bends it too, and the error says so. Not always: metal that
 * pulls exactly sideways turns the Earth's field without changing its size,
 * and nothing on the phone can tell. Hence the advice to step away from it.
 *
 * Pure, and held by src/__tests__/compassFit.test.ts.
 */
import { turned, type Quaternion, type Vec3 } from "./moonFinder";
import { norm360 } from "./moonSky";

/** A magnetic field, in microteslas: along the ground, and down into it. */
interface MagneticField {
  horizontal: number;
  down: number;
}

/** The Earth's field at a place, and how far its north is from true north. */
export interface EarthField extends MagneticField {
  /** Degrees, positive to the east. */
  declination: number;
}

/** The north found: a turn to add to alpha, and how far off it may be. */
interface NorthFit {
  turn: number;
  error: number;
}

const DEG = 180 / Math.PI;
/** A reading counts once the phone has turned this much since the last one. */
const TURNED = 4 / DEG;
/** Each new one makes the older ones count a little less: the gyroscope drifts. */
const FADE = 0.992;
/** How close to the model the Earth's downward field is taken to be, in µT. */
const DOWN_SIGMA = 5;
/** The phone's own field, before anything is known of it, in µT. */
const OWN_SIGMA = 300;
/** Errors that repeat do not average out: no more readings than this are trusted. */
const INDEPENDENT = 12;

/**
 * How far off a compass may be, in degrees, from the field it is left with
 * against the Earth's own. What separates them is metal's share. Its size
 * shows, not its side: the angle given is the one it makes if it pulls
 * sideways.
 */
export function fieldError(measured: MagneticField, earth: MagneticField): number {
  const metal = Math.hypot(measured.horizontal - earth.horizontal, measured.down - earth.down);
  return Math.atan2(metal, Math.max(measured.horizontal, 1)) * DEG;
}

/** A field read in the phone's frame, along the ground and down. */
export function onGround(attitude: Quaternion, field: Vec3): MagneticField {
  const [east, north, up] = turned(attitude, field);
  return { horizontal: Math.hypot(east, north), down: -up };
}

/** The inverse of a symmetric positive matrix, by Gauss-Jordan. */
function inverse(matrix: number[][]): number[][] {
  const n = matrix.length;
  const rows = matrix.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))]);
  for (let i = 0; i < n; i++) {
    const pivot = rows[i][i];
    rows[i] = rows[i].map((value) => value / pivot);
    for (let k = 0; k < n; k++) {
      if (k === i) continue;
      const factor = rows[k][i];
      rows[k] = rows[k].map((value, j) => value - factor * rows[i][j]);
    }
  }
  return rows.map((row) => row.slice(n));
}

export function compassFit(earth: EarthField) {
  let count = 0;
  let squares = 0;
  let last: Quaternion | null = null;
  // The normal equations: the Earth's field (0 to 2), then the phone's (3 to 5).
  const normal = Array.from({ length: 6 }, () => new Array<number>(6).fill(0));
  const right = new Array<number>(6).fill(0);

  return {
    /** Adds a reading; false when the phone has not turned enough to teach. */
    add(attitude: Quaternion, field: Vec3): boolean {
      if (last) {
        const same = Math.abs(attitude.reduce((sum, value, i) => sum + value * last![i], 0));
        if (2 * Math.acos(Math.min(1, same)) < TURNED) return false;
      }
      last = attitude;
      count = count * FADE + 1;
      squares *= FADE;
      for (let i = 0; i < 6; i++) {
        right[i] *= FADE;
        for (let j = 0; j < 6; j++) normal[i][j] *= FADE;
      }
      for (let axis = 0; axis < 3; axis++) {
        const own: Vec3 = [axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0];
        const row = [...turned(attitude, own), ...own];
        squares += field[axis] ** 2;
        for (let i = 0; i < 6; i++) {
          right[i] += row[i] * field[axis];
          for (let j = 0; j < 6; j++) normal[i][j] += row[i] * row[j];
        }
      }
      return true;
    },

    /** The north, or null before a dozen readings. */
    solve(): NorthFit | null {
      if (count < INDEPENDENT) return null;
      const known = normal.map((row) => [...row]);
      const target = [...right];
      known[2][2] += 1 / DOWN_SIGMA ** 2;
      target[2] -= earth.down / DOWN_SIGMA ** 2;
      for (let i = 3; i < 6; i++) known[i][i] += 1 / OWN_SIGMA ** 2;
      const spread = inverse(known);
      const found = spread.map((row) => row.reduce((sum, value, i) => sum + value * target[i], 0));

      // What the two vectors leave unexplained, in µT.
      let left = squares;
      for (let i = 0; i < 6; i++) {
        left -= 2 * found[i] * right[i];
        for (let j = 0; j < 6; j++) left += found[i] * found[j] * normal[i][j];
      }
      const noise = Math.max(1, Math.sqrt(Math.max(0, left) / (3 * count - 5)));

      const [x, y, up] = found;
      const horizontal = Math.max(1, Math.hypot(x, y));
      const across =
        (y * y * spread[0][0] - 2 * x * y * spread[0][1] + x * x * spread[1][1]) / horizontal ** 2;
      const doubt = noise * Math.sqrt((across * count) / INDEPENDENT);
      const angle = 2 * Math.atan2(doubt, horizontal) * DEG;
      return {
        // Magnetic north stands `declination` east of true north.
        turn: norm360(90 - earth.declination - Math.atan2(y, x) * DEG),
        error: Math.hypot(angle, fieldError({ horizontal, down: -up }, earth)),
      };
    },
  };
}
