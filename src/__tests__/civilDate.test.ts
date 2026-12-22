import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import cities from "../datas/cities.json";
import { civilDateIn, civilDateKey, civilDateTimeIn } from "../services/civilDate";
import { resetIntlCache } from "../services/intlCache";
import {
  dayInPlace,
  formatHebrewDate,
  hebrewDateFor,
  placeDayAfter,
  placeDayKey,
  yearCalendar,
  type ZmanimPlace,
} from "../services/zmanimService";

/**
 * The civil day of a place, read from what `Intl` says and not from how it
 * writes it.
 *
 * /calendrier/pessah failed to open on Samsung Internet 21 (« Invalid Date »,
 * then « Cannot read properties of undefined (reading 'abs') », PostHog,
 * December 21, 2026). That browser is Chromium 110, whose locale data (ICU
 * 72) wrote an en-CA date "12/21/2026" where it was cut at its hyphens. That
 * engine is played here: `format` answers as it did, the parts are untouched.
 */
const paris: ZmanimPlace = {
  source: "city",
  latitude: 48.8566,
  longitude: 2.3522,
  tzid: "Europe/Paris",
  city: "Paris",
};
const evening = new Date("2026-12-21T21:31:43Z");

const realFormat = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, "format")!;

function playIcu72(): void {
  Object.defineProperty(Intl.DateTimeFormat.prototype, "format", {
    configurable: true,
    get(this: Intl.DateTimeFormat) {
      const write = realFormat.get!.call(this) as (date?: Date | number) => string;
      if (this.resolvedOptions().locale !== "en-CA") return write;
      return (date?: Date | number) =>
        write(date).replace(/^(\d{4})-(\d{2})-(\d{2})$/, (_, y, m, d) => `${+m}/${+d}/${y}`);
    },
  });
}

beforeEach(() => resetIntlCache());
afterEach(() => {
  Object.defineProperty(Intl.DateTimeFormat.prototype, "format", realFormat);
  resetIntlCache();
  vi.restoreAllMocks();
});

describe("the civil day of a place", () => {
  it("is read on an engine that writes en-CA dates with slashes", () => {
    playIcu72();
    expect(new Intl.DateTimeFormat("en-CA", { timeZone: "UTC" }).format(evening)).toBe(
      "12/21/2026",
    );

    expect(dayInPlace(paris, evening).getTime()).toBe(new Date(2026, 11, 21, 12).getTime());
    expect(placeDayKey(paris, evening)).toBe("2026-12-21");
    expect(placeDayKey(paris, placeDayAfter(paris, evening, 11))).toBe("2027-01-01");
    expect(formatHebrewDate(hebrewDateFor(paris, evening, evening), "fr")).toBe("12 Tévet 5787");
    expect(yearCalendar(paris, 5787, "fr").length).toBeGreaterThan(10);
  });

  it("is that of the place, not of the instant's Greenwich day", () => {
    expect(civilDateKey(civilDateIn("Pacific/Auckland", evening))).toBe("2026-12-22");
    expect(civilDateKey(civilDateIn("America/New_York", evening))).toBe("2026-12-21");
  });

  it("counts midnight as hour 0, even where the engine writes 24", () => {
    const midnight = Date.UTC(2026, 11, 20, 23);
    expect(civilDateTimeIn("Europe/Paris", midnight)).toEqual({
      year: 2026,
      month: 12,
      day: 21,
      hour: 0,
      minute: 0,
    });
    const parts = Intl.DateTimeFormat.prototype.formatToParts;
    vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts").mockImplementation(function (
      this: Intl.DateTimeFormat,
      date,
    ) {
      return parts
        .call(this, date)
        .map((part) => (part.type === "hour" ? { ...part, value: "24" } : part));
    });
    expect(civilDateTimeIn("Europe/Paris", midnight).hour).toBe(0);
  });
});

describe("the time zones of the catalog", () => {
  /**
   * "Europe/Kyiv" entered the time zone database in August 2022: an engine
   * older than it refuses the name with a RangeError, and the page with it
   * (some readers are on a Chrome 90 web view). The former name is a link
   * kept in every version.
   */
  it("carries no name an older engine does not know", () => {
    const recent = ["Europe/Kyiv", "America/Ciudad_Juarez", "Asia/Qostanay", "America/Nuuk"];
    const zones = new Set((cities as { tz: string }[]).map((city) => city.tz));
    expect(recent.filter((zone) => zones.has(zone))).toEqual([]);
  });
});
