import { sha256Hex } from "./sha256";

const STORAGE_KEY = "pj_guest_id";
/** The secret behind each identifier drawn here, see newProvenGuestId. */
const SECRETS_KEY = "pj_guest_secrets";
/** Emails saisis par l'invité sur cet appareil, voir rememberGuestEmail. */
const EMAILS_KEY = "pj_guest_emails";
/** The local identifiers without a secret, replaced since: their bookings stay ours. */
const RETIRED_KEY = "pj_guest_retired_ids";
/** The random identifier drawn for each email typed here, see guestIdForEmail. */
const EMAIL_IDS_KEY = "pj_guest_email_ids";
/** The chains booked in from this device as a guest, see getGuestSessionIds. */
const SESSIONS_KEY = "pj_guest_sessions";
/** The chains where an identifier left its email, see hasLeftEmail. */
const LEFT_EMAILS_KEY = "pj_guest_left_emails";
/** Au-delà, les plus anciens s'oublient : la liste ne grossit pas sans fin. */
const MAX_GUEST_EMAILS = 5;
/** Identifiers cost a few bytes and losing one loses a booking: a wide bound. */
const MAX_EMAIL_IDS = 50;
const MAX_GUEST_SESSIONS = 200;

// Repli mémoire lorsque localStorage est indisponible (navigation privée,
// tests Node…) : l'identité tient alors le temps de la page, ce qui suffit
// pour réserver puis annuler dans la foulée.
let inMemoryGuestId: string | null = null;
let inMemoryEmails: string[] = [];
let inMemoryEmailIds: [string, string][] = [];
let inMemorySecrets: Record<string, string> = {};
let inMemoryLeftEmails: string[] = [];

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // localStorage unavailable: what is kept in memory lasts for the page.
  }
}

/** An email as it is compared and stored: one spelling for one address. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Whether what was typed can be an address. The same loose test as the rule
 * on `guestContacts` (firestore.rules): one that fails here would have the
 * whole booking refused there.
 */
export function looksLikeEmail(email: string): boolean {
  const value = normalizeEmail(email);
  return value.length <= 254 && /^[^@\s]+@[^@\s]+$/.test(value);
}

/**
 * A public identifier for a guest the owner of the chain signs up: random, it
 * says nothing about them, and only the owner answers for it.
 */
export function newGuestId(): string {
  return `guest-${crypto.randomUUID()}`;
}

/**
 * Identité locale des invités sans email : un UUID généré côté navigateur et
 * conservé en localStorage. Il sert de `chosenByGuestId` pour que l'invité
 * puisse annuler ses réservations et les rattacher à un compte créé plus tard
 * depuis le même navigateur. Contrairement à l'email, il n'est pas
 * récupérable depuis un autre appareil.
 */
class GuestService {
  /** Renvoie l'identifiant local s'il existe, sans jamais en créer. */
  getLocalGuestId(): string | null {
    try {
      return localStorage.getItem(STORAGE_KEY) || inMemoryGuestId;
    } catch {
      return inMemoryGuestId;
    }
  }

  /** Renvoie l'identifiant local, en le créant et le persistant au besoin. */
  getOrCreateLocalGuestId(): string {
    const existing = this.getLocalGuestId();
    if (existing && this.secretOf(existing)) return existing;

    this.startTrackingSessions();
    // Drawn before identifiers had a secret: nothing proves it is ours, so the
    // next bookings go under a new one.
    if (existing) writeJson(RETIRED_KEY, [...new Set([existing, ...this.getRetiredGuestIds()])]);
    const id = this.newProvenGuestId();
    inMemoryGuestId = id;
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // localStorage indisponible : l'identité restera en mémoire seulement.
    }
    return id;
  }

  /**
   * The public identifier of a guest who gave an email. The email itself used
   * to be the identifier, in a document everyone can read; it now goes to
   * `guestContacts`, which only the chain's owner reads, and the booking
   * carries this random one. It is kept per email: two people booking in turn
   * on the same phone stay two guests.
   */
  guestIdForEmail(email: string): string {
    const address = normalizeEmail(email);
    const known = this.emailIds();
    const found = known.find(([knownEmail]) => knownEmail === address);
    if (found) return found[1];
    const id = this.newProvenGuestId();
    this.startTrackingSessions();
    const next = [[address, id] as [string, string], ...known].slice(0, MAX_EMAIL_IDS);
    inMemoryEmailIds = next;
    writeJson(EMAIL_IDS_KEY, next);
    return id;
  }

  /**
   * An identifier this device can prove is its own: it is the hash of a secret
   * that never leaves the device, but for the rules, which check one against
   * the other (`guestProofs`, firestore.rules).
   */
  private newProvenGuestId(): string {
    const secret = `${crypto.randomUUID()}${crypto.randomUUID()}`;
    const id = `guest-${sha256Hex(secret)}`;
    inMemorySecrets = { ...this.secrets(), [id]: secret };
    writeJson(SECRETS_KEY, inMemorySecrets);
    return id;
  }

  /** The secret of an identifier drawn here, or null: another's, or an older one. */
  secretOf(guestId: string): string | null {
    const secret = Object.entries(this.secrets()).find(([id]) => id === guestId)?.[1];
    return typeof secret === "string" ? secret : null;
  }

  private secrets(): Record<string, string> {
    const stored = readJson(SECRETS_KEY);
    return stored !== null && typeof stored === "object" && !Array.isArray(stored)
      ? (stored as Record<string, string>)
      : inMemorySecrets;
  }

  /** This device's earlier local identifiers, whose bookings are still its own. */
  getRetiredGuestIds(): string[] {
    const stored = readJson(RETIRED_KEY);
    return Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : [];
  }

  /** The identifier already drawn for an email, without drawing one. */
  knownGuestIdForEmail(email: string): string | null {
    const address = normalizeEmail(email);
    return this.emailIds().find(([knownEmail]) => knownEmail === address)?.[1] ?? null;
  }

  private emailIds(): [string, string][] {
    const stored = readJson(EMAIL_IDS_KEY);
    if (!Array.isArray(stored)) return inMemoryEmailIds;
    return stored.filter(
      (entry): entry is [string, string] =>
        Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string",
    );
  }

  /**
   * Whether this device already left the email of `guestId` in a chain. The
   * rules refuse a second contact and do not say whether it was the same: the
   * device has to know on its own.
   */
  hasLeftEmail(sessionId: string, guestId: string): boolean {
    return this.leftEmails().includes(`${sessionId}/${guestId}`);
  }

  rememberLeftEmail(sessionId: string, guestId: string): void {
    const entry = `${sessionId}/${guestId}`;
    inMemoryLeftEmails = [entry, ...this.leftEmails().filter((e) => e !== entry)].slice(
      0,
      MAX_GUEST_SESSIONS,
    );
    writeJson(LEFT_EMAILS_KEY, inMemoryLeftEmails);
  }

  private leftEmails(): string[] {
    const stored = readJson(LEFT_EMAILS_KEY);
    return Array.isArray(stored)
      ? stored.filter((entry): entry is string => typeof entry === "string")
      : inMemoryLeftEmails;
  }

  /** Every identifier this device has booked with, without creating any. */
  getAllGuestIds(): string[] {
    const local = this.getLocalGuestId();
    return [
      ...(local ? [local] : []),
      ...this.getRetiredGuestIds(),
      ...this.emailIds().map(([, id]) => id),
    ];
  }

  /** Has anyone booked (or reported) as a guest from this device? */
  hasGuestIdentity(): boolean {
    return this.getAllGuestIds().length > 0 || this.getGuestEmails().length > 0;
  }

  /**
   * The chains where this device booked as a guest, or null when it cannot
   * tell: its identity is older than this list. Signing in moves those
   * bookings to the account, and used to read every chain to find them.
   */
  getGuestSessionIds(): string[] | null {
    const stored = readJson(SESSIONS_KEY);
    if (!Array.isArray(stored)) return null;
    return stored.filter((id): id is string => typeof id === "string" && id !== "");
  }

  /** Adds a chain to the list, if the list is complete (see above). */
  rememberGuestSession(sessionId: string): void {
    const known = this.getGuestSessionIds();
    if (known === null || known.includes(sessionId)) return;
    // Past the bound, the list no longer tells the whole story: it is given
    // up, and the next sign-in reads every chain, as before.
    if (known.length >= MAX_GUEST_SESSIONS) {
      try {
        localStorage.removeItem(SESSIONS_KEY);
      } catch {
        // Nothing to remove.
      }
      return;
    }
    this.setGuestSessionIds([...known, sessionId]);
  }

  /** What is left to move once an account has taken this device's bookings. */
  setGuestSessionIds(sessionIds: string[]): void {
    writeJson(SESSIONS_KEY, sessionIds);
  }

  /** Before the very first identity: from here on, the list is complete. */
  private startTrackingSessions(): void {
    if (!this.hasGuestIdentity() && this.getGuestSessionIds() === null) this.setGuestSessionIds([]);
  }

  /**
   * The emails this device booked with before they stopped being public
   * identifiers: `chosenByGuestId` holds the email in those bookings, until
   * the clean-up command replaces it (docs/chaines-reservations.md).
   */
  getGuestEmails(): string[] {
    try {
      const raw = localStorage.getItem(EMAILS_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((e): e is string => typeof e === "string" && e !== "")
        : [];
    } catch {
      return inMemoryEmails;
    }
  }

  /** Keeps an email this device books with (the most recent first). */
  rememberGuestEmail(email: string): void {
    const trimmed = email.trim();
    if (!trimmed) return;
    const emails = [trimmed, ...this.getGuestEmails().filter((e) => e !== trimmed)].slice(
      0,
      MAX_GUEST_EMAILS,
    );
    inMemoryEmails = emails;
    try {
      localStorage.setItem(EMAILS_KEY, JSON.stringify(emails));
    } catch {
      // localStorage indisponible : la mémoire tient le temps de la page.
    }
  }
}

export const guestService = new GuestService();
