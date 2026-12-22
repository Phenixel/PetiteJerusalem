/**
 * The times of the day (zmanim), computed on the device.
 *
 * No API, no network: `@hebcal/core`, already there for the parasha of the week (see
 * dailyCycles), carries the NOAA solar engine. The times are computed for any date and any
 * point of the globe: once the page is loaded it needs nothing more, and in the native app,
 * whose files are bundled, it opens with the connection cut as well.
 *
 * Position and time zone are two distinct fields: the position comes from the device (or
 * from the Paris fallback), the time zone from the browser. The parts of this service are in
 * `zmanim/`; what imports it from here goes on doing so.
 */
export {
  KNOWN_PLACE_KM,
  describeNearby,
  formatPlaceLabel,
  placeFromCity,
  DEFAULT_PLACE,
  coarsePlace,
  isIsraelPlace,
  isWalledCityPlace,
  type ZmanimPlace,
  type NearbyPlace,
  type PlaceNaming,
  type City,
  type ReminderPlace,
} from "./zmanim/place";
export {
  dayInPlace,
  placeDayAfter,
  placeDayKey,
  placeDayOffset,
  weekdayIn,
  sameCivilDay,
} from "./zmanim/civilDay";
export { zmanimOpinion, setZmanimOpinion, opinionContext } from "./zmanim/opinion";
export {
  localCandleLightingMinutes,
  CANDLE_LIGHTING_CHOICES,
  candleLightingStore,
  candleLightingChoice,
  setCandleLightingChoice,
  candleLightingMinutes,
} from "./zmanim/candles";
export {
  ZMAN_PERIODS,
  roundMinute,
  ZMAN_KEYS,
  ZMAN_ROUNDING,
  computeZmanim,
  zmanimGap,
  nextZman,
  getSunset,
  slihotWindow,
  pastChatzotNight,
  SUNSET_REMINDER_OFFSET_MINUTES,
  sunsetReminderAt,
  type ZmanPeriod,
  type ZmanRounding,
  type ZmanKey,
  type ZmanTime,
  type ZmanimGap,
  type SlihotWindow,
} from "./zmanim/times";
export {
  hebrewDayOf,
  hebrewDateFor,
  hebrewMonthName,
  formatHebrewDate,
  formatHebrewRangeStart,
} from "./zmanim/hebrewDay";
export {
  dayHighlights,
  rochHodechOn,
  festivalsOn,
  cholHamoedOn,
  holidayNamesOn,
  tachanunStatus,
  type TachanunStatus,
} from "./zmanim/holidays";
export {
  restPeriodAt,
  occasionEntryAt,
  nightfallOf,
  restPeriodsNear,
  type RestPeriod,
  type RestLighting,
} from "./zmanim/rest";
export {
  birkatHalevanaWindow,
  moonAge,
  saysBirkatHalevana,
  birkatHalevanaLastDay,
} from "./zmanim/moon";
export { yearCalendar, type CalendarEntry } from "./zmanim/yearCalendar";
export {
  fastAt,
  fastNear,
  chametzAt,
  chametzNear,
  type FastPeriod,
  type ChametzDeadlines,
} from "./zmanim/fasts";
export { formatZmanTime, formatZmanDay, formatMarkerDay, formatCivilDay } from "./zmanim/format";
