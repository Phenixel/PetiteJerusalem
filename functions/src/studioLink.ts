/**
 * Who a studio link opens (`studioTokens/{token}`), for the studio's
 * callables (studio.ts) and the Telegram bot (telegram.ts): the same rule on
 * both sides, or a link cut for one would still open the other.
 *
 * Pure module: tested from the app's suite (src/__tests__/studioLink.test.ts).
 */

export type StudioAuthor = { auteurId: string; auteurName: string };

function millis(value: unknown): number | null {
  if (value instanceof Date) return value.getTime();
  const maybe = value as { toMillis?: () => number } | null | undefined;
  return typeof maybe?.toMillis === "function" ? maybe.toMillis() : null;
}

/**
 * An address without the key of a studio link. The app removes it itself
 * (src/services/secretLinks.ts), but the versions released before still send
 * it whole. The word left by the app (`/studio/session`) is not a key.
 */
export function withoutStudioKey(address: string): string {
  return address.replace(
    /((?:\/|%2F)studio(?:\/|%2F))(?!session(?:$|[/?#&%]))[^/?#&%]+/gi,
    "$1[private]",
  );
}

/**
 * The author of a link, or null when it is unknown, revoked, incomplete or
 * past its date. The links made before the expiry existed carry no date and
 * keep working until they are renewed.
 */
export function authorOfLink(
  link: Record<string, unknown> | undefined,
  now = Date.now(),
): StudioAuthor | null {
  if (link?.active !== true) return null;
  if (typeof link.auteurId !== "string" || !link.auteurId) return null;
  const expiresAt = millis(link.expiresAt);
  if (expiresAt !== null && expiresAt <= now) return null;
  return {
    auteurId: link.auteurId,
    auteurName:
      typeof link.auteurName === "string" && link.auteurName ? link.auteurName : link.auteurId,
  };
}
