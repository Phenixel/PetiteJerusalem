import { months, type HDate } from "@hebcal/core";
import { activeOccasions } from "./dailyCycles";
import { liturgicalDay } from "./nightBounds";
import {
  getSunset,
  hebrewDayOf,
  isIsraelPlace,
  isWalledCityPlace,
  type ZmanimPlace,
} from "./zmanimService";

/**
 * The evenings on which Birkat Hamazon depends on when the meal began.
 *
 * What the day adds to it (Retsé, Yaalé véyavo, Al hanissim) follows the
 * start of the meal, not the hour one blesses: whoever ate on Chabbat and
 * blesses after it is over still mentions Chabbat, "and the same goes for
 * Roch 'Hodech, Pourim and 'Hanouka" (Choul'han 'Aroukh, Ora'h 'Haïm 188, 10;
 * public/texts/halakha/510.json). The reader, though, turns to the next day
 * at sunset (`tefilaHebrewDay`): on those evenings it asks.
 *
 * It asks only when the day that ends carried something the evening no longer
 * says. Two kinds of evenings are left out on purpose:
 *
 * - The entry of Chabbat or of a festival. A meal begun before it is
 *   interrupted by the Kiddouch, and Birkat Hamazon mentions the new day
 *   (271, 4 and 6); it is also a meal often begun before sunset, Chabbat
 *   having been taken on early. Asking would take Retsé away from it. When it
 *   is Chabbat that ends, into a festival, nobody has begun the festival
 *   early: the question is asked.
 * - The entry of a day that only adds (Roch 'Hodech, 'Hanouka, Pourim after an
 *   ordinary day): whoever also ate bread at night mentions the new day
 *   (Michna Beroura 188, 33), so "before" would not settle it.
 *
 * The end of Kippour is not asked about either: nobody was eating.
 */

/**
 * The calendar keys (`when`) Birkat Hamazon adds a passage for. Those left
 * out follow from these (moed, moadim, shabbat-or-moed, migdol, magdil,
 * hanouka and pourim for nissim). Held complete by
 * src/__tests__/mealStart.test.ts.
 */
export const MEAL_ADDITIONS = [
  "shabbat",
  "yom-tov",
  "hol-hamoed",
  "rosh-chodesh",
  "rosh-hashana",
  "pesach",
  "shavuot",
  "sukkot",
  "shemini-atzeret",
  "nissim",
] as const;

export interface MealNight {
  /** The sunset that separates the two days: the hour asked about. */
  sunset: Date;
  /** The Hebrew day the evening opened, as an absolute day: names the night. */
  tonight: number;
}

const isKippour = (hd: HDate): boolean => hd.getMonth() === months.TISHREI && hd.getDate() === 10;

/**
 * The night under way, when Birkat Hamazon reads differently for a meal begun
 * before its sunset; null by day, and on every other night. The night lasts
 * until dawn (services/nightBounds).
 */
export function mealNight(place: ZmanimPlace, now: Date): MealNight | null {
  const day = liturgicalDay(place, now);
  const sunset = getSunset(place, day);
  if (!sunset || now.getTime() < sunset.getTime()) return null;

  const ending = hebrewDayOf(place, day);
  if (isKippour(ending)) return null;
  const tonight = ending.next();
  const said = (hd: HDate) => activeOccasions(hd, isIsraelPlace(place), isWalledCityPlace(place));
  const before = said(ending);
  const after = said(tonight);
  if ((after.has("shabbat") || after.has("yom-tov")) && !before.has("shabbat")) return null;
  if (!MEAL_ADDITIONS.some((key) => before.has(key) && !after.has(key))) return null;
  return { sunset, tonight: tonight.abs() };
}
