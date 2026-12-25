import { describe, expect, it } from "vitest";
import { rewritesWithoutAccount, withoutAccount } from "../../functions/src/accountRemains";

/**
 * What a deleted account leaves in the chains (functions/src/accountRemains.ts):
 * nothing that names the person, nothing taken from the chain's readers.
 */

const account = { uid: "gone", email: "sarah@mail.fr" };
const booking = (id: string, fields: object) => ({
  id,
  textStudyId: "103",
  isCompleted: false,
  createdAt: "2026-12-01T10:00:00.000Z",
  ...fields,
});

describe("the bookings of a deleted account", () => {
  it("keeps what they read, without them", () => {
    const read = booking("r1", { chosenById: "gone", chosenByName: "Sarah", isCompleted: true });
    expect(withoutAccount([read], account, "deleted-1")).toEqual([
      booking("r1", { chosenByGuestId: "deleted-1", isCompleted: true }),
    ]);
  });

  it("frees what they had not read, for someone else to take", () => {
    const pending = booking("r1", { chosenById: "gone", chosenByName: "Sarah" });
    expect(withoutAccount([pending], account, "deleted-1")).toEqual([]);
  });

  it("finds the bookings an older app filed under their email", () => {
    const old = booking("r1", { chosenByGuestId: " Sarah@Mail.fr", chosenByName: "Sarah" });
    expect(withoutAccount([{ ...old, isCompleted: true }], account, "deleted-1")).toEqual([
      booking("r1", { chosenByGuestId: "deleted-1", isCompleted: true }),
    ]);
    // An address the account never proved to be its own finds nothing.
    expect(withoutAccount([old], { uid: "gone", email: null }, "deleted-1")).toBeNull();
  });

  it("finds what they booked as a guest, under a random identifier", () => {
    const mine = booking("r1", { chosenByGuestId: "guest-1", chosenByName: "Sarah" });
    const known = { ...account, guestIds: new Set(["guest-1"]) };
    expect(withoutAccount([mine], known, "deleted-1")).toEqual([]);
    expect(withoutAccount([mine], account, "deleted-1")).toBeNull();
    // Moved to someone else's account since: it is theirs.
    const moved = { ...mine, chosenById: "someone" };
    expect(withoutAccount([moved], known, "deleted-1")).toBeNull();
  });

  it("frees a Nichmat place with its day reads, which name nobody", () => {
    const place = (id: string, section: number, fields: object) =>
      booking(id, { textStudyId: "686", section, ...fields });
    const day = (id: string, section: number) =>
      booking(id, { textStudyId: "686/1", section, isCompleted: true });
    const mine = place("p7", 7, { chosenById: "gone", chosenByName: "Sarah" });
    const other = place("p8", 8, { chosenById: "someone" });
    const theirDay = day("d8", 8);
    expect(withoutAccount([mine, other, day("d7", 7), theirDay], account, "deleted-1")).toEqual([
      other,
      theirDay,
    ]);
    // An older app can tick the place itself: it is not a reading.
    expect(withoutAccount([{ ...mine, isCompleted: true }], account, "deleted-1")).toEqual([]);
    // Two entries on one place: it stays the other reader's, with its days.
    const shared = place("p7b", 7, { chosenById: "someone" });
    expect(withoutAccount([shared, mine, day("d7", 7)], account, "deleted-1")).toEqual([
      shared,
      day("d7", 7),
    ]);
  });

  it("forgets the rewrites that hold one of theirs", () => {
    const rewrites = [
      { id: "r1", from: booking("r1", { chosenById: "gone" }), to: null, at: 1 },
      { id: "r2", from: booking("r2", { chosenById: "someone" }), to: null, at: 1 },
      { id: "r3", from: null, to: "x", at: 1 },
    ];
    expect(rewritesWithoutAccount(rewrites, account)).toEqual(rewrites.slice(1));
    expect(rewritesWithoutAccount(rewrites.slice(1), account)).toBeNull();
    expect(rewritesWithoutAccount(undefined, account)).toBeNull();
  });

  it("leaves everyone else's as they are, whatever their shape", () => {
    const others = [
      booking("r1", { chosenById: "someone", chosenByName: "Sarah" }),
      booking("r2", { chosenByGuestId: "guest-1", chosenByName: "Sarah" }),
      booking("r3", {}),
      null,
      42,
    ];
    expect(withoutAccount(others, account, "deleted-1")).toBeNull();
    expect(withoutAccount(undefined, account, "deleted-1")).toBeNull();
    const mine = booking("r4", { chosenById: "gone" });
    expect(withoutAccount([...others, mine], account, "deleted-1")).toEqual(others);
  });

  it("has nothing left to do the second time", () => {
    const read = booking("r1", { chosenById: "gone", isCompleted: true });
    const once = withoutAccount([read], account, "deleted-1");
    expect(withoutAccount(once, account, "deleted-2")).toBeNull();
  });
});
