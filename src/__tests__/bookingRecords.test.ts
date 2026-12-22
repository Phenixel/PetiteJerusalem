// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  bookingsById,
  changedIds,
  changedMoreThanBookings,
  documentOf,
  judge,
  restoreList,
  type Booking,
  type Refusal,
  type Writer,
} from "../../functions/src/bookingRecords";
import { bookingDocument } from "../services/bookingDocuments";

/** The list everyone writes, held to the documents only a holder writes. */

const GUEST_ID = `guest-${"ab".repeat(32)}`;
const NOW = Date.parse("2026-12-22T10:00:00Z");
const entry = (over: Record<string, unknown> = {}): Booking => ({
  id: "r1",
  textStudyId: "103",
  section: 1,
  chosenByGuestId: GUEST_ID,
  chosenByName: "Rivka",
  isCompleted: false,
  createdAt: "2026-12-22T09:00:00.000Z",
  ...over,
});
const byAccount = (over: Record<string, unknown> = {}) =>
  entry({ chosenByGuestId: undefined, chosenById: "u1", ...over });

const server: Writer = { isTrusted: true, isAnonymous: false, uid: null };
const anonymous: Writer = { isTrusted: false, isAnonymous: true, uid: null };
const account = (uid: string | null): Writer => ({ isTrusted: false, isAnonymous: false, uid });

const decide = (
  states: { before?: Booking; after?: Booking; document?: Record<string, unknown> },
  writer: Writer,
) => judge("r1", states, writer, "owner", NOW);

describe("a booking that a write changed", () => {
  const read = { isCompleted: true };

  it("is agreed when its document says the same", () => {
    const after = entry(read);
    expect(decide({ before: entry(), after, document: documentOf(after) }, anonymous)).toEqual({
      kind: "agreed",
    });
    expect(decide({ before: entry() }, anonymous).kind).toBe("unbacked");
  });

  it("goes back to its document when only its holder could have written it", () => {
    const document = documentOf(entry());
    for (const writer of [anonymous, account("u2"), account(null)]) {
      for (const after of [entry({ chosenByName: "x" }), entry(read), undefined]) {
        expect(decide({ before: entry(), after, document }, writer)).toEqual({
          kind: "refused",
          entry: document,
        });
      }
    }
    const ofAccount = documentOf(byAccount());
    expect(decide({ after: byAccount(read), document: ofAccount }, anonymous)).toEqual({
      kind: "refused",
      entry: ofAccount,
    });
  });

  it("is followed by its document when the writer may", () => {
    const document = documentOf(byAccount());
    const after = byAccount(read);
    for (const writer of [server, account("u1"), account("owner")]) {
      expect(decide({ before: byAccount(), after, document }, writer)).toEqual({
        kind: "followed",
        document: documentOf(after),
      });
    }
    expect(decide({ before: byAccount(), document }, server)).toEqual({
      kind: "followed",
      document: null,
    });
    // The first change by an account on an older app gives it a document.
    expect(decide({ after }, account("u1"))).toEqual({
      kind: "followed",
      document: documentOf(after),
    });
  });

  it("is left alone when nobody can tell who wrote it", () => {
    const document = documentOf(byAccount());
    expect(decide({ after: byAccount(read), document }, account("u2")).kind).toBe("unclear");
    expect(decide({ after: byAccount(read), document }, account(null)).kind).toBe("unclear");
    expect(decide({ before: byAccount(), after: byAccount(read) }, account(null)).kind).toBe(
      "unclear",
    );
  });

  it("of an older app's guest has nothing to be compared with", () => {
    const old = { chosenByGuestId: "guest-old" };
    const states = { before: entry(old), after: entry({ ...old, ...read }) };
    for (const writer of [anonymous, account("u2"), server]) {
      expect(decide(states, writer).kind).toBe("unbacked");
    }
  });

  it("of an account is not made up, nor removed, by someone signed out", () => {
    expect(decide({ after: byAccount() }, anonymous)).toEqual({ kind: "refused", entry: null });
    expect(decide({ before: byAccount() }, anonymous)).toEqual({
      kind: "refused",
      entry: byAccount(),
    });
    const abandoned = byAccount({ expiresAt: "2026-12-22T09:59:00.000Z" });
    expect(decide({ before: abandoned }, anonymous).kind).toBe("unbacked");
    expect(decide({ before: byAccount(), after: byAccount(read) }, anonymous)).toEqual({
      kind: "refused",
      entry: byAccount(),
    });
  });

  it("frees an abandoned draw, and not one that still runs", () => {
    const over = (expiresAt: string) => documentOf(entry({ expiresAt }));
    const late = over("2026-12-22T09:59:00.000Z");
    const running = over("2026-12-22T10:01:00.000Z");
    expect(decide({ before: entry(), document: late }, anonymous)).toEqual({
      kind: "followed",
      document: null,
    });
    expect(decide({ before: entry(), document: running }, anonymous).kind).toBe("refused");
  });
});

describe("a booking somebody tries to take", () => {
  const stranger = `guest-${"cd".repeat(32)}`;
  const taken = entry({ chosenByGuestId: stranger });

  it("stays the account's, and the document made for it goes", () => {
    const before = byAccount();
    for (const document of [documentOf(taken), undefined]) {
      expect(decide({ before, after: taken, document }, account(null))).toEqual({
        kind: "refused",
        entry: before,
        planted: true,
      });
    }
    // The document of the account is still there: it is not the one to drop.
    expect(decide({ before, after: taken, document: documentOf(before) }, account(null))).toEqual({
      kind: "refused",
      entry: before,
    });
  });

  it("is not backed by a document made for a second one of the same name", () => {
    const old = entry({ chosenByGuestId: "guest-old" });
    expect(changedIds([old], [old, taken])).toEqual(["r1"]);
    expect(decide({ before: old, after: old, document: documentOf(taken) }, account(null))).toEqual(
      { kind: "refused", entry: old, planted: true },
    );
    const planted: Refusal = { kind: "refused", entry: old, planted: true };
    expect(restoreList([old, taken], [old, taken], new Map([["r1", planted]]))).toEqual([old]);
    // Even when it moved again since: its holder is not the one who writes.
    expect(restoreList([{ ...taken, section: 2 }], [taken], new Map([["r1", planted]]))).toEqual([
      old,
    ]);
  });

  it("is not frozen when the guest has no secret: the owner's document follows them", () => {
    const signedUp = entry({ chosenByGuestId: "guest-0b0f3c52-9c1e-4c55-8d0e-0f5d6f5b1a11" });
    const after = { ...signedUp, isCompleted: true };
    expect(decide({ before: signedUp, after, document: documentOf(signedUp) }, anonymous)).toEqual({
      kind: "followed",
      document: documentOf(after),
    });
  });
});

describe("the list", () => {
  const back = (to: Booking | null) => new Map([["r1", { kind: "refused", entry: to } as Refusal]]);
  const other = entry({ id: "r2", textStudyId: "104" });

  it("changed alone is a reader's write", () => {
    const session = { name: "S", updatedAt: { seconds: 1 }, reservations: [] };
    const booked = { ...session, reservations: [entry()] };
    expect(changedMoreThanBookings(session, booked)).toBe(false);
    expect(changedMoreThanBookings(session, { ...booked, updatedAt: { seconds: 2 } })).toBe(true);
    expect(changedMoreThanBookings(session, { ...booked, cycle: 2 })).toBe(true);
  });

  it("skips what is not a booking, and the day reads of Nichmat", () => {
    const day = entry({ id: "d", textStudyId: "686/12", chosenByGuestId: undefined });
    const list = [null, 12, { id: "x" }, entry({ id: "a/b" }), day, entry()];
    expect([...bookingsById(list).keys()]).toEqual(["r1"]);
    expect(changedIds([entry(), other], [entry({ isCompleted: true }), other, day])).toEqual([
      "r1",
    ]);
  });

  it("gets its bookings back, and keeps what others did", () => {
    const junk = null;
    const after = [entry({ chosenByName: "x" }), junk];
    const current = [...after, other];
    expect(restoreList(current, after, back(entry()))).toEqual([entry(), junk, other]);
    expect(restoreList([other], [], back(entry()))).toEqual([entry(), other]);
    expect(restoreList([entry(), other], [entry(), other], back(null))).toEqual([other]);
  });

  it("leaves a booking that moved again", () => {
    const moved = [entry({ isCompleted: true })];
    expect(restoreList(moved, [entry({ chosenByName: "x" })], back(entry()))).toBe(null);
  });

  it("puts a removed booking back before the one made over it", () => {
    const over = [entry({ id: "r9", chosenByGuestId: "guest-new" })];
    expect(restoreList(over, over, back(entry()))).toEqual([entry(), ...over]);
  });
});

describe("the document of a booking", () => {
  it("is the same for the app and for the server", () => {
    const both = { ...entry({ expiresAt: "x" }), chosenById: "u1" };
    for (const record of [entry(), byAccount(), both]) {
      expect(documentOf(record)).toEqual(bookingDocument(record as never));
    }
  });
});
