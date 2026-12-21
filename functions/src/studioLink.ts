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
