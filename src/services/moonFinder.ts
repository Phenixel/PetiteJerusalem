/**
 * The geometry of « Trouver la lune »: from how the phone is held to where
 * the moon falls on its screen, or, when it is off the screen, where the
 * arrow on the edge points.
 *
 * Frames. The sky is counted east, north, up (x, y, z). The phone is counted
 * as the W3C `deviceorientation` event counts it: x to the right of the
 * screen, y to its top, z out of the screen toward the face; the back
 * camera looks along -z. The event's three angles (alpha about z, then beta
 * about x, then gamma about y) turn the phone's frame into the sky's.
 *
 * The screen is not always the phone: turned to landscape, the top of what
 * is drawn is the side of the phone. `screenAngle` (the same reading as the
 * Kotel compass, useCompassHeading) gives that quarter turn.
 *
 * Everything here is pure, and held by src/__tests__/moonFinder.test.ts.
 */
import { norm360, type SkyPosition } from "./moonSky";

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export type Vec3 = readonly [number, number, number];

/** A width and a height, in the same unit. */
export interface Size {
  width: number;
  height: number;
}

/** How the phone is held, as the orientation event gives it, alpha from the north. */
export interface Attitude {
  alpha: number;
  beta: number;
  gamma: number;
}

/** The screen's axes in the sky, and where the back camera looks. */
export interface ScreenBasis {
  right: Vec3;
  up: Vec3;
  /** The direction the back camera looks: into the screen. */
  forward: Vec3;
}

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A direction of the sky as a unit vector: east, north, up. */
export function skyVector({ azimuth, altitude }: SkyPosition): Vec3 {
  const a = azimuth * RAD;
  const h = altitude * RAD;
  return [Math.cos(h) * Math.sin(a), Math.cos(h) * Math.cos(a), Math.sin(h)];
}

/** A vector of the phone's frame, carried into the sky's: Rz(alpha)·Rx(beta)·Ry(gamma). */
function toSky({ alpha, beta, gamma }: Attitude, v: Vec3): Vec3 {
  const [ca, sa] = [Math.cos(alpha * RAD), Math.sin(alpha * RAD)];
  const [cb, sb] = [Math.cos(beta * RAD), Math.sin(beta * RAD)];
  const [cg, sg] = [Math.cos(gamma * RAD), Math.sin(gamma * RAD)];
  // Ry(gamma)
  const x1 = cg * v[0] + sg * v[2];
  const y1 = v[1];
  const z1 = -sg * v[0] + cg * v[2];
  // Rx(beta)
  const x2 = x1;
  const y2 = cb * y1 - sb * z1;
  const z2 = sb * y1 + cb * z1;
  // Rz(alpha)
  return [ca * x2 - sa * y2, sa * x2 + ca * y2, z2];
}

/**
 * The screen's axes in the sky. `screenAngle` is how far the drawing is
 * turned from the phone's natural orientation (90 in landscape with the
 * phone turned to the left): the top of the drawing is then the phone's
 * right side.
 */
export function screenBasis(attitude: Attitude, screenAngle = 0): ScreenBasis {
  const t = -screenAngle * RAD;
  const right: Vec3 = [Math.cos(t), Math.sin(t), 0];
  const up: Vec3 = [-Math.sin(t), Math.cos(t), 0];
  return {
    right: toSky(attitude, right),
    up: toSky(attitude, up),
    forward: toSky(attitude, [0, 0, -1]),
  };
}

/** The angle, in degrees, between where the camera looks and a direction. */
export function offAxis(basis: ScreenBasis, target: Vec3): number {
  return Math.acos(Math.max(-1, Math.min(1, dot(basis.forward, target)))) * DEG;
}

/**
 * The focal length in screen pixels: how many pixels one radian spans at
 * the center. The camera's field of view is not given by any web API; that
 * of a phone's main camera, along the long side of its picture, is about
 * 70° (a 24 mm equivalent lens). The picture is shown cropped to fill the
 * screen (`object-fit: cover`), so its long side may run past the screen's.
 */
const CAMERA_FIELD_OF_VIEW = 70;

export function focalLength(view: Size, video: Size | null): number {
  const half = Math.tan((CAMERA_FIELD_OF_VIEW / 2) * RAD);
  if (!video || video.width <= 0 || video.height <= 0) {
    // No picture (the camera refused): the drawn sky takes the same field
    // along the screen's long side.
    return Math.max(view.width, view.height) / 2 / half;
  }
  // The picture comes in the screen's orientation: its long side lies along
  // the screen's long side.
  const scale = Math.max(view.width / video.width, view.height / video.height);
  return ((Math.max(video.width, video.height) / 2) * scale) / half;
}

/** A point of the screen, in CSS pixels from its top left corner. */
export interface ScreenPoint {
  x: number;
  y: number;
}

/**
 * Where a direction of the sky falls on the screen, or null when it is
 * behind the camera. The point may be off the screen.
 */
export function project(
  basis: ScreenBasis,
  target: Vec3,
  focal: number,
  view: Size,
): ScreenPoint | null {
  const depth = dot(basis.forward, target);
  if (depth <= 1e-3) return null;
  return {
    x: view.width / 2 + (focal * dot(basis.right, target)) / depth,
    y: view.height / 2 - (focal * dot(basis.up, target)) / depth,
  };
}

/** The arrow on the edge of the screen: where it stands, and where it points. */
export interface EdgeArrow extends ScreenPoint {
  /** Degrees, clockwise from the right of the screen (the CSS rotation). */
  angle: number;
}

/**
 * The arrow that leads to a direction off the screen. It points the way the
 * phone must turn: straight from the center of the screen toward the
 * target, as the screen sees it. Behind the camera, the same reading holds
 * (the target's right and up components still say which way is shorter);
 * dead behind, it says to turn to the right.
 *
 * It stands on the edge of the screen, `margin` pixels in, where the line
 * from the center toward the target leaves it.
 */
export function edgeArrow(basis: ScreenBasis, target: Vec3, view: Size, margin: number): EdgeArrow {
  let dx = dot(basis.right, target);
  let dy = -dot(basis.up, target);
  if (Math.hypot(dx, dy) < 1e-6) {
    dx = 1;
    dy = 0;
  }
  const halfW = Math.max(1, view.width / 2 - margin);
  const halfH = Math.max(1, view.height / 2 - margin);
  const scale = Math.min(
    Math.abs(dx) > 1e-9 ? halfW / Math.abs(dx) : Infinity,
    Math.abs(dy) > 1e-9 ? halfH / Math.abs(dy) : Infinity,
  );
  return {
    x: view.width / 2 + dx * scale,
    y: view.height / 2 + dy * scale,
    angle: Math.atan2(dy, dx) * DEG,
  };
}

/** Whether a point lies on the screen, `margin` pixels in from its edges. */
export function onScreen(point: ScreenPoint | null, view: Size, margin = 0): point is ScreenPoint {
  return (
    point !== null &&
    point.x >= margin &&
    point.x <= view.width - margin &&
    point.y >= margin &&
    point.y <= view.height - margin
  );
}

/**
 * The rotation, in CSS degrees, to give the drawing of the moon so that its
 * lit side faces the sun, as the screen shows them. The drawing (ArtMoon)
 * is lit from the right while the moon waxes, from the left while it wanes:
 * waning, it turns half a turn more.
 *
 * The sun's direction is taken on the sky around the moon (its component
 * across the line of sight), then read along the screen's axes: the phone's
 * roll turns the crescent with the picture, as the real one turns.
 */
export function litRotation(basis: ScreenBasis, moon: Vec3, sun: Vec3, waxing: boolean): number {
  const along = dot(sun, moon);
  const across: Vec3 = [
    sun[0] - along * moon[0],
    sun[1] - along * moon[1],
    sun[2] - along * moon[2],
  ];
  const angle = Math.atan2(-dot(basis.up, across), dot(basis.right, across)) * DEG;
  return norm360(angle + (waxing ? 0 : 180));
}

/**
 * The phone's heading on iOS, made absolute.
 *
 * Safari gives no `deviceorientationabsolute`: its alpha counts from
 * wherever the phone pointed when listening began, and the north comes
 * apart, as `webkitCompassHeading`, the heading of the top of the phone.
 * That heading means nothing once the phone stands upright and beyond, the
 * camera turned to the sky (its top points behind the reader, and the
 * heading flips). So the gap between the two is learned while the phone is
 * held as one reads (tilted by less than 75°, its top pointing ahead), and
 * kept while it is raised: the gyroscope behind alpha does not drift in the
 * minute it takes to find the moon.
 *
 * Returns the gap to add to alpha, or null when this event cannot teach it.
 */
export function alphaOffset(attitude: Attitude, compassHeading: number): number | null {
  if (attitude.beta < -10 || attitude.beta > 75) return null;
  if (Math.abs(attitude.gamma) > 45) return null;
  // The heading of the top of the phone, for this alpha.
  const top = toSky(attitude, [0, 1, 0]);
  if (Math.hypot(top[0], top[1]) < 0.2) return null;
  const heading = norm360(Math.atan2(top[0], top[1]) * DEG);
  // The heading grows as alpha shrinks: the gap that brings this heading to
  // the compass's.
  return norm360(heading - compassHeading);
}

/** A rotation as Android gives it: x, y, z, w, from the phone's frame to the sky's. */
export type Quaternion = readonly [number, number, number, number];

/** A vector turned by a quaternion: v + 2w(u × v) + 2u × (u × v). */
export function turned([x, y, z, w]: Quaternion, v: Vec3): Vec3 {
  const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const u: Vec3 = [x, y, z];
  const t = cross(u, v);
  const tt = cross(u, t);
  return [
    v[0] + 2 * (w * t[0] + tt[0]),
    v[1] + 2 * (w * t[1] + tt[1]),
    v[2] + 2 * (w * t[2] + tt[2]),
  ];
}

/**
 * The turn about the vertical that brings one attitude onto another, to add
 * to its alpha. The phone's attitude comes twice: from the gyroscope and
 * gravity (steady, but counted from anywhere), and with the compass (from
 * the north, but pulled about by any metal). Both agree on the vertical, so
 * this turn is all that separates them. Taken on the three axes and not on
 * the alphas: held upright in landscape, alpha means nothing.
 */
export function northGap(followed: Attitude, toNorth: Attitude | Quaternion): number {
  let [along, across] = [0, 0];
  for (const axis of [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ] as const) {
    const a = toSky(followed, axis);
    const b = "alpha" in toNorth ? toSky(toNorth, axis) : turned(toNorth, axis);
    along += a[0] * b[0] + a[1] * b[1];
    across += a[0] * b[1] - a[1] * b[0];
  }
  return norm360(Math.atan2(across, along) * DEG);
}

/** An angle brought a step toward another, the short way round. */
export function easeAngle(from: number, to: number, weight: number): number {
  const gap = ((to - from + 540) % 360) - 180;
  return norm360(from + gap * weight);
}
