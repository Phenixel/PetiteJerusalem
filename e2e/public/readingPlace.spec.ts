import type { Page } from "playwright/test";
import { test, expect, gotoApp } from "../support/fixtures";

/**
 * A foldable opened then closed while a text is read: the lines are wrapped
 * again at each width, and the character that was being read comes back to
 * the same height on the screen (readingPlace.ts). The two widths are those
 * of a Galaxy Z Fold, closed (cover screen) and open, in CSS pixels.
 */
const FOLDED = { width: 412, height: 900 };
const UNFOLDED = { width: 840, height: 900 };
/** The reading line, as a share of the screen's height (READING_LINES). */
const READING_LINE = 0.33;

/** Notes the character under the reading line, in the page itself. */
async function noteCharacterRead(page: Page): Promise<string> {
  return page.evaluate((share) => {
    // Just under the reading line, the first character found (the line may
    // fall between two verses).
    for (let y = window.innerHeight * share; y < window.innerHeight * share + 80; y += 4) {
      const sized = Array.from(document.querySelectorAll(".reading-scaled")).find((one) => {
        const box = one.getBoundingClientRect();
        return box.top <= y && box.bottom >= y;
      });
      if (!sized) continue;
      const box = sized.getBoundingClientRect();
      const range = document.caretRangeFromPoint(box.left + box.width / 2, y);
      const node = range?.startContainer;
      if (!(node instanceof Text) || !node.length || !sized.contains(node)) continue;
      const offset = Math.min(range!.startOffset, node.length - 1);
      (window as unknown as { read: { node: Text; offset: number } }).read = { node, offset };
      return node.data.slice(offset, offset + 12);
    }
    return "";
  }, READING_LINE);
}

/** Where the noted character stands now, as a share of the screen's height. */
async function shareOfCharacterRead(page: Page): Promise<number> {
  return page.evaluate(() => {
    const { node, offset } = (window as unknown as { read: { node: Text; offset: number } }).read;
    const range = document.createRange();
    range.setStart(node, offset);
    range.setEnd(node, offset + 1);
    return range.getClientRects()[0].top / window.innerHeight;
  });
}

for (const { name, path } of [
  { name: "un psaume verset par verset", path: "/bibliotheque/tehilim/119" },
  { name: "une tefila en longs paragraphes", path: "/bibliotheque/sidour/chaharit" },
]) {
  test(`plier et déplier garde le passage lu : ${name}`, async ({ page }) => {
    await page.setViewportSize(FOLDED);
    await gotoApp(page, path);
    await expect(page.locator(".reading-scaled").first()).toBeVisible({ timeout: 20_000 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollHeight), { timeout: 20_000 })
      .toBeGreaterThan(FOLDED.height * 6);

    // Well into the text, as a reader would be.
    await page.mouse.move(FOLDED.width / 2, FOLDED.height / 2);
    await page.mouse.wheel(0, FOLDED.height * 3);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(FOLDED.height * 2);
    const read = await noteCharacterRead(page);
    expect(read.trim()).not.toBe("");
    const before = await shareOfCharacterRead(page);

    // Opened: the lines are wider, the text above the place much shorter.
    await page.setViewportSize(UNFOLDED);
    await expect.poll(() => shareOfCharacterRead(page)).toBeCloseTo(before, 1);
    await page.waitForTimeout(1_000);
    expect(await shareOfCharacterRead(page)).toBeCloseTo(before, 1);

    // Closed again: back to the same place.
    await page.setViewportSize(FOLDED);
    await expect.poll(() => shareOfCharacterRead(page)).toBeCloseTo(before, 1);
    await page.waitForTimeout(1_000);
    expect(await shareOfCharacterRead(page)).toBeCloseTo(before, 1);
  });
}
