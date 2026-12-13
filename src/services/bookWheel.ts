/**
 * The wheel of books of the bookmarks page: where each one is for a given
 * scrolling (docs/design.md, "Your bookmarks, a wheel of books").
 *
 * The books are the spokes of a wheel nobody draws: each one lies along a
 * radius, its spine turned to the reader, and the hub is off to the side. The
 * one facing the reader is at full size and level; the others, smaller, follow
 * the circle away from it. Scrolling turns the wheel.
 *
 * The wheel has neither beginning nor end: after the last book comes the first,
 * so that there are books on both sides wherever it stops (from LOOP_FROM on:
 * two books are only one after the other).
 *
 * The books are all the same size, and two neighbors never overlap, wherever
 * the wheel stops: the angle between two spokes is the one their sizes ask for
 * at that moment.
 *
 * A pure module: no DOM, so the rule is held by a test.
 */

/** The size of a book on the wheel, as a share of the one in front. */
const FAR_SCALE = 0.56;
/** How fast a book leaves the front: its neighbor is nearly at FAR_SCALE. */
const REACH = 0.62;
/** The daylight between two books, as a share of a book's thickness. */
const GAP = 0.2;
/** The light on a book of the wheel, the one in front having all of it. */
const FAR_LIGHT = 0.78;
/** Only the near half of the wheel shows: it fades out between these angles. */
const FADE_FROM = 1.25;
const FADE_TO = Math.PI / 2;
/** From how many books on the wheel closes on itself. */
const LOOP_FROM = 3;
/** A book goes out over the last pixels before the edge of its room. */
const EDGE_FADE = 28;

export interface WheelSize {
  /** The book in front, in pixels. */
  width: number;
  height: number;
  /** From the hub to the middle of a book. */
  radius: number;
  /** Half of the height the books may take. */
  half: number;
}

export interface WheelPlace {
  /** The middle of the book, in pixels from the middle of the one in front. */
  x: number;
  y: number;
  /** The turn of its spoke, in radians: negative above, positive below. */
  angle: number;
  scale: number;
  opacity: number;
}

/** What fits: the size of the books and of their circle for a given room. */
export function wheelSize(roomWidth: number, roomHeight: number): WheelSize {
  const width = Math.round(Math.max(200, Math.min(440, roomWidth - 76, roomHeight * 0.48)));
  const height = Math.round(width * 0.235);
  // Half of the circle fits in the height when it can: that is what lets one
  // guess it. Never so small that the books would meet at the hub.
  const radius = Math.round(Math.max(roomHeight * 0.47, width * 0.95));
  return { width, height, radius, half: roomHeight / 2 };
}

export const wheelLoops = (count: number): boolean => count >= LOOP_FROM;

const modulo = (n: number, count: number): number => ((n % count) + count) % count;

/** The book in front at this notch of the scrolling. */
export function bookAt(notch: number, count: number): number {
  return wheelLoops(count) ? modulo(notch, count) : Math.min(count - 1, Math.max(0, notch));
}

/**
 * The way from the front to a book, in books: negative above, positive below.
 * On a closed wheel, the shorter way, and one more book below than above when
 * they cannot be shared equally.
 */
export function wayTo(index: number, position: number, count: number): number {
  if (!wheelLoops(count)) return index - Math.min(count - 1, Math.max(0, position));
  const above = Math.floor((count - 1) / 2) + 0.5;
  return modulo(index - position + above, count) - above;
}

/** How much a book `distance` books away is in front, from 1 to 0. */
function presence(distance: number): number {
  return Math.exp(-((distance / REACH) ** 2));
}

/** The size of a book `distance` books away from the front. */
export function wheelScale(distance: number): number {
  return FAR_SCALE + (1 - FAR_SCALE) * presence(distance);
}

/** The angle two neighbors need so as not to touch. */
function spread(a: number, b: number, { width, height, radius }: WheelSize): number {
  // Two spokes are closest at the inner end of the shorter one: further in,
  // it is no longer there; further out, they move apart.
  const inner = radius - (width * Math.min(a, b)) / 2;
  const half = (scale: number) => Math.asin(Math.min(1, (height * scale) / 2 / inner));
  return half(a) + half(b) + (height * GAP * Math.min(a, b)) / inner;
}

/**
 * The place of every book when `position` (a notch of the scrolling, or a point
 * between two) faces the reader. `turn`: what is left of the turn of the
 * arrival.
 */
export function wheelPlaces(
  count: number,
  position: number,
  size: WheelSize,
  turn = 0,
): WheelPlace[] {
  const ways = Array.from({ length: count }, (_, index) => wayTo(index, position, count));
  // From the top to the bottom, each spoke against the previous one.
  const order = ways.map((_, index) => index).sort((a, b) => ways[a] - ways[b]);
  const angles: number[] = Array(count).fill(0);
  for (let rank = 1; rank < count; rank += 1) {
    const [above, below] = [order[rank - 1], order[rank]];
    angles[below] = angles[above] + spread(wheelScale(ways[above]), wheelScale(ways[below]), size);
  }
  // The front is on a book, or between the two that surround it.
  const before = order.filter((index) => ways[index] <= 0).pop() ?? order[0];
  const after = order.find((index) => ways[index] > 0) ?? before;
  const front =
    count === 0 ? 0 : angles[before] + (angles[after] - angles[before]) * Math.abs(ways[before]);

  return ways.map((way, index) => {
    const angle = angles[index] - front + turn;
    const scale = wheelScale(way);
    const light = FAR_LIGHT + (1 - FAR_LIGHT) * presence(way);
    const far = share((FADE_TO - Math.abs(angle)) / (FADE_TO - FADE_FROM));
    // A book goes out before it reaches the edge, never cut by it, nor over
    // the title: how far its outer end goes up or down, corner included.
    const tip =
      (size.radius + (size.width * scale) / 2) * Math.abs(Math.sin(angle)) +
      ((size.height * scale) / 2) * Math.cos(angle);
    const edge = share((size.half - tip) / EDGE_FADE);
    // Where the wheel closes, a book leaves at one end and enters at the other.
    const seam = wheelLoops(count) ? share((count / 2 - Math.abs(way - seamOf(count))) * 2) : 1;
    return {
      x: size.radius * (Math.cos(angle) - 1),
      y: size.radius * Math.sin(angle),
      angle,
      scale,
      opacity: light * far * edge * seam,
    };
  });
}

const share = (value: number): number => Math.min(1, Math.max(0, value));

/** The middle of the ways of a closed wheel: half a book lower when even. */
const seamOf = (count: number): number => (count % 2 === 0 ? 0.5 : 0);
