import { readFileSync } from "node:fs";
import type { Page } from "playwright/test";
import { test, expect, gotoApp } from "../support/fixtures";

/**
 * No page scrolls sideways (docs/design.md, "No page scrolls sideways").
 *
 * A drawing wider than a phone, a row of links wider than a tablet, an
 * ornament hung past the edge: the page grows wider than the screen and a
 * horizontal scroll bar shows at the bottom. `body { overflow-x: clip }`
 * (main.css) hides the excess on the site, but not from every WebView, so
 * what sticks out is looked for itself, element by element: anything drawn
 * past the inline-end edge of the screen (the side a page can scroll to),
 * unless an ancestor that clips it stands inside the screen. A carousel that
 * scrolls on its own (the shelf, the rails of chiourim) clips its content: it
 * is not counted.
 *
 * Found by an audit of every page at 320, 375, 390, 430, 768 and 1024 px, in
 * Chromium and in WebKit: the six volumes and the three covers of the site's
 * home were wider than a 320 px phone, the footer's links wider than a
 * tablet, and the ornament of a holiday hung 24 px past the edge.
 */

/** What sticks out of the screen on the side a page scrolls to. */
async function overflowing(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const rtl = getComputedStyle(document.documentElement).direction === "rtl";
    const outside = (rect: DOMRect) => (rtl ? rect.left < -0.5 : rect.right > viewport + 0.5);
    const clipped = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (getComputedStyle(p).overflowX === "visible") continue;
        if (!outside(p.getBoundingClientRect())) return true;
      }
      return false;
    };
    const found: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll("*"))) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (!outside(rect) || clipped(el)) continue;
      // Only the outermost: its children stick out with it.
      const parent = el.parentElement;
      if (parent && parent !== document.body && outside(parent.getBoundingClientRect())) {
        if (!clipped(parent)) continue;
      }
      const classes = (el.getAttribute("class") ?? "").split(/\s+/).slice(0, 3).join(".");
      found.push(
        `${el.tagName.toLowerCase()}${classes ? `.${classes}` : ""} (${Math.round(rect.left)} to ${Math.round(rect.right)})`,
      );
    }
    const scroller = document.scrollingElement;
    if (scroller && scroller.scrollWidth > viewport) {
      found.push(`document ${scroller.scrollWidth} px wide for ${viewport}`);
    }
    return found;
  });
}

/**
 * Waits until the page stops growing (its lazy parts have come in): its
 * height unchanged for three quarters of a second, ten seconds at most.
 */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    let last = -1;
    let since = performance.now();
    const start = since;
    while (performance.now() - since < 750 && performance.now() - start < 10_000) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const height = document.documentElement.scrollHeight;
      if (height !== last) {
        last = height;
        since = performance.now();
      }
    }
  });
}

async function expectNoOverflow(page: Page, path: string): Promise<void> {
  await gotoApp(page, path);
  await settle(page);
  // What only comes in as the page is scrolled down (the home page's showcase).
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    window.scrollTo(0, 0);
  });
  await settle(page);
  expect(await overflowing(page), `${path} is wider than the screen`).toEqual([]);
}

// The app plays its "what's new" video over the first page unless the
// version it presents is marked seen (useWhatsNew): read from the source, as
// the store screenshots do.
const WHATS_NEW_VERSION = readFileSync(
  new URL("../../src/composables/useWhatsNew.ts", import.meta.url),
  "utf8",
).match(/export const WHATS_NEW_VERSION = "([^"]+)"/)?.[1];

const SITE_PAGES = [
  "/",
  "/bibliotheque",
  "/bibliotheque/tehilim/1",
  "/horaires",
  "/calendrier",
  "/chiourim",
  "/aide",
  "/a-propos",
];

test.describe("no page scrolls sideways", () => {
  for (const width of [320, 768]) {
    for (const path of SITE_PAGES) {
      test(`the site at ${width} px: ${path}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await expectNoOverflow(page, path);
      });
    }
  }

  for (const path of ["/", "/bibliotheque", "/horaires"]) {
    test(`the site in Hebrew at 320 px: ${path}`, async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("petite-jerusalem-locale", "he"));
      await page.setViewportSize({ width: 320, height: 800 });
      await expectNoOverflow(page, path);
    });
  }

  test.describe("the app", () => {
    test.use({ viewport: { width: 320, height: 720 }, hasTouch: true, isMobile: true });
    test.beforeEach(async ({ page }) => {
      // A Capacitor platform of our own: the page is the installed app (tab
      // bar, no site header or footer), as for the store screenshots.
      await page.addInitScript((version) => {
        (window as unknown as { CapacitorCustomPlatform: unknown }).CapacitorCustomPlatform = {
          name: "e2e",
        };
        if (version) localStorage.setItem("pj_whats_new_seen", version);
      }, WHATS_NEW_VERSION);
    });

    for (const path of ["/", "/horaires", "/calendrier", "/bibliotheque", "/chiourim"]) {
      test(`its page ${path}`, async ({ page }) => {
        await expectNoOverflow(page, path);
      });
    }

    test("the times opened and closed from home", async ({ page }) => {
      await gotoApp(page, "/");
      await settle(page);
      // The round button of the tab bar: the times open over home, then fold
      // back into it. Measured frame after frame while the page turns (the
      // transition holds both pages), then once it has turned.
      const turning = () =>
        page.evaluate(
          () =>
            document.querySelector(
              ".zmanim-open-enter-active, .zmanim-open-leave-active, .zmanim-close-leave-active",
            ) !== null,
        );
      for (const [name, path] of [
        ["Horaires du jour", /\/horaires/],
        ["Fermer", /\/$/],
      ] as const) {
        await page.getByRole("button", { name, exact: true }).click();
        for (let frame = 0; frame < 30 && (frame === 0 || (await turning())); frame++) {
          expect(await overflowing(page), `while "${name}" turns the page`).toEqual([]);
        }
        await expect(page).toHaveURL(path);
        await settle(page);
        expect(await overflowing(page), `once "${name}" has turned the page`).toEqual([]);
      }
    });

    test("during a holiday, its ornaments stay inside the screen", async ({ page }) => {
      // The third day of Hanukkah 5787: every holiday theme hangs its
      // ornaments the same way (HolidayBackdrop).
      await page.clock.setFixedTime(new Date("2026-12-07T18:30:00+01:00"));
      await expectNoOverflow(page, "/horaires");
    });
  });
});
