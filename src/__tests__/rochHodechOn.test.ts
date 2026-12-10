import { describe, expect, it } from "vitest";
import { HDate, months } from "@hebcal/core";
import { DEFAULT_PLACE, rochHodechOn } from "../services/zmanimService";

/**
 * Roch Hodech next to the Hebrew date of the home page (ZmanimCard,
 * HomeHebrewDate): named on its days, nothing on the others.
 */
describe("rochHodechOn", () => {
  it("names both days of Roch Hodech Tevet 5787 (December 10 and 11, 2026)", () => {
    for (const hd of [new HDate(30, months.KISLEV, 5787), new HDate(1, months.TEVET, 5787)]) {
      expect(rochHodechOn(DEFAULT_PLACE, hd, "en")).toBe("Rosh Chodesh Tevet");
      expect(rochHodechOn(DEFAULT_PLACE, hd, "fr")).toBe("Roch 'Hodech Tévet");
      expect(rochHodechOn(DEFAULT_PLACE, hd, "he")).toContain("טֵבֵת");
    }
  });

  it("names the month that opens on the 30th, Adar I in a leap year", () => {
    expect(rochHodechOn(DEFAULT_PLACE, new HDate(30, months.SHVAT, 5787), "fr")).toBe(
      "Roch 'Hodech Adar I",
    );
  });

  it("says nothing on an ordinary day nor on Roch Hachana", () => {
    expect(rochHodechOn(DEFAULT_PLACE, new HDate(2, months.TEVET, 5787), "fr")).toBeNull();
    expect(rochHodechOn(DEFAULT_PLACE, new HDate(1, months.TISHREI, 5788), "fr")).toBeNull();
  });
});
