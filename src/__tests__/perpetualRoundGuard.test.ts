// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  MAX_READS_PER_WRITE,
  PERPETUAL_FIRST_TEXT_ID,
  implausibleRound,
  isMassRewrite,
  rememberRewrites,
  rewrittenBookings,
  roundReservations,
  undoRewrite,
  type RewrittenBooking,
} from "../../functions/src/perpetualRound";
import { roundReaders, roundToRestore } from "../../scripts/lib/perpetual-rounds.mjs";

/**
 * What protects a round of the perpetual chain (docs/chaine-perpetuelle.md):
 * the rules cannot look inside the reservations, the Cloud Function does.
 */

const MINUTE = 60_000;
const start = new Date("2026-12-01T10:00:00Z");
const at = (minutes: number) => start.getTime() + minutes * MINUTE;

const read = (n: number, reader = "g1", over: Record<string, unknown> = {}) => ({
  id: `r${n}`,
  textStudyId: String(PERPETUAL_FIRST_TEXT_ID + n),
  section: 1,
  isCompleted: true,
  chosenByGuestId: reader,
  ...over,
});
const reads = (from: number, to: number, reader?: string) =>
  Array.from({ length: to - from }, (_, i) => read(from + i, reader));
const roundOf = (readers: number) => ({
  cycleStartedAt: start,
  reservations: Array.from({ length: 150 }, (_, n) => read(n, `g${n % readers}`)),
});

describe("a round nobody can have read", () => {
  it("is not counted: too soon, or too few readers for the time", () => {
    expect(implausibleRound(roundOf(1), at(20))).toContain("1 reader");
    expect(implausibleRound(roundOf(150), at(4))).toContain("150 reader");
    expect(implausibleRound(roundOf(3), at(10))).not.toBeNull();
  });

  it("counts the rounds people do read, alone or all at once", () => {
    expect(implausibleRound(roundOf(1), at(90))).toBeNull();
    expect(implausibleRound(roundOf(12), at(5))).toBeNull();
    expect(implausibleRound(roundOf(40), at(3 * 24 * 60))).toBeNull();
  });

  it("reads the dates of Firestore, and lets a chain without a start date go on", () => {
    const stamp = { toMillis: () => start.getTime() };
    expect(implausibleRound({ ...roundOf(1), cycleStartedAt: stamp }, at(1))).not.toBeNull();
    expect(implausibleRound({ ...roundOf(1), cycleStartedAt: undefined }, at(1))).toBeNull();
  });
});

const changedBetween = (before: unknown, after: unknown) =>
  rewrittenBookings({ reservations: before, at: 1 }, { reservations: after, at: 2 });

/** The state of the chain once the event of each write went through the guard. */
function settle(versions: unknown[], order: number[]): unknown {
  let current = versions.at(-1);
  let remembered: RewrittenBooking[] = [];
  for (const i of order) {
    const changed = rewrittenBookings(
      { reservations: versions[i], at: i },
      { reservations: versions[i + 1], at: i + 1 },
      remembered,
    );
    remembered = rememberRewrites(remembered, changed);
    current = undoRewrite(current, changed) ?? current;
  }
  return current;
}

describe("a write that no app makes", () => {
  it("is one that reads, or loses, many psalms at once", () => {
    expect(isMassRewrite(reads(0, 20), reads(0, 150))).toBe(true);
    expect(isMassRewrite(reads(0, 20), [])).toBe(true);
    expect(isMassRewrite(reads(0, 20), reads(100, 120))).toBe(true);
  });

  it("is not reading, unreading, releasing, booking or joining an account", () => {
    const before = [...reads(0, 20), read(20, "g2", { isCompleted: false })];
    const joined = before.map((r) => ({ ...r, chosenByGuestId: undefined, chosenById: "u1" }));
    const booked = Array.from({ length: 100 }, (_, i) =>
      read(30 + i, "g3", { isCompleted: false }),
    );
    expect(isMassRewrite(before, reads(0, 21))).toBe(false);
    expect(isMassRewrite(before, before.slice(1))).toBe(false);
    expect(isMassRewrite(before, joined)).toBe(false);
    expect(isMassRewrite(before, [...before, ...booked])).toBe(false);
    expect(isMassRewrite(reads(0, 20), reads(0, 20 + MAX_READS_PER_WRITE))).toBe(false);
  });

  it("is undone, and what others did since stays", () => {
    const pending = read(20, "g2", { isCompleted: false });
    const before = [...reads(0, 10), pending];
    const after = [...before, ...reads(30, 100, "forged")];
    const theirs = read(120, "g5", { isCompleted: false });
    const current = [
      ...reads(0, 10),
      { ...pending, isCompleted: true },
      ...reads(30, 100, "forged"),
      theirs,
    ];
    expect(undoRewrite(current, changedBetween(before, after))).toEqual([
      ...reads(0, 10),
      { ...pending, isCompleted: true },
      theirs,
    ]);
  });

  it("gives back the psalms a wipe removed, over a place retaken since", () => {
    const before = reads(0, 10);
    const retaken = { ...read(3, "g9", { isCompleted: false }), id: "new" };
    expect(undoRewrite([retaken], changedBetween(before, []))).toEqual(before);
  });

  it("is undone once: the event delivered again changes nothing", () => {
    const before = reads(0, 100);
    const wiped = before.map((r) => ({ ...r, isCompleted: false }));
    const changed = changedBetween(before, wiped);
    const repaired = undoRewrite(wiped, changed)!;
    expect(repaired).toEqual(before);
    expect(undoRewrite([...repaired, ...reads(100, 110)], changed)).toBeNull();
  });

  it("is undone through the hold the server set in between", () => {
    const before = reads(0, 10);
    const wiped = before.map((r) => ({ ...r, isCompleted: false }));
    const held = wiped.map((r) => ({ ...r, expiresAt: "2026-12-02T10:00:00.000Z" }));
    expect(undoRewrite(held, changedBetween(before, wiped))).toEqual(before);
  });

  it.each([[[0, 1, 2]], [[0, 2, 1]], [[1, 0, 2]], [[1, 2, 0]], [[2, 0, 1]], [[2, 1, 0]]])(
    "is undone when several follow each other, their events in the order %j",
    (order) => {
      const first = reads(0, 100);
      const unread = first.map((r) => ({ ...r, isCompleted: false }));
      const long = first.map((r) => ({ ...r, chosenByName: "n".repeat(300) }));
      expect(settle([first, unread, long, reads(0, 9, "x")], order)).toEqual(first);
      // Wiped, put back, wiped again: the good state is also one of the others.
      expect(settle([first, unread, first, unread], order)).toEqual(first);
      expect(settle([first, unread, first, first], order)).toEqual(first);
    },
  );

  it("is remembered within what a document holds", () => {
    const heavy = reads(0, 5000).map((r) => ({ ...r, chosenByName: "é".repeat(200) }));
    const kept = rememberRewrites([], changedBetween(heavy, []));
    expect(kept.length).toBeGreaterThan(150);
    expect(Buffer.byteLength(JSON.stringify(kept))).toBeLessThan(700_000);
  });
});

describe("the copy of a round", () => {
  it("keeps one reservation per psalm, the read one, and nothing else", () => {
    const junk = [null, 12, { textStudyId: "x" }, read(999)];
    const unread = { ...read(1, "g2"), id: "u", isCompleted: false };
    const heavy = read(2, "g1", { chosenByName: "n".repeat(5000), blob: { big: true } });
    const copy = roundReservations([...junk, unread, read(1), heavy], 150);
    expect(copy).toEqual([read(1), { ...read(2), chosenByName: "n".repeat(200) }]);
  });

  it("is put back without the reader left out", () => {
    const round = [...reads(0, 3, "g1"), ...reads(3, 9, "forged")];
    expect(roundReaders(round).map((r) => [r.key, r.read])).toEqual([
      ["guest:forged", 6],
      ["guest:g1", 3],
    ]);
    expect(roundToRestore(round, ["guest:forged"])).toEqual(reads(0, 3, "g1"));
  });
});
