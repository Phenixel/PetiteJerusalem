import type { ReservationRecord } from "../models/models";

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

/**
 * An entry of the `reservations` array that is a booking: an identifier, a
 * text, and a section that is a whole number, or none (the whole text).
 *
 * The rules only bound the size of the array: anyone can push `null`, a
 * number or an object without a text into it, and a single one of those used
 * to break, for everyone, each screen that goes through the reservations.
 * Every version of the app has written these three fields this way. The other
 * ones are repaired when read (services/sessionDocument.ts), so that a wrong
 * name does not free the place it holds.
 */
export function isReservationShape(value: unknown): value is ReservationRecord {
  if (value === null || typeof value !== "object") return false;
  const { id, textStudyId, section } = value as Record<string, unknown>;
  return (
    isText(id) &&
    id.length <= 200 &&
    isText(textStudyId) &&
    textStudyId.length <= 100 &&
    (section === undefined || Number.isInteger(section))
  );
}
