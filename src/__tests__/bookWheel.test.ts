import { describe, expect, it } from "vitest";
import { bookAt, wayTo, wheelPlaces, wheelSize, type WheelPlace } from "../services/bookWheel";

// The wheel of the bookmarks page (services/bookWheel.ts): wherever it stops,
// the books follow a circle, none covers another, and none is cut or lost.

const PHONE = wheelSize(375, 668);
const DESKTOP = wheelSize(1280, 652);

/** The four corners of a book. */
function corners({ x, y, angle, scale }: WheelPlace, { width, height } = PHONE) {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => {
    const [u, v] = [(i * width * scale) / 2, (j * height * scale) / 2];
    return [x + u * cos - v * sin, y + u * sin + v * cos];
  });
}

/** Two rectangles overlap unless a line along one of their sides parts them. */
function overlap(a: number[][], b: number[][]): boolean {
  return ![a, b].some((box) =>
    [0, 1].some((side) => {
      const axis = [box[side + 1][0] - box[side][0], box[side + 1][1] - box[side][1]];
      const along = (points: number[][]) => points.map(([x, y]) => x * axis[0] + y * axis[1]);
      const [one, two] = [along(a), along(b)];
      return Math.max(...one) < Math.min(...two) || Math.max(...two) < Math.min(...one);
    }),
  );
}

describe("the wheel of books", () => {
  it("never puts a book over another, at any point of the turn", () => {
    for (const size of [PHONE, DESKTOP, wheelSize(320, 420), wheelSize(844, 240)]) {
      for (const count of [2, 3, 8, 40]) {
        for (let position = 0; position <= count; position += 0.1) {
          const seen = wheelPlaces(count, position, size).filter(({ opacity }) => opacity > 0.01);
          const boxes = seen.map((place) => corners(place, size));
          boxes.forEach((box, index) =>
            boxes.slice(index + 1).forEach((other) => expect(overlap(box, other)).toBe(false)),
          );
        }
      }
    }
  });

  it("puts one book in front, level and at full size, and the others smaller", () => {
    for (let front = 0; front < 8; front += 1) {
      const places = wheelPlaces(8, front, PHONE);
      expect(places[front]).toMatchObject({ scale: 1, opacity: 1 });
      expect(places[front].x).toBeCloseTo(0);
      expect(places[front].y).toBeCloseTo(0);
      places.forEach(({ scale }, index) => index !== front && expect(scale).toBeLessThan(0.65));
    }
  });

  it("keeps them all on the same circle", () => {
    for (const { x, y } of wheelPlaces(8, 2.4, PHONE)) {
      expect(Math.hypot(x + PHONE.radius, y)).toBeCloseTo(PHONE.radius);
    }
  });

  it("has neither beginning nor end: the last book is right above the first", () => {
    expect(wayTo(7, 0, 8)).toBe(-1);
    expect(wayTo(0, 7, 8)).toBe(1);
    expect(bookAt(8, 8)).toBe(0);
    expect(bookAt(-1, 8)).toBe(7);
    const turnLater = wheelPlaces(8, 83, PHONE);
    wheelPlaces(8, 3, PHONE).forEach((place, index) =>
      expect(turnLater[index].y).toBeCloseTo(place.y),
    );
  });

  it("stays open with two books, one after the other", () => {
    expect(wayTo(1, 0, 2)).toBe(1);
    expect(wayTo(0, 1, 2)).toBe(-1);
    expect(bookAt(5, 2)).toBe(1);
  });

  it("shows every book of a short wheel, and lets none jump into sight", () => {
    for (const count of [1, 2, 3, 4, 5]) {
      for (let front = 0; front < count; front += 1) {
        for (const { opacity } of wheelPlaces(count, front, PHONE)) {
          expect(opacity).toBeGreaterThan(0.5);
        }
      }
    }
    // Where the wheel closes, a book goes from one end to the other unseen.
    for (const count of [3, 4, 8]) {
      for (let position = 0; position < count; position += 0.01) {
        const before = wheelPlaces(count, position, PHONE);
        wheelPlaces(count, position + 0.01, PHONE).forEach(({ y, opacity }, index) => {
          if (Math.abs(y - before[index].y) > 20) expect(opacity).toBeLessThan(0.05);
        });
      }
    }
  });

  it("lets a book go out before the edge of its room", () => {
    for (const size of [PHONE, DESKTOP]) {
      for (let position = 0; position < 40; position += 0.1) {
        for (const place of wheelPlaces(40, position, size)) {
          if (place.opacity <= 0) continue;
          for (const [, y] of corners(place, size)) expect(Math.abs(y)).toBeLessThan(size.half);
        }
      }
    }
  });

  it("is empty without a book", () => {
    expect(wheelPlaces(0, 0, PHONE)).toEqual([]);
  });
});
