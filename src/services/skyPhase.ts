import { dateTimeFormat } from "./intlCache";
import { computeZmanim, type ZmanimPlace } from "./zmanimService";

/** What the sky looks like at an hour: the dial of the times button (SkyClockIcon). */
export type SkyPhase = "sunrise" | "day" | "sunset" | "night";

/** How long the low sun is shown after it rises and before it sets. */
const LOW_SUN_MS = 45 * 60_000;

/**
 * The sky at `now`, by the times of the chosen place: the sunrise from dawn
 * until the sun has climbed, the sunset from the sun going down until the
 * stars come out, the day and the night between them.
 *
 * Where the sun does not go low enough for a dawn or for the stars (summer
 * nights of the north), the sunrise and the sunset stand in for them, as in
 * nightBounds. On a very short day the low sun never takes more than a
 * quarter of it at each end. Without a sunrise at all (polar day or night),
 * the clock of the place decides: day from 6 to 18.
 */
export function skyPhaseAt(place: ZmanimPlace, now: Date): SkyPhase {
  const times = computeZmanim(place, now);
  const at = (key: string) => times.find((time) => time.key === key)?.date.getTime();
  const sunrise = at("sunrise");
  const sunset = at("sunset");
  if (sunrise === undefined || sunset === undefined) {
    const hour = Number(
      dateTimeFormat("en-GB", {
        hour: "2-digit",
        hourCycle: "h23",
        timeZone: place.tzid,
      }).format(now),
    );
    return hour >= 6 && hour < 18 ? "day" : "night";
  }
  const t = now.getTime();
  const low = Math.min(LOW_SUN_MS, (sunset - sunrise) / 4);
  const dawn = at("alotHaShachar") ?? sunrise;
  const stars = at("tzeit") ?? sunset;
  if (t < dawn || t >= stars) return "night";
  if (t < sunrise + low) return "sunrise";
  if (t < sunset - low) return "day";
  return "sunset";
}
