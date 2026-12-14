import { describe, expect, it } from "vitest";
import { createApp, h, nextTick } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import { HDate } from "@hebcal/core";
import fr from "../locales/fr";
import WeekParasha from "../views/Zmanim/WeekParasha.vue";

/**
 * The parashah of the week a date falls in, shown by the date converter and
 * by the personal dates (a request from a user, Michel Cohen). These checks
 * hold what matters: the week closes on the Shabbat that follows the date,
 * a Shabbat counts as its own week, and the place chooses the cycle when
 * Israel and the diaspora read different parashot.
 *
 * The expected names can be checked on hebcal.com (Sedrot by year).
 */

async function lineFor(
  iso: string,
  il: boolean,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const [year, month, day] = iso.split("-").map(Number);
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:any(.*)*", component: { render: () => null } }],
  });
  const i18n = createI18n({ legacy: false, locale: "fr", messages: { fr } });
  const host = document.createElement("div");
  const app = createApp({
    render: () =>
      h(WeekParasha, { date: new HDate(new Date(year!, month! - 1, day)), il, ...extra }),
  });
  app.use(i18n);
  app.use(router);
  app.mount(host);
  await nextTick();
  const text = host.textContent?.replace(/[ \n\t]+/g, " ").trim() ?? "";
  app.unmount();
  return text;
}

describe("the parashah of a date's week", () => {
  it("is the one of the Shabbat that closes the week", async () => {
    expect(await lineFor("2026-12-14", false)).toBe("Paracha du Chabbat 19 décembre : Vayigash");
  });

  it("counts a Shabbat as its own week", async () => {
    expect(await lineFor("2026-12-19", false)).toBe("Paracha du Chabbat 19 décembre : Vayigash");
  });

  it("crosses into the next civil year with the week", async () => {
    expect(await lineFor("2027-01-01", false)).toBe("Paracha du Chabbat 2 janvier : Shemot");
  });

  // Shavuot 5786: the second day, Shabbat 23 May 2026, is a festival in the
  // diaspora only. Israel reads Nasso that day; the diaspora a week later.
  it("follows the diaspora cycle when the place is outside Israel", async () => {
    expect(await lineFor("2026-05-20", false)).toBe("Paracha du Chabbat 30 mai : Nasso");
  });

  it("follows the Israel cycle when the place is in Israel", async () => {
    expect(await lineFor("2026-05-20", true)).toBe("Paracha du Chabbat 23 mai : Nasso");
  });

  // The bar-mitzvah of the converter reuses the line with its own words.
  it("takes another label and the day of the week", async () => {
    expect(
      await lineFor("2026-12-14", false, {
        labelKey: "converter.mitzvah.firstShabbat",
        weekday: true,
      }),
    ).toBe("Première paracha, samedi 19 décembre\u00a0: Vayigash");
  });
});
