import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HDate, months } from "@hebcal/core";
import { MEAL_ADDITIONS, mealNight } from "../services/mealStart";
import { DEFAULT_PLACE, getSunset, type ZmanimPlace } from "../services/zmanimService";

/**
 * The evenings on which Birkat Hamazon asks when the meal began (Choul'han
 * 'Aroukh, Ora'h 'Haïm 188, 10). Every evening is named by the Hebrew day
 * that ends at its sunset; the hours are counted from that sunset, so that
 * nothing depends on the time zone of the machine.
 */
const jerusalem: ZmanimPlace = {
  source: "city",
  latitude: 31.769,
  longitude: 35.2163,
  tzid: "Asia/Jerusalem",
  city: "Jérusalem",
};

const noonOf = (hd: HDate) => new Date(hd.greg().setHours(12));
/** `hours` after the sunset that ends this Hebrew day. */
const after = (hd: HDate, hours: number, place: ZmanimPlace = DEFAULT_PLACE) =>
  new Date(getSunset(place, noonOf(hd))!.getTime() + hours * 3_600_000);
const asks = (hd: HDate, place: ZmanimPlace = DEFAULT_PLACE) =>
  mealNight(place, after(hd, 1, place)) !== null;

const day = (d: number, month: number, year = 5787) => new HDate(d, month, year);
/** The first such weekday (0 Sunday, 6 Chabbat) from this day on. */
const weekday = (from: HDate, dow: number): HDate => {
  let hd = from;
  while (hd.getDay() !== dow) hd = hd.next();
  return hd;
};
const ordinary = day(6, months.CHESHVAN);

describe("the evenings when the start of the meal changes Birkat Hamazon", () => {
  it("asks at the end of a day that carried an addition", () => {
    expect(asks(weekday(ordinary, 6))).toBe(true); // Chabbat
    expect(asks(day(1, months.IYYAR))).toBe(true); // Roch 'Hodech
    expect(asks(day(14, months.ADAR_II))).toBe(true); // Pourim
    expect(asks(day(2, months.TISHREI))).toBe(true); // Roch Hachana
    expect(asks(day(23, months.TISHREI))).toBe(true); // Sim'hat Torah
    expect(asks(day(22, months.NISAN))).toBe(true); // Pessah
    expect(asks(day(7, months.SIVAN))).toBe(true); // Chavouot
    expect(asks(day(25, months.KISLEV).add(7, "d"))).toBe(true); // 'Hanouka
  });

  it("asks when Yom Tov gives way to 'Hol haMoed: the passages differ", () => {
    expect(asks(day(16, months.TISHREI))).toBe(true);
  });

  it("asks nothing when both days read the same", () => {
    expect(asks(weekday(ordinary, 1))).toBe(false);
    expect(asks(day(30, months.NISAN))).toBe(false); // Two days of Roch 'Hodech
    expect(asks(day(1, months.TISHREI, 5789))).toBe(false); // Thursday
    expect(asks(day(26, months.KISLEV))).toBe(false);
  });

  it("asks nothing at the entry of Chabbat, even out of Roch 'Hodech or a festival", () => {
    expect(asks(weekday(ordinary, 5))).toBe(false);
    let checked = 0;
    for (let year = 5786; year < 5800; year++) {
      // In the Land of Israel, Chavouot is over when a Friday one ends.
      for (const hd of [day(1, months.TAMUZ, year), day(6, months.SIVAN, year)]) {
        if (hd.getDay() !== 5) continue;
        checked++;
        expect([hd.toString(), asks(hd, jerusalem)]).toEqual([hd.toString(), false]);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("asks nothing at the entry of a festival", () => {
    expect(asks(day(14, months.NISAN, 5786))).toBe(false);
    expect(asks(day(21, months.TISHREI))).toBe(false); // Hochaana Rabba
  });

  it("asks when Chabbat ends into a festival: nobody began the festival early", () => {
    // 5785: the eve of Pessah was a Chabbat.
    const eve = day(14, months.NISAN, 5785);
    expect(eve.getDay()).toBe(6);
    expect(asks(eve)).toBe(true);
  });

  it("asks nothing at the entry of Roch 'Hodech, 'Hanouka or Pourim after an ordinary day", () => {
    expect(asks(day(29, months.NISAN))).toBe(false);
    expect(asks(day(24, months.KISLEV, 5788))).toBe(false);
    expect(asks(day(13, months.ADAR_II, 5786))).toBe(false);
  });

  it("asks nothing at the end of Kippour", () => {
    expect(asks(day(10, months.TISHREI))).toBe(false);
  });

  it("follows the place: Pourim in Jerusalem, the festivals of the Land of Israel", () => {
    expect(asks(day(14, months.ADAR_II), jerusalem)).toBe(false);
    expect(asks(day(15, months.ADAR_II), jerusalem)).toBe(true);
    // Chemini 'Atseret 5789, a Thursday: the diaspora goes on to Sim'hat Torah.
    expect(asks(day(22, months.TISHREI, 5789), jerusalem)).toBe(true);
    expect(asks(day(22, months.TISHREI, 5789))).toBe(false);
  });

  it("lasts from sunset to dawn, past midnight, and names one night", () => {
    const chabbat = weekday(ordinary, 6);
    expect(mealNight(DEFAULT_PLACE, after(chabbat, -0.1))).toBeNull();
    const evening = mealNight(DEFAULT_PLACE, after(chabbat, 0.1))!;
    const late = mealNight(DEFAULT_PLACE, after(chabbat, 9))!;
    expect(evening.tonight).toBe(chabbat.abs() + 1);
    expect(late).toEqual(evening);
    expect(evening.sunset).toEqual(after(chabbat, 0));
    expect(mealNight(DEFAULT_PLACE, after(chabbat, 14))).toBeNull();
  });
});

describe("the additions compared", () => {
  it("are all those the text carries", () => {
    // What follows from the others: a day that has one has its source.
    const derived = ["moed", "moadim", "shabbat-or-moed", "migdol", "magdil", "hanouka", "pourim"];
    const source = readFileSync("public/texts/tefila/birkat-hamazon.json", "utf8");
    const used = new Set([...source.matchAll(/"when":\s*"([^"]+)"/g)].map((m) => m[1]));
    expect(used.size).toBeGreaterThan(5);
    expect([...used].filter((key) => !derived.includes(key)).sort()).toEqual(
      [...MEAL_ADDITIONS].sort(),
    );
  });
});
