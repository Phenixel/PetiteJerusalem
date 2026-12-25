import { describe, expect, it } from "vitest";
import { placeHeld, placeOfDayRead, startToRecord } from "../../functions/src/nichmatPlaces";
import type { Session, TextStudyReservation } from "../models/models";
import * as app from "../services/nichmatChain";
import { deadlineDayOf } from "../services/dateService";

/**
 * The functions cannot import the app's rules of a Nichmat 40 chain: theirs
 * must give the same answers, or a deleted account would move the forty days.
 */

const entry = (fields: Partial<TextStudyReservation>): TextStudyReservation => ({
  id: "r",
  textStudyId: "686",
  isCompleted: false,
  createdAt: new Date("2026-12-01T10:00:00Z"),
  ...fields,
});
const full = (last: string) =>
  Array.from({ length: 40 }, (_, i) =>
    entry({ section: i + 1, createdAt: new Date(i === 20 ? last : "2026-10-01T10:00:00Z") }),
  );

describe("the server's rules of a Nichmat 40 chain", () => {
  it("know the same places and day reads", () => {
    for (const textStudyId of ["686", "686/1", "686/40", "686/41", "686/0", "103"]) {
      for (const section of [1, 40, 0, 41, undefined]) {
        const r = entry({ textStudyId, section });
        expect(placeHeld(r) !== null).toBe(app.isPlaceRecord(r));
        const counted = app.dayOfRecord(r) !== null && section! >= 1 && section! <= 40;
        expect(placeOfDayRead(r) !== null).toBe(counted);
      }
    }
    for (const odd of [null, 42, "686", {}]) {
      expect([placeHeld(odd), placeOfDayRead(odd)]).toEqual([null, null]);
    }
  });

  it("record the same start and the same last day", () => {
    // 23:30 in Paris is already the next day in Jerusalem; and both changes of hour.
    for (const last of ["2026-12-01T22:30:00Z", "2026-10-24T21:30:00Z", "2027-03-25T22:30:00Z"]) {
      const session = { startsWhenFull: true, reservations: full(last) } as Session;
      const startDay = app.startToRecord(session)!;
      const recorded = startToRecord({
        ...session,
        reservations: session.reservations.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
        })),
      })!;
      expect(recorded).toEqual({ startDay, lastDay: app.deadlineDayFor(startDay) });
      // The app reads that very day back from the instant the server writes.
      const dateLimit = new Date(`${recorded.lastDay}T23:59:59.999Z`);
      expect(deadlineDayOf({ dateLimit, dateLimitDay: recorded.lastDay })).toBe(recorded.lastDay);
    }
  });

  it("record nothing for a chain that waits, or whose start is known", () => {
    const reservations = full("2026-12-01T10:00:00Z");
    expect(startToRecord({ startsWhenFull: true, reservations: reservations.slice(1) })).toBeNull();
    expect(
      startToRecord({ startsWhenFull: true, startDay: "2026-12-02", reservations }),
    ).toBeNull();
    expect(startToRecord({ reservations })).toBeNull();
    expect(startToRecord({ startsWhenFull: true })).toBeNull();
  });
});
