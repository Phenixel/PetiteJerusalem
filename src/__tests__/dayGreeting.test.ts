import { describe, expect, it } from "vitest";
import { HDate, months } from "@hebcal/hdate";
import { dayGreetingFor, dayGreetingOn } from "../services/dayGreeting";

/**
 * The greeting of the day on the home page (services/dayGreeting): the
 * wish of Roch Hodech and of the fêtes, on the days themselves only, with
 * the second days of the diaspora.
 */

const civil = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);

describe("dayGreeting", () => {
  it("says 'Hodech tov on both days of Roch Hodech Tevet 5787, during 'Hanouka", () => {
    // December 10 and 11, 2026: 30 Kislev and 1 Tevet (hebcal.com).
    expect(new HDate(civil(2026, 12, 10)).toString()).toBe("30 Kislev 5787");
    expect(dayGreetingFor(civil(2026, 12, 10), false)).toBe("rochHodech");
    expect(dayGreetingFor(civil(2026, 12, 11), false)).toBe("rochHodech");
    // The days of 'Hanouka around it keep the 'Hanouka wish.
    expect(dayGreetingFor(civil(2026, 12, 9), false)).toBe("hanouka");
    expect(dayGreetingFor(civil(2026, 12, 12), false)).toBe("hanouka");
    // The day after the eighth candle is an ordinary day.
    expect(dayGreetingFor(civil(2026, 12, 13), false)).toBeNull();
  });

  it("knows a Roch Hodech of one day and leaves Roch Hachana to its own wish", () => {
    // Tevet has 29 days: Roch Hodech Chevat 5787 is the 1st alone.
    expect(dayGreetingOn(new HDate(29, months.TEVET, 5787), false)).toBeNull();
    expect(dayGreetingOn(new HDate(1, months.SHVAT, 5787), false)).toBe("rochHodech");
    expect(dayGreetingOn(new HDate(1, months.TISHREI, 5788), false)).toBe("tichri");
    expect(dayGreetingOn(new HDate(2, months.TISHREI, 5788), false)).toBe("tichri");
    expect(dayGreetingOn(new HDate(3, months.TISHREI, 5788), false)).toBeNull();
  });

  it("says the wish of the fêtes on their days, not the week that announces them", () => {
    expect(dayGreetingOn(new HDate(10, months.TISHREI, 5788), false)).toBe("kippour");
    expect(dayGreetingOn(new HDate(15, months.TISHREI, 5788), false)).toBe("souccot");
    expect(dayGreetingOn(new HDate(21, months.TISHREI, 5788), false)).toBe("souccot");
    expect(dayGreetingOn(new HDate(22, months.TISHREI, 5788), false)).toBe("hag");
    expect(dayGreetingOn(new HDate(15, months.SHVAT, 5787), false)).toBe("toubichvat");
    expect(dayGreetingOn(new HDate(8, months.NISAN, 5787), false)).toBeNull();
    expect(dayGreetingOn(new HDate(15, months.NISAN, 5787), false)).toBe("pessah");
    expect(dayGreetingOn(new HDate(6, months.SIVAN, 5787), false)).toBe("chavouot");
  });

  it("keeps the second days in the diaspora only", () => {
    expect(dayGreetingOn(new HDate(23, months.TISHREI, 5788), false)).toBe("hag");
    expect(dayGreetingOn(new HDate(23, months.TISHREI, 5788), true)).toBeNull();
    expect(dayGreetingOn(new HDate(22, months.NISAN, 5787), false)).toBe("pessah");
    expect(dayGreetingOn(new HDate(22, months.NISAN, 5787), true)).toBeNull();
    expect(dayGreetingOn(new HDate(7, months.SIVAN, 5787), false)).toBe("chavouot");
    expect(dayGreetingOn(new HDate(7, months.SIVAN, 5787), true)).toBeNull();
  });

  it("finds Pourim in Adar II of a leap year, not in Adar I", () => {
    // 5787 is a leap year.
    expect(HDate.isLeapYear(5787)).toBe(true);
    expect(dayGreetingOn(new HDate(14, months.ADAR_I, 5787), false)).toBeNull();
    expect(dayGreetingOn(new HDate(14, months.ADAR_II, 5787), false)).toBe("pourim");
    expect(dayGreetingOn(new HDate(15, months.ADAR_II, 5787), false)).toBe("pourim");
    expect(HDate.isLeapYear(5788)).toBe(false);
    expect(dayGreetingOn(new HDate(14, months.ADAR_I, 5788), false)).toBe("pourim");
  });
});
