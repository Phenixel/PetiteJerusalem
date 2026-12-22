import { describe, expect, it } from "vitest";
import {
  claim,
  HOLD_MS,
  isStuck,
  MAX_TRIES,
  RETRY_WINDOW_MS,
  type SubmissionState,
} from "../../functions/src/telegramQueue";

const T = Date.UTC(2026, 11, 22, 10);
const at = (ms: number) => ({ toMillis: () => ms });

describe("a Telegram submission", () => {
  it("is held by one function at a time", () => {
    const first = claim({ status: "pending" }, T)!;
    expect(first.update).toEqual({ status: "processing", claimedAt: T, tries: 1 });
    expect(claim(first.update, T + HOLD_MS - 1)).toBeNull();
    expect(claim(first.update, T + HOLD_MS)?.update.tries).toBe(2);
  });

  it("is never taken once finished", () => {
    for (const status of ["done", "failed"]) expect(claim({ status }, T)).toBeNull();
  });

  it("ends after its last try, even when every one was cut", () => {
    let state: SubmissionState = { status: "pending" };
    let now = T;
    for (let i = 1; i <= MAX_TRIES; i += 1) {
      const held = claim(state, now)!;
      expect(held.giveUp).toBe(false);
      expect(held.lastTry).toBe(i === MAX_TRIES);
      state = held.update;
      now += HOLD_MS;
    }
    expect(claim(state, now)?.giveUp).toBe(true);
  });

  it("is stuck when its holder is gone or never came, not before", () => {
    const createdAt = at(T);
    expect(isStuck({ status: "pending", createdAt }, T + 60_000)).toBe(false);
    expect(isStuck({ status: "pending", createdAt }, T + HOLD_MS)).toBe(true);
    // A try that failed by itself gave it back: no need to wait longer.
    expect(isStuck({ status: "pending", claimedAt: T, createdAt }, T + 1000)).toBe(true);
    expect(isStuck({ status: "processing", claimedAt: T, createdAt }, T + 1000)).toBe(false);
  });

  it("left from another time is not published by surprise", () => {
    const old = { status: "processing", createdAt: at(T - RETRY_WINDOW_MS - 1) };
    expect(isStuck(old, T)).toBe(false);
  });
});
