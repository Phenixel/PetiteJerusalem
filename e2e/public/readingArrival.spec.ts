import { test, expect, gotoApp } from "../support/fixtures";

/**
 * What a slow connection shows: the text comes after the page, and its
 * translation after the text. Neither may move what the reader has under the
 * eyes, nor leave them on another line than the one they asked for.
 */
test.describe("arriving on a text", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("the footer waits below the screen while the text comes", async ({ page }) => {
    let send = () => {};
    const sent = new Promise<void>((resolve) => (send = resolve));
    await page.route("**/texts/tehilim.json*", async (route) => {
      await sent;
      await route.continue();
    });
    for (const path of ["/bibliotheque/tehilim/1", "/bibliotheque/tehilim-du-jour"]) {
      await gotoApp(page, path);
      await expect(page.locator("main .skeleton")).toBeVisible();
      const footer = page.locator("footer");
      await expect(footer).toBeAttached();
      expect((await footer.boundingBox())!.y).toBeGreaterThanOrEqual(812);
    }
    send();
    await expect(page.locator("main .skeleton")).toHaveCount(0);
  });

  test("a daf asked for is the one shown once its translation is in", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("pj-translation", "1"));
    // The translation comes in when the page has already gone down to the daf.
    await page.route("**/texts/traductions/fr/talmud/sukkah.json*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      await route.continue();
    });
    await gotoApp(page, "/bibliotheque/talmud/sukkah/5?daf=54a");
    await expect(page.locator(".daf-tr").nth(0)).toBeAttached({ timeout: 20_000 });
    const daf = page.locator("[data-block-anchor]", { hasText: "Daf 54a" });
    await expect(daf).toBeInViewport({ timeout: 10_000 });
  });

  test("the line read stays there when the translation leaves and comes back", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("pj-translation", "1"));
    await gotoApp(page, "/bibliotheque/talmud/sukkah/5");
    const line = page.locator('[data-line="60"]');
    await expect(page.locator(".daf-tr").nth(0)).toBeAttached({ timeout: 20_000 });
    // The line under the header is the one held.
    await line.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 100));
    await expect(line).toBeInViewport();
    // The command is at the top of the page: pressed without going up to it.
    const toggle = page.getByRole("button", { name: "Traduction", exact: true });
    await toggle.dispatchEvent("click");
    await expect(page.locator(".daf-tr")).toHaveCount(0);
    await expect(line).toBeInViewport();
    await toggle.dispatchEvent("click");
    await expect(page.locator(".daf-tr").nth(0)).toBeAttached();
    await expect(line).toBeInViewport();
  });
});
