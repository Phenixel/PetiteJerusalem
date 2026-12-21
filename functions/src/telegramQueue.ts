/**
 * Who works on a Telegram submission, and when it is taken up again
 * (telegram.ts). Pure module, tested from the app's suite.
 *
 * A submission is `pending`, then `processing` while a function holds it, and
 * ends `done` or `failed`. The function can be cut in the middle: the hold
 * then runs out, and another one takes over, `MAX_TRIES` times at most.
 */

export type SubmissionState = {
  status: string;
  /** When the current holder took it, in milliseconds. */
  claimedAt?: number;
  tries?: number;
  /** When it was created, for one that no function ever took. */
  createdAt?: { toMillis?: () => number };
};

export const MAX_TRIES = 3;

/** Past the longest a function can run (540 s), its holder is gone. */
export const HOLD_MS = 11 * 60_000;

export type Claim = {
  update: { status: "processing"; claimedAt: number; tries: number };
  lastTry: boolean;
  /** Cut at every try, the last one included: only the author is left to tell. */
  giveUp: boolean;
};

/** The hold on a submission, or null when it is finished or someone has it. */
export function claim(state: SubmissionState, now: number): Claim | null {
  if (state.status !== "pending" && state.status !== "processing") return null;
  if (state.status === "processing" && now - (state.claimedAt ?? 0) < HOLD_MS) return null;
  const tries = (state.tries ?? 0) + 1;
  return {
    update: { status: "processing", claimedAt: now, tries },
    lastTry: tries >= MAX_TRIES,
    giveUp: tries > MAX_TRIES,
  };
}

/**
 * Older than this, a submission is no longer taken up by itself: its author
 * has probably sent the lesson again. `admin.mjs etat` lists it.
 */
export const RETRY_WINDOW_MS = 24 * 60 * 60_000;

/** Left behind lately: its holder is gone, or none ever came. */
export function isStuck(state: SubmissionState, now: number): boolean {
  const createdAt = state.createdAt?.toMillis?.() ?? 0;
  if (now - createdAt > RETRY_WINDOW_MS) return false;
  const since = state.claimedAt ?? createdAt;
  // One waiting for its second try needs no longer wait: the retry runs
  // every ten minutes. One never taken may be on its way to its function.
  if (state.status === "pending" && state.claimedAt) return true;
  return now - since >= HOLD_MS;
}
