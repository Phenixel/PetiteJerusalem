import { HDate, months } from "@hebcal/hdate";
import type { HolidayThemeId } from "./holidayThemes";

/**
 * The greeting of the day on the home page: on Roch Hodech and on the days
 * of a fête, the « Bonjour » or « Bonsoir » above the dashboard gives way to
 * the wish of the day (« 'Hodech tov », « Hag Souccot saméah »...). Owner's
 * request, December 10, 2026, after a user asked to see Roch Hodech on the
 * first page.
 *
 * Only the fête itself, not the days that announce it: the holiday themes
 * (services/holidayThemes) settle in a week or two ahead, a wish does not.
 *
 * `@hebcal/hdate` and not `@hebcal/core`, as for the themes: the date
 * arithmetic is enough, and nothing may pull the zmanim engine before the
 * first render of the home page. For the same reason the day is counted in
 * civil days, not at sunset: the evening that opens Roch Hodech still says
 * « Bonsoir », its last evening still says « 'Hodech tov » until midnight.
 */

/**
 * The wish of the day. The ids of the themes keep their own wish (the
 * `home.holiday.*` strings HolidayGreeting already shows); the others are
 * days without a theme of their own.
 */
export type DayGreetingId = HolidayThemeId | "rochHodech" | "kippour" | "hag";

/** The days of a fête, in the month given, first and last included. */
const between = (hd: HDate, month: number, first: number, last: number): boolean =>
  hd.getMonth() === month && hd.getDate() >= first && hd.getDate() <= last;

/**
 * The wish this Hebrew day calls for, or null on an ordinary day.
 *
 * `israel` decides the second day of the festivals (Souccot's Sim'hat
 * Torah, the eighth day of Pessah, the second day of Chavouot), kept in the
 * diaspora only. Roch Hodech is the same everywhere: the 30th of a month of
 * thirty days and the 1st of the next, except the 1st of Tichri, which is
 * Roch Hachana. When Roch Hodech falls during 'Hanouka (Tevet), Roch Hodech
 * wins: it is the day's own, and the 'Hanouka wish is already written above
 * the dashboard by HolidayGreeting.
 */
export function dayGreetingOn(hd: HDate, israel: boolean): DayGreetingId | null {
  const day = hd.getDate();
  const month = hd.getMonth();
  const year = hd.getFullYear();

  if (between(hd, months.TISHREI, 1, 2)) return "tichri";
  if (between(hd, months.TISHREI, 10, 10)) return "kippour";
  if (between(hd, months.TISHREI, 15, 21)) return "souccot";
  if (between(hd, months.TISHREI, 22, israel ? 22 : 23)) return "hag";
  if (between(hd, months.NISAN, 15, israel ? 21 : 22)) return "pessah";
  if (between(hd, months.SIVAN, 6, israel ? 6 : 7)) return "chavouot";

  if (day === 30 || (day === 1 && month !== months.TISHREI)) return "rochHodech";

  const hanouka = new HDate(25, months.KISLEV, year).abs();
  if (hd.abs() >= hanouka && hd.abs() <= hanouka + 7) return "hanouka";
  if (between(hd, months.SHVAT, 15, 15)) return "toubichvat";
  const adar = HDate.isLeapYear(year) ? months.ADAR_II : months.ADAR_I;
  if (between(hd, adar, 14, 15)) return "pourim";
  return null;
}

/**
 * Is the place in Israel, from the device's time zone: the same rule as the
 * zmanim (isIsraelPlace), read without loading the zmanim engine.
 */
export function deviceInIsrael(): boolean {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone === "Asia/Jerusalem";
  } catch {
    return false;
  }
}

/** The wish of this civil day, on the device's calendar. */
export function dayGreetingFor(
  date: Date,
  israel: boolean = deviceInIsrael(),
): DayGreetingId | null {
  return dayGreetingOn(new HDate(date), israel);
}
