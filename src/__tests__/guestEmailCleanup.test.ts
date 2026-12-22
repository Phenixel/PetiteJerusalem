// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cleanGuestEmails, isTypedGuestId } from "../../scripts/lib/guest-emails.mjs";

/** `session:emails-invites`: no email left in a document everyone can read. */

const RANDOM = "guest-0b0f3c52-9c1e-4c55-8d0e-0f5d6f5b1a11";
const ids = () => {
  let n = 0;
  return () => `guest-new-${++n}`;
};
const booking = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  textStudyId: "103",
  section: 1,
  isCompleted: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});

describe("isTypedGuestId", () => {
  it("tells what a person typed from what the app drew", () => {
    expect(isTypedGuestId("sarah@mail.fr")).toBe(true);
    // The field was never checked: anything typed there was the identifier.
    expect(isTypedGuestId("06 00 00 00 00")).toBe(true);
    expect(isTypedGuestId(RANDOM)).toBe(false);
    expect(isTypedGuestId(`guest-${"a1".repeat(32)}`)).toBe(false);
    expect(isTypedGuestId("deleted-q0_Zb-1xAbCd")).toBe(false);
    expect(isTypedGuestId(undefined)).toBe(false);
    expect(isTypedGuestId("")).toBe(false);
  });
});

describe("cleanGuestEmails", () => {
  it("replaces the emails, one identifier per guest, and keeps the rest", () => {
    const untouched = [booking("a", { chosenByGuestId: RANDOM }), null, 12, booking("n")];
    const plan = cleanGuestEmails(
      [
        booking("s1", { chosenByGuestId: "Sarah@mail.fr", chosenByName: "Sarah" }),
        ...untouched,
        booking("s2", { chosenByGuestId: " sarah@mail.fr", chosenByName: "Sarah" }),
        booking("d1", { chosenByGuestId: "david@mail.fr", expiresAt: "x" }),
      ],
      [],
      ids(),
    )!;
    expect(plan.reservations).toEqual([
      booking("s1", { chosenByGuestId: "guest-new-1", chosenByName: "Sarah" }),
      ...untouched,
      booking("s2", { chosenByGuestId: "guest-new-1", chosenByName: "Sarah" }),
      booking("d1", { chosenByGuestId: "guest-new-2", expiresAt: "x" }),
    ]);
    expect(plan.contacts).toEqual([
      { guestId: "guest-new-1", email: "sarah@mail.fr" },
      { guestId: "guest-new-2", email: "david@mail.fr" },
    ]);
    expect(JSON.stringify(plan.reservations)).not.toContain("@");
  });

  it("reuses the identifier an email already has, and is idempotent", () => {
    const known = [{ guestId: RANDOM, email: "sarah@mail.fr" }];
    const plan = cleanGuestEmails(
      [booking("s1", { chosenByGuestId: "sarah@mail.fr" })],
      known,
      ids(),
    )!;
    expect(plan.contacts).toEqual([]);
    expect(plan.reservations[0].chosenByGuestId).toBe(RANDOM);
    expect(cleanGuestEmails(plan.reservations, known, ids())).toBeNull();
  });

  it("drops the email left on an account's booking", () => {
    const plan = cleanGuestEmails(
      [booking("s1", { chosenById: "u1", chosenByGuestId: "sarah@mail.fr" })],
      [],
      ids(),
    )!;
    expect(plan.reservations).toEqual([booking("s1", { chosenById: "u1" })]);
    expect(plan.contacts).toEqual([]);
  });

  it("has nothing to do on a session without emails, or without bookings", () => {
    expect(cleanGuestEmails([booking("a", { chosenByGuestId: RANDOM })], [], ids())).toBeNull();
    expect(cleanGuestEmails(undefined, [], ids())).toBeNull();
  });
});
