/**
 * Addresses that are a key: the studio link (`/studio/<token>`) opens an
 * author's space without an account, so whoever reads the address can act in
 * their name. It must reach neither the analytics nor a message to the team.
 *
 * The token is 64 hexadecimal characters; it is also a folder name in the
 * upload area (`studioUploads/<token>/...`), which Storage quotes in its
 * error messages.
 */

/** What stands for the token in the address bar once the page has read it. */
export const STUDIO_SESSION_SEGMENT = "session";

/** What replaces a secret in anything that leaves the device. */
export const REDACTED = "[private]";

const STUDIO_PATH = /((?:\/|%2F)studio(?:\/|%2F))(?!session(?:$|[/?#&\s"'%]))[^/?#&\s"'%]+/gi;
const UPLOAD_PATH = /((?:studioUploads)(?:\/|%2F))[^/?#&\s"'%]+/gi;
// Measured below rather than here: a lookbehind breaks Safari before 16.4.
const HEXADECIMAL = /[0-9a-f]{64,}/gi;
const TOKEN_LENGTH = 64;

/** The same text without any studio token. */
export function withoutSecrets(text: string): string {
  // The common case, on every property of every event: nothing to look for.
  if (text.length < 9) return text;
  return text
    .replace(STUDIO_PATH, `$1${REDACTED}`)
    .replace(UPLOAD_PATH, `$1${REDACTED}`)
    .replace(HEXADECIMAL, (run) => (run.length === TOKEN_LENGTH ? REDACTED : run));
}

/**
 * The same value with every string it holds redacted, at any depth. Returns
 * the value itself when nothing had to change; never mutates its argument.
 */
export function redactSecrets<T>(value: T, depth = 8): T {
  if (typeof value === "string") return withoutSecrets(value) as T;
  if (!value || typeof value !== "object" || depth === 0) return value;
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item: unknown) => {
      const clean = redactSecrets(item, depth - 1);
      if (clean !== item) changed = true;
      return clean;
    });
    return changed ? (next as T) : value;
  }
  // Dates, blobs and the like carry no address.
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  let copy: Record<string, unknown> | null = null;
  for (const [key, item] of Object.entries(value)) {
    const clean = redactSecrets(item, depth - 1);
    if (clean === item) continue;
    copy ??= { ...(value as Record<string, unknown>) };
    copy[key] = clean;
  }
  return (copy as T | null) ?? value;
}
