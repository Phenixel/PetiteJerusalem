/**
 * How often a caller may do something, counted in Firestore so that every
 * instance of a function shares the count, and by an address the caller
 * cannot choose. See docs/feedback.md, "How sending is limited".
 *
 * Counters live in `rateLimits/{hash}`: a number and the date it stops being
 * useful (`expiresAt`, swept by the collection's TTL policy). The id is a
 * hash of the rule, the window and the key: no address is written anywhere.
 *
 * No import of firebase-functions here: the logic is tested from
 * functions/test/rateLimit.test.ts.
 */
import { createHash } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import { Timestamp, type Firestore } from "firebase-admin/firestore";

export const RATE_COLLECTION = "rateLimits";

/** At most `max` times per window of `windowMs`, for one `key`. */
export interface RateRule {
  /** What is counted ("support:address"): two scopes never share a count. */
  scope: string;
  /** Who is counted: an address, an account, or "all" for everyone together. */
  key: string;
  max: number;
  windowMs: number;
}

export interface RateLimiter {
  /**
   * Counts one more on every rule, or on none if one of them is used up:
   * returns that rule, null when the caller may go on.
   */
  consume(rules: RateRule[]): Promise<RateRule | null>;
}

// ---- Who is calling -----------------------------------------------------------

/** Addresses of a private network: a hop inside Google, never a visitor. */
function isInternal(address: string): boolean {
  if (isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  }
  return address === "::1" || /^f[cd]/i.test(address) || /^fe[89ab]/i.test(address);
}

/** The first four groups of an IPv6 address: one home or phone holds a whole /64. */
function ipv6Network(address: string): string {
  const [head, tail = ""] = address.split("%")[0].split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const missing = address.includes("::") ? Math.max(0, 8 - left.length - right.length) : 0;
  return [...left, ...Array<string>(missing).fill("0"), ...right]
    .slice(0, 4)
    .map((group) => parseInt(group || "0", 16).toString(16))
    .join(":");
}

function normalize(entry: string): string | null {
  const address = entry.trim().replace(/^::ffff:(?=\d+\.)/i, "");
  if (isIPv4(address)) return address;
  return isIPv6(address) ? address : null;
}

/**
 * The address of the caller, from `X-Forwarded-For`.
 *
 * Every proxy appends the address it was called from, so the list is read
 * from the END: the last entry is the one Google's front end added. Use this
 * rather than `req.ip`, which does not read it that way.
 *
 * - Called directly (`*.cloudfunctions.net`, `*.run.app`: what the app's
 *   callables do), the last entry is the visitor.
 * - Through Firebase Hosting (`/mcp`), it is the address Hosting calls from,
 *   shared by many visitors: a rule for a path behind Hosting is therefore
 *   sized as a limit shared by everyone.
 *
 * Private addresses at the end (a hop inside Google) are skipped: a caller
 * cannot add anything there. Null when there is no readable address.
 */
export function callerAddress(forwardedFor: string | string[] | undefined): string | null {
  const header = Array.isArray(forwardedFor) ? forwardedFor.join(",") : (forwardedFor ?? "");
  const entries = header.split(",").slice(-10);
  for (const entry of entries.reverse()) {
    const address = normalize(entry);
    // Something unreadable where Google writes an address: stop there rather
    // than read on into what the caller wrote.
    if (!address) return null;
    if (!isInternal(address)) return isIPv6(address) ? `${ipv6Network(address)}::/64` : address;
  }
  return null;
}

/**
 * What the address belongs to, for a limit over a day: an IPv6 `/48`, which
 * one customer may hold whole; an IPv4 address stands for itself.
 */
export function callerSite(address: string): string {
  return address.endsWith("::/64") ? `${address.split(":").slice(0, 3).join(":")}::/48` : address;
}

// ---- Counting -----------------------------------------------------------------

interface Slot {
  id: string;
  rule: RateRule;
  endsAt: number;
}

function slotOf(rule: RateRule, now: number): Slot {
  const start = Math.floor(now / rule.windowMs) * rule.windowMs;
  const id = createHash("sha256")
    .update(JSON.stringify([rule.scope, start, rule.key]))
    .digest("hex");
  return { id, rule, endsAt: start + rule.windowMs };
}

/** What an instance remembers of the refusals, to refuse again without a read. */
const REFUSED_MAX = 1000;

function refusalMemory() {
  const refused = new Map<string, number>();
  return {
    has: (slot: Slot) => refused.has(slot.id),
    add(slot: Slot, now: number) {
      if (refused.size >= REFUSED_MAX) {
        for (const [id, endsAt] of refused) if (endsAt <= now) refused.delete(id);
        if (refused.size >= REFUSED_MAX) refused.clear();
      }
      refused.set(slot.id, slot.endsAt);
    },
  };
}

/** Few tries: a call that cannot be counted quickly is part of a flood. */
const TRIES = { maxAttempts: 3 };

/** gRPC codes of a transaction that lost to others: ABORTED, and its timeout. */
const CONTENTION_CODES = new Set<unknown>([10, 4]);

export function firestoreRateLimiter(
  db: Firestore,
  now: () => number = Date.now,
  onError: (error: unknown) => void = (error) => console.error("rate limit not counted", error),
): RateLimiter {
  const refused = refusalMemory();
  return {
    async consume(rules) {
      const at = now();
      const slots = rules.map((rule) => slotOf(rule, at));
      const known = slots.find((slot) => refused.has(slot));
      if (known) return known.rule;
      const refs = slots.map((slot) => db.collection(RATE_COLLECTION).doc(slot.id));
      try {
        return await db.runTransaction(async (tx) => {
          const snaps = await tx.getAll(...refs);
          const counts = snaps.map((snap) => Number(snap.get("count")) || 0);
          const full = slots.find((slot, i) => counts[i] >= slot.rule.max);
          if (full) {
            refused.add(full, at);
            return full.rule;
          }
          slots.forEach((slot, i) =>
            tx.set(refs[i], {
              scope: slot.rule.scope,
              count: counts[i] + 1,
              expiresAt: Timestamp.fromMillis(slot.endsAt),
            }),
          );
          return null;
        }, TRIES);
      } catch (error) {
        // Many calls fighting over one counter is what a flood looks like:
        // they are refused. Any other failure lets the call through, a limit
        // that cannot be counted must not close the door on everyone.
        if (CONTENTION_CODES.has((error as { code?: unknown } | null)?.code)) return rules[0];
        onError(error);
        return null;
      }
    },
  };
}

/** The same in memory: the tests, and what is not worth a write. */
export function memoryRateLimiter(now: () => number = Date.now, maxKeys = 5000): RateLimiter {
  const counts = new Map<string, { count: number; endsAt: number }>();
  return {
    async consume(rules) {
      const at = now();
      const slots = rules.map((rule) => slotOf(rule, at));
      const full = slots.find((slot) => (counts.get(slot.id)?.count ?? 0) >= slot.rule.max);
      if (full) return full.rule;
      if (counts.size >= maxKeys) {
        for (const [id, slot] of counts) if (slot.endsAt <= at) counts.delete(id);
        if (counts.size >= maxKeys) counts.clear();
      }
      for (const slot of slots) {
        const count = (counts.get(slot.id)?.count ?? 0) + 1;
        counts.set(slot.id, { count, endsAt: slot.endsAt });
      }
      return null;
    },
  };
}
