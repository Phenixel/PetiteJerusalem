import { writeFileSync } from "node:fs";
import type { Page } from "playwright/test";
import { test, createAccount, readDoc, seedTehilimSession, signIn, tehilimId } from "../support/firebase";
import { gotoApp } from "../support/fixtures";

/* One round through a reading chain, written down step by step: the screen and the document. */
const out: string[] = [];
async function step(page: Page, id: string, name: string) {
  await page.waitForTimeout(1200);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${String(out.length).padStart(2, "0")}.png` });
  const doc = (await readDoc("sessions", id)) as { reservations?: Record<string, unknown>[] } | null;
  const booked = (doc?.reservations ?? []).map((r) => ({ text: r.textStudyId, section: r.section, name: String(r.chosenByName).replace(/Testeur .*/, "account"), guest: Boolean(r.chosenByGuestId), read: r.isCompleted, term: Boolean(r.expiresAt) }));
  const text = await page.evaluate(() => (document.querySelector("main")?.innerText ?? "") + " // " + [...document.querySelectorAll("[role=status],[role=alert],.toast,[role=alertdialog]")].map((e) => (e as HTMLElement).innerText).join(" | "));
  const clean = (s: string) => s.replace(/Testeur \S+/g, "account").replace(/[a-z0-9]{6,}-[a-z0-9]+-\d+/g, "ID").replace(/\s+/g, " ");
  const url = new URL(page.url());
  out.push(`## ${name}\n${clean(url.pathname + url.search)} y=${await page.evaluate(() => scrollY)}\n${clean(text).slice(0, 1500)}\n… ${clean(text).slice(-700)}\n${JSON.stringify(booked)}`);
}
test.use({ viewport: { width: 375, height: 812 } });
test("one round through a chain", async ({ page }) => {
  test.setTimeout(150_000);
  const owner = await createAccount("owner");
  for (const who of ["guest", "account"]) {
    const s = await seedTehilimSession(owner);
    if (who === "account") await signIn(page, await createAccount("reader"), `/lire/${tehilimId(3)}?session=${s.slug}`);
    else await gotoApp(page, `/lire/${tehilimId(3)}?session=${s.slug}`);
    await page.locator("[data-line]").first().waitFor();
    const say = (n: string) => step(page, s.id, `${who}: ${n}`);
    const press = (name: string | RegExp, role: "button" | "checkbox" = "button") => page.getByRole(role, { name }).last().click();
    await say("arrives");
    await press("Réserver ce passage"); await say("reserves");
    if (who === "guest") { await page.locator("main input").nth(0).fill("David"); await press("Réserver ce passage"); await say("reserves with a name"); }
    await press("Marquer comme lu", "checkbox"); await say("marks read");
    await press("Marquer comme lu", "checkbox"); await say("marks unread");
    await page.goto(page.url()); await page.locator("[data-line]").first().waitFor(); await say("opens again");
    await press("Annuler la réservation"); await say("asks to cancel");
    const yes = page.getByRole("alertdialog").getByRole("button").last(); if (await yes.count()) { await yes.click(); await say("cancels"); }
    await page.getByRole("button", { name: /Tehilim 4/ }).first().click(); await say("next");
    await page.context().setOffline(true); await press("Réserver ce passage"); await say("reserves offline"); await page.context().setOffline(false); await page.waitForTimeout(4000); await say("online again");
    await page.getByRole("button", { name: "Retour à la session" }).first().click(); await page.getByRole("button", { name: "Tirer un Téhilim" }).waitFor(); await page.waitForTimeout(500);
    // The draw is random: only what it does is compared.
    await page.evaluate(() => { Math.random = () => 0.31; }); await page.getByRole("button", { name: "Tirer un Téhilim" }).click(); await page.waitForURL(/tirage=1/); await page.locator("[data-line]").first().waitFor(); await say("draws");
    await press("Un autre Téhilim"); await say("draws another");
    await press("Marquer comme lu", "checkbox"); await say("reads the draw");
    await press("Un autre Téhilim"); await say("draws after reading");
    await page.goBack(); await say("goes back"); await page.goto(`/share-reading/session/${s.slug}`); await page.getByRole("heading", { level: 1 }).waitFor(); await say("back in the chain");
  }
  writeFileSync(process.env.OUT!, out.join("\n\n"));
});
