import { describe, expect, it } from "vitest";
import { firstReaching } from "../composables/firstReaching";

/** Elements with these bottoms, counting how many are measured. */
function page(bottoms: (number | null)[]) {
  let asked = 0;
  const elements = bottoms.map((bottom) => ({
    getBoundingClientRect: () => {
      asked++;
      return bottom === null
        ? { top: 0, bottom: 0, width: 0, height: 0 }
        : { top: bottom - 20, bottom, width: 300, height: 20 };
    },
  })) as unknown as HTMLElement[];
  return { elements, asked: () => asked };
}
const linear = (bottoms: (number | null)[], top: number) =>
  bottoms.findIndex((bottom) => (bottom ?? 0) >= top);

describe("the first verse under the header", () => {
  it("is the one reading the verses one by one gives", () => {
    const bottoms = Array.from({ length: 57 }, (_, i) => i * 40 - 900);
    const { elements } = page(bottoms);
    for (let top = -950; top < 1500; top += 13) {
      const found = firstReaching(elements, top);
      expect(found ? elements.indexOf(found) : -1).toBe(linear(bottoms, top));
    }
  });

  it("does not measure a chapter of two thousand passages one by one", () => {
    const { elements, asked } = page(Array.from({ length: 2000 }, (_, i) => i * 40 - 60000));
    expect(firstReaching(elements, 96)).toBe(elements[1503]);
    expect(asked()).toBeLessThan(20);
  });

  it("takes the first piece of a line whose pieces do not end level", () => {
    const bottoms = [100, 140, 138, 141, 180];
    const { elements } = page(bottoms);
    expect(firstReaching(elements, 140)).toBe(elements[1]);
  });

  it("reads the list from its start when a part of it is folded", () => {
    const bottoms = [-80, -40, null, null, null, null, 60, 100, 140];
    const { elements } = page(bottoms);
    expect(firstReaching(elements, 50)).toBe(elements[6]);
  });

  it("finds nothing past the end, nor in an empty text", () => {
    expect(firstReaching(page([10, 20]).elements, 96)).toBeNull();
    expect(firstReaching([], 96)).toBeNull();
  });
});
