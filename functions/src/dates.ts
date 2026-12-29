/** A Firestore date (Timestamp) or a Date, in milliseconds; null for anything else. */
export function timeOf(value: unknown): number | null {
  if (value instanceof Date) return value.getTime();
  const maybe = value as { toMillis?: () => number } | null | undefined;
  return typeof maybe?.toMillis === "function" ? maybe.toMillis() : null;
}
