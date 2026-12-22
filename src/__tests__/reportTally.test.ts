import { describe, expect, it } from "vitest";
import {
  EXACT_RECOUNT_LIMIT,
  TRUSTED_AGE_MS,
  isTrustedReporter,
  reportingAccounts,
  tallyReporters,
} from "../../functions/src/reportTally";

/**
 * Who reported a session (functions/src/moderation.ts). Three distinct
 * accounts hide it; guests are shown to the admin but hide nothing, since a
 * guest identifier is forged in one request.
 */
describe("the people behind the reports of a session", () => {
  it("counts each person once, accounts and guests", () => {
    const tally = tallyReporters([
      { reporterId: "u1", reporterGuestId: null },
      { reporterId: "u1", reporterGuestId: null },
      { reporterId: "u2", reporterGuestId: null },
      { reporterId: null, reporterGuestId: "g1" },
      { reporterId: null, reporterGuestId: "g1" },
    ]);
    expect(tally).toEqual({ reporters: 3, accounts: 2 });
  });

  it("lets only accounts weigh in the hiding", () => {
    const guests = Array.from({ length: 50 }, (_, i) => ({
      reporterId: null,
      reporterGuestId: `g${i}`,
    }));
    expect(tallyReporters(guests)).toEqual({ reporters: 50, accounts: 0 });
  });

  it("counts a report with no identity for nobody", () => {
    expect(
      tallyReporters([{}, { reporterId: "", reporterGuestId: "" }, { reporterId: 7 }]),
    ).toEqual({
      reporters: 0,
      accounts: 0,
    });
  });

  it("keeps an account and a guest with the same identifier apart", () => {
    expect(
      tallyReporters([
        { reporterId: "same", reporterGuestId: null },
        { reporterId: null, reporterGuestId: "same" },
      ]),
    ).toEqual({ reporters: 2, accounts: 1 });
  });

  it("gives up the exact recount well above any real session", () => {
    // Three accounts hide a session: the limit must leave them all in sight.
    expect(EXACT_RECOUNT_LIMIT).toBeGreaterThanOrEqual(100);
  });
});

describe("the accounts that weigh in the automatic hiding", () => {
  const NOW = Date.parse("2026-12-21T12:00:00Z");
  const account = (over: object = {}) => ({
    emailVerified: false,
    disabled: false,
    metadata: { creationTime: new Date(NOW - 60_000).toUTCString() },
    ...over,
  });

  it("leaves out an account made on the spot", () => {
    expect(isTrustedReporter(account(), NOW)).toBe(false);
  });

  it("takes a verified email, or an account a week old", () => {
    expect(isTrustedReporter(account({ emailVerified: true }), NOW)).toBe(true);
    const old = { creationTime: new Date(NOW - TRUSTED_AGE_MS).toUTCString() };
    expect(isTrustedReporter(account({ metadata: old }), NOW)).toBe(true);
    const almost = { creationTime: new Date(NOW - TRUSTED_AGE_MS + 60_000).toUTCString() };
    expect(isTrustedReporter(account({ metadata: almost }), NOW)).toBe(false);
  });

  it("leaves out a disabled account, and one without a readable date", () => {
    expect(isTrustedReporter(account({ emailVerified: true, disabled: true }), NOW)).toBe(false);
    expect(isTrustedReporter(account({ metadata: {} }), NOW)).toBe(false);
    expect(isTrustedReporter(account({ metadata: { creationTime: "?" } }), NOW)).toBe(false);
  });

  it("names each account once, guests apart", () => {
    expect(
      reportingAccounts([
        { reporterId: "u1" },
        { reporterId: "u1" },
        { reporterId: null, reporterGuestId: "g1" },
        { reporterId: 4 },
        { reporterId: "u2" },
      ]),
    ).toEqual(["u1", "u2"]);
  });
});
