/**
 * Where the moon stands in the sky, seen from a place at a given instant:
 * the computation behind « Trouver la lune » (MoonFinder.vue).
 *
 * The moon follows Meeus, "Astronomical Algorithms" (2nd ed.), chapter 47,
 * with the larger periodic terms of tables 47.A and 47.B (every term above
 * 0.002° in longitude and latitude); the sun follows chapter 25 in its low
 * accuracy form. The position is then made topocentric (the moon is close
 * enough for the observer's place on the Earth to shift it by up to a
 * degree) and, for what is shown, refracted near the horizon.
 *
 * Against PyEphem, the result stays within a few hundredths of a degree
 * (src/__tests__/moonSky.test.ts). That is far below what the finder needs:
 * a phone's compass is good to a few degrees at best, and the camera's field
 * of view is guessed. What matters is that the arrow points to the right
 * part of the sky, and that the moon drawn on the picture sits where the
 * real one is.
 *
 * Everything is computed on the device, from the place already used for the
 * times of the day (useZmanimLocation): no network, no position sent.
 */

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/** The synodic month, in days: from one molad to the next, on average. */
export const SYNODIC_MONTH = 29.530589;

/** A direction in the sky. */
export interface SkyPosition {
  /** Degrees from true north, clockwise (90 is east). */
  azimuth: number;
  /** Degrees above the horizon, negative below it. */
  altitude: number;
}

/** The moon as the finder shows it. */
export interface MoonSky extends SkyPosition {
  /** Its age in days since the new moon (from the sun's and moon's longitudes). */
  age: number;
  /** The lit fraction of its disc, from 0 (new) to 1 (full). */
  illumination: number;
  /** The sun, to turn the lit side of the drawing toward it. */
  sun: SkyPosition;
}

const norm360 = (deg: number): number => ((deg % 360) + 360) % 360;
const sin = (deg: number): number => Math.sin(deg * RAD);
const cos = (deg: number): number => Math.cos(deg * RAD);

/** The Julian day of an instant. */
export function julianDay(date: Date): number {
  return date.getTime() / 86_400_000 + 2_440_587.5;
}

// Multiples of D, M, M', F, and the coefficient, in millionths of a degree.
type Term = readonly [number, number, number, number, number];

/** Table 47.A, longitude: the terms above 0.002°. */
const LONGITUDE: readonly Term[] = [
  [0, 0, 1, 0, 6288774],
  [2, 0, -1, 0, 1274027],
  [2, 0, 0, 0, 658314],
  [0, 0, 2, 0, 213618],
  [0, 1, 0, 0, -185116],
  [0, 0, 0, 2, -114332],
  [2, 0, -2, 0, 58793],
  [2, -1, -1, 0, 57066],
  [2, 0, 1, 0, 53322],
  [2, -1, 0, 0, 45758],
  [0, 1, -1, 0, -40923],
  [1, 0, 0, 0, -34720],
  [0, 1, 1, 0, -30383],
  [2, 0, 0, -2, 15327],
  [0, 0, 1, 2, -12528],
  [0, 0, 1, -2, 10980],
  [4, 0, -1, 0, 10675],
  [0, 0, 3, 0, 10034],
  [4, 0, -2, 0, 8548],
  [2, 1, -1, 0, -7888],
  [2, 1, 0, 0, -6766],
  [1, 0, -1, 0, -5163],
  [1, 1, 0, 0, 4987],
  [2, -1, 1, 0, 4036],
  [2, 0, 2, 0, 3994],
  [4, 0, 0, 0, 3861],
  [2, 0, -3, 0, 3665],
  [0, 1, -2, 0, -2689],
  [2, 0, -1, 2, -2602],
  [2, -1, -2, 0, 2390],
  [1, 0, 1, 0, -2348],
  [2, -2, 0, 0, 2236],
];

/** Table 47.A, distance: the terms above 2 km, in thousandths of a km. */
const DISTANCE: readonly Term[] = [
  [0, 0, 1, 0, -20905355],
  [2, 0, -1, 0, -3699111],
  [2, 0, 0, 0, -2955968],
  [0, 0, 2, 0, -569925],
  [0, 1, 0, 0, 48888],
  [2, 0, -2, 0, 246158],
  [2, -1, -1, 0, -152138],
  [2, 0, 1, 0, -170733],
  [2, -1, 0, 0, -204586],
  [0, 1, -1, 0, -129620],
  [1, 0, 0, 0, 108743],
  [0, 1, 1, 0, 104755],
  [2, 0, 0, -2, 10321],
  [0, 0, 1, -2, 79661],
  [4, 0, -1, 0, -34782],
  [0, 0, 3, 0, -23210],
  [4, 0, -2, 0, -21636],
  [2, 1, -1, 0, 24208],
  [2, 1, 0, 0, 30824],
  [1, 0, -1, 0, -8379],
  [1, 1, 0, 0, -16675],
  [2, -1, 1, 0, -12831],
  [2, 0, 2, 0, -10445],
  [4, 0, 0, 0, -11650],
  [2, 0, -3, 0, 14403],
  [0, 1, -2, 0, -7003],
  [2, -1, -2, 0, 10056],
  [1, 0, 1, 0, 6322],
  [2, -2, 0, 0, -9884],
];

/** Table 47.B, latitude: the terms above 0.001°. */
const LATITUDE: readonly Term[] = [
  [0, 0, 0, 1, 5128122],
  [0, 0, 1, 1, 280602],
  [0, 0, 1, -1, 277693],
  [2, 0, 0, -1, 173237],
  [2, 0, -1, 1, 55413],
  [2, 0, -1, -1, 46271],
  [2, 0, 0, 1, 32573],
  [0, 0, 2, 1, 17198],
  [2, 0, 1, -1, 9266],
  [0, 0, 2, -1, 8822],
  [2, -1, 0, -1, 8216],
  [2, 0, -2, -1, 4324],
  [2, 0, 1, 1, 4200],
  [2, 1, 0, -1, -3359],
  [2, -1, -1, 1, 2463],
  [2, -1, 0, 1, 2211],
  [2, -1, -1, -1, 2065],
  [0, 1, -1, -1, -1870],
  [4, 0, -1, -1, 1828],
  [0, 1, 0, 1, -1794],
  [0, 0, 0, 3, -1749],
  [0, 1, -1, 1, -1565],
  [1, 0, 0, 1, -1491],
  [0, 1, 1, 1, -1475],
  [0, 1, 1, -1, -1410],
  [0, 1, 0, -1, -1344],
  [1, 0, 0, -1, -1335],
  [0, 0, 3, 1, 1107],
];

/** The sum of a table: each term weighted by E for each M it carries. */
function series(
  terms: readonly Term[],
  args: { D: number; M: number; Mp: number; F: number; E: number },
  fn: (deg: number) => number,
): number {
  let sum = 0;
  for (const [d, m, mp, f, coefficient] of terms) {
    const weight = m === 0 ? 1 : Math.abs(m) === 1 ? args.E : args.E * args.E;
    sum += coefficient * weight * fn(d * args.D + m * args.M + mp * args.Mp + f * args.F);
  }
  return sum;
}

/** The moon's geocentric ecliptic coordinates, in degrees and km. */
export function moonEcliptic(jd: number): {
  longitude: number;
  latitude: number;
  distance: number;
} {
  const T = (jd - 2_451_545) / 36_525;
  const Lp = norm360(218.3164477 + 481267.88123421 * T);
  const D = norm360(297.8501921 + 445267.1114034 * T);
  const M = norm360(357.5291092 + 35999.0502909 * T);
  const Mp = norm360(134.9633964 + 477198.8675055 * T);
  const F = norm360(93.272095 + 483202.0175233 * T);
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const A1 = 119.75 + 131.849 * T;
  const A2 = 53.09 + 479264.29 * T;
  const A3 = 313.45 + 481266.484 * T;
  const args = { D, M, Mp, F, E };

  const l = series(LONGITUDE, args, sin) + 3958 * sin(A1) + 1962 * sin(Lp - F) + 318 * sin(A2);
  const b =
    series(LATITUDE, args, sin) -
    2235 * sin(Lp) +
    382 * sin(A3) +
    175 * sin(A1 - F) +
    175 * sin(A1 + F) +
    127 * sin(Lp - Mp) -
    115 * sin(Lp + Mp);
  const r = series(DISTANCE, args, cos);

  return {
    longitude: norm360(Lp + l / 1e6),
    latitude: b / 1e6,
    distance: 385000.56 + r / 1000,
  };
}

/** The sun's geocentric ecliptic longitude, in degrees (chapter 25, low accuracy). */
export function sunLongitude(jd: number): number {
  const T = (jd - 2_451_545) / 36_525;
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
  const M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
  const C =
    (1.914602 - 0.004817 * T - 0.000014 * T * T) * sin(M) +
    (0.019993 - 0.000101 * T) * sin(2 * M) +
    0.000289 * sin(3 * M);
  // Apparent longitude: nutation and aberration, to a hundredth of a degree.
  const omega = 125.04 - 1934.136 * T;
  return norm360(L0 + C - 0.00569 - 0.00478 * sin(omega));
}

/** Ecliptic → equatorial, in degrees. */
function toEquatorial(longitude: number, latitude: number, T: number): { ra: number; dec: number } {
  const epsilon = 23.439291 - 0.0130042 * T;
  const ra = Math.atan2(
    sin(longitude) * cos(epsilon) - Math.tan(latitude * RAD) * sin(epsilon),
    cos(longitude),
  );
  const dec = Math.asin(
    sin(latitude) * cos(epsilon) + cos(latitude) * sin(epsilon) * sin(longitude),
  );
  return { ra: norm360(ra * DEG), dec: dec * DEG };
}

/** Greenwich mean sidereal time, in degrees. */
function siderealTime(jd: number): number {
  const T = (jd - 2_451_545) / 36_525;
  return norm360(280.46061837 + 360.98564736629 * (jd - 2_451_545) + 0.000387933 * T * T);
}

/** Equatorial → horizontal, at a place, geometric (no parallax, no refraction). */
function toHorizontal(
  ra: number,
  dec: number,
  jd: number,
  latitude: number,
  longitude: number,
): SkyPosition {
  const H = siderealTime(jd) + longitude - ra;
  const altitude = Math.asin(sin(latitude) * sin(dec) + cos(latitude) * cos(dec) * cos(H)) * DEG;
  // Counted from the south by the formula; from the north here.
  const fromSouth = Math.atan2(
    sin(H),
    cos(H) * sin(latitude) - Math.tan(dec * RAD) * cos(latitude),
  );
  return { azimuth: norm360(fromSouth * DEG + 180), altitude };
}

/**
 * Atmospheric refraction, in degrees, for a geometric altitude (Saemundsson):
 * half a degree at the horizon, nothing worth drawing above 20°. Below the
 * horizon by more than a degree, the moon is not seen anyway.
 */
export function refraction(altitude: number): number {
  if (altitude < -1.5) return 0;
  const h = Math.max(altitude, -1.5);
  return 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * RAD) / 60;
}

const EARTH_RADIUS_KM = 6378.14;

/**
 * The moon seen from the place: topocentric, without refraction. The
 * parallax lowers it by up to a degree near the horizon.
 */
export function moonTopocentric(date: Date, latitude: number, longitude: number): SkyPosition {
  const jd = julianDay(date);
  const T = (jd - 2_451_545) / 36_525;
  const moon = moonEcliptic(jd);
  const { ra, dec } = toEquatorial(moon.longitude, moon.latitude, T);
  const geocentric = toHorizontal(ra, dec, jd, latitude, longitude);
  const parallax = Math.asin(EARTH_RADIUS_KM / moon.distance) * DEG;
  const shift = Math.asin(sin(parallax) * cos(geocentric.altitude)) * DEG;
  return { azimuth: geocentric.azimuth, altitude: geocentric.altitude - shift };
}

/** The sun seen from the place, without refraction. */
export function sunPosition(date: Date, latitude: number, longitude: number): SkyPosition {
  const jd = julianDay(date);
  const T = (jd - 2_451_545) / 36_525;
  const { ra, dec } = toEquatorial(sunLongitude(jd), 0, T);
  return toHorizontal(ra, dec, jd, latitude, longitude);
}

/** The moon's age, in days since the new moon, from the elongation. */
export function moonAgeAt(date: Date): number {
  const jd = julianDay(date);
  const elongation = norm360(moonEcliptic(jd).longitude - sunLongitude(jd));
  return (elongation / 360) * SYNODIC_MONTH;
}

/**
 * The moon as the finder draws it: where it is (refracted, as the eye sees
 * it), how old, how lit, and where the sun is.
 */
export function moonSky(date: Date, latitude: number, longitude: number): MoonSky {
  const topocentric = moonTopocentric(date, latitude, longitude);
  const age = moonAgeAt(date);
  const sun = sunPosition(date, latitude, longitude);
  return {
    azimuth: topocentric.azimuth,
    altitude: topocentric.altitude + refraction(topocentric.altitude),
    age,
    illumination: (1 - Math.cos((2 * Math.PI * age) / SYNODIC_MONTH)) / 2,
    sun: { azimuth: sun.azimuth, altitude: sun.altitude + refraction(sun.altitude) },
  };
}

/**
 * The altitude of the moon's center at which its upper edge touches the
 * horizon: its half-diameter (a quarter of a degree) and the refraction
 * there (a little over half a degree).
 */
const RISE_ALTITUDE = -0.833;
const STEP_MS = 10 * 60_000;

/**
 * The next instant the moon crosses the horizon going up (`rise`) or down
 * (`set`), within `withinHours`, or null. The moon is sought every ten
 * minutes, then the crossing narrowed down to the second: a minute either
 * way is all a reader needs to know when to go out.
 */
export function nextMoonCrossing(
  kind: "rise" | "set",
  from: Date,
  latitude: number,
  longitude: number,
  withinHours = 30,
): Date | null {
  const above = (t: number): boolean =>
    moonTopocentric(new Date(t), latitude, longitude).altitude > RISE_ALTITUDE;
  const end = from.getTime() + withinHours * 3_600_000;
  let t0 = from.getTime();
  let a0 = above(t0);
  for (let t1 = t0 + STEP_MS; t1 <= end; t1 += STEP_MS) {
    const a1 = above(t1);
    if (a0 !== a1 && a1 === (kind === "rise")) {
      let lo = t0;
      let hi = t1;
      while (hi - lo > 1000) {
        const mid = (lo + hi) / 2;
        if (above(mid) === a1) hi = mid;
        else lo = mid;
      }
      return new Date(hi);
    }
    t0 = t1;
    a0 = a1;
  }
  return null;
}
