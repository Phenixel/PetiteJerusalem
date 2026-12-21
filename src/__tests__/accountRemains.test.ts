import { describe, expect, it } from "vitest";
import { withoutAccount } from "../../functions/src/accountRemains";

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
