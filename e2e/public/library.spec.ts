import { test, expect, gotoApp } from "../support/fixtures";

test.describe("bibliothèque", () => {
  test("présente les corpus et mène aux Tehilim", async ({ page }) => {
    await gotoApp(page, "/bibliotheque");
    await expect(page.getByRole("heading", { level: 1, name: "Bibliothèque" })).toBeVisible();
    for (const corpus of ["tehilim", "michna", "talmud", "tanakh"]) {
      await expect(page.locator(`a[href="/bibliotheque/${corpus}"]`).first()).toBeVisible();
    }
    await page.locator('a[href="/bibliotheque/tehilim"]').first().click();
    await expect(page).toHaveURL(/\/bibliotheque\/tehilim$/);
    await expect(page.getByRole("heading", { level: 1, name: "Tehilim" })).toBeVisible();
  });

  test("la recherche filtre les textes d'un corpus", async ({ page }) => {
    await gotoApp(page, "/bibliotheque/tehilim");
    const search = page.getByPlaceholder("Rechercher un tehilim…");
    await expect(search).toBeVisible();
    await search.fill("150");
    // Filtrage différé (150 ms après la dernière frappe).
    await expect(page.locator('a[href^="/bibliotheque/tehilim/"]')).toHaveCount(1, {
      timeout: 5_000,
    });
    await search.fill("aucun texte de ce nom");
    await expect(page.getByText("Aucun texte ne correspond à votre recherche.")).toBeVisible();
  });

  test("la recherche renvoie au Sidour pour un texte de liturgie", async ({ page }) => {
    await gotoApp(page, "/bibliotheque");
    await page.getByPlaceholder("Rechercher dans tous les textes…").fill("hamazon");
    await expect(page.getByRole("heading", { name: "Dans le Sidour" })).toBeVisible();
    await expect(page.locator('a[href="/bibliotheque/brahot/birkat-hamazon"]')).toBeVisible();
  });

  test("l'ancienne adresse des Sli'hot mène à leur page dans les Moadim", async ({ page }) => {
    await gotoApp(page, "/bibliotheque/slihot");
    await expect(page).toHaveURL(/\/bibliotheque\/moadim\/slihot$/);
  });

  test("l'ancienne page des téléchargements ramène à la bibliothèque", async ({ page }) => {
    await gotoApp(page, "/telechargements");
    await expect(page).toHaveURL(/\/bibliotheque$/);
  });

  test("the bookmarks: a button on the library, the wheel, and the verse", async ({ page }) => {
    // A bookmark used to show only on the page of its text.
    await gotoApp(page, "/bibliotheque");
    const button = page.getByRole("link", { name: "Voir mes marque-pages" });
    await expect(page.locator('a[href="/bibliotheque/tehilim"]').first()).toBeVisible();
    await expect(button).toHaveCount(0);

    const bookmark = (textId: string, section: number, line: number, at: number) => ({
      id: `${textId}#${section}#${line}`,
      textId,
      section,
      line,
      path: "/bibliotheque",
      label: "",
      at,
    });
    // Shir Hashirim 3 (id 331), then Avot 2 (id 78), placed before it.
    await page.evaluate(
      (saved) => localStorage.setItem("pj-bookmarks", JSON.stringify(saved)),
      [bookmark("78", 2, 3, Date.now() - 86_400_000), bookmark("331", 3, 8, Date.now())],
    );
    await page.reload();
    await button.click();
    await expect(page).toHaveURL(/\/bibliotheque\/marque-pages$/);
    const books = page.locator("a[data-book]");
    await expect(books).toHaveCount(2);

    await books.first().click();
    await expect(page).toHaveURL(/\/shir-hashirim\/3\?verset=8$/);
    await expect(page.locator('[data-line="8"]').first()).toBeInViewport({ timeout: 5_000 });
    await page.goBack();
    await expect(books).toHaveCount(2);
    // While the book still opens, or folds back into the wheel, the page under
    // the transition receives no gesture: the pull would land on nothing.
    await expect(page.locator("html")).not.toHaveClass(/book-(opening|closing)/);

    // The book in front, pulled out of the wheel, is taken away; « Annuler »
    // puts it back.
    const front = page.locator('a[data-book="331#3#8"]');
    const box = (await front.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 160, y, { steps: 12 });
    await page.mouse.up();
    await expect(books).toHaveCount(1);
    await page.getByRole("button", { name: "Annuler" }).click();
    await expect(books).toHaveCount(2);
  });
});

test.describe("sidour", () => {
  test("réunit les tefilot, les brahot et les textes des fêtes", async ({ page }) => {
    await gotoApp(page, "/sidour");
    await expect(page.getByRole("heading", { level: 1, name: "Sidour" })).toBeVisible();
    for (const text of ["sidour/chaharit", "brahot/birkat-hamazon", "moadim/slihot"]) {
      await expect(page.locator(`main a[href="/bibliotheque/${text}"]`).first()).toBeVisible();
    }
  });

  test("les anciennes listes du Sidour, des Moadim et des Brahot y mènent", async ({ page }) => {
    // Le widget Sidour des apps installées ouvre /bibliotheque/sidour.
    for (const corpus of ["sidour", "moadim", "brahot"]) {
      await gotoApp(page, `/bibliotheque/${corpus}`);
      await expect(page).toHaveURL(/\/sidour$/);
    }
  });
});

test.describe("lecteur", () => {
  test("asks when the meal began, once Chabbat is over", async ({ page }) => {
    // Saturday, November 7, 2026, in Paris: the sun has set at 17:21.
    await page.clock.setFixedTime(new Date("2026-11-07T18:00:00+01:00"));
    await gotoApp(page, "/bibliotheque/brahot/birkat-hamazon");
    const question = page.getByRole("alertdialog");
    await expect(question).toContainText("avant 17:21");
    const retse = page.getByText("Retsé véhahalitsénou", { exact: true });
    await expect(retse).toHaveCount(0);

    await question.getByRole("button", { name: "Oui, avant", exact: true }).click();
    await expect(question).toHaveCount(0);
    await expect(retse.first()).toBeVisible();
    await expect(page.getByText("Repas commencé avant 17:21")).toBeVisible();

    await page.getByRole("button", { name: "Modifier", exact: true }).click();
    await question.getByRole("button", { name: "Non, après", exact: true }).click();
    await expect(page.getByText("Repas commencé après 17:21")).toBeVisible();
    await expect(retse).toHaveCount(0);
  });

  test("ouvre un psaume, en hébreu puis en phonétique", async ({ page }) => {
    await gotoApp(page, "/bibliotheque/tehilim");
    await page.locator('a[href="/bibliotheque/tehilim/1"]').first().click();
    await expect(page).toHaveURL(/\/bibliotheque\/tehilim\/1$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Tehilim 1");

    const hebrew = page.locator('[dir="rtl"].reading-he').first();
    await expect(hebrew).toBeVisible();
    // Le texte porte voyelles et cantillation : on vérifie des lettres, pas
    // une graphie exacte.
    await expect(hebrew).toContainText(/א.*ש.*ר/);

    await page.getByRole("button", { name: "Phonétique" }).click();
    await expect(hebrew).toBeHidden();
    await expect(page.getByText(/Achr[eé]/i).first()).toBeVisible();
  });

  test("passe au texte suivant, et « retour » ramène à la liste", async ({ page }) => {
    await gotoApp(page, "/bibliotheque/tehilim");
    await page.locator('a[href="/bibliotheque/tehilim/1"]').first().click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Tehilim 1");
    await page
      .getByRole("button", { name: /Tehilim 2/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/tehilim\/2$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Tehilim 2");
    // Feuilleter remplace l'entrée d'historique : le retour rend la liste
    // d'où l'on vient, pas le psaume précédent (voir TextReadingPage).
    await page.goBack();
    await expect(page).toHaveURL(/\/bibliotheque\/tehilim$/);
    await expect(page.getByRole("heading", { level: 1, name: "Tehilim" })).toBeVisible();
  });

  test("un texte inconnu ne casse pas la page", async ({ page }) => {
    await gotoApp(page, "/bibliotheque/tehilim/999");
    await expect(page.locator("#app")).not.toBeEmpty();
    await expect(page.getByRole("link", { name: /Bibliothèque/ }).first()).toBeVisible();
  });

  test("un traité du Talmud ouvre sur ses chapitres, puis sur un daf", async ({ page }) => {
    await gotoApp(page, "/bibliotheque/talmud");
    // Berakhot by name: the Daf Yomi banner, loaded on demand above the
    // list, also links into /bibliotheque/talmud/ (today's tractate) and
    // could come first.
    const berakhot = page.locator('a[href="/bibliotheque/talmud/berakhot"]').first();
    await expect(berakhot).toBeVisible();
    await berakhot.click();
    // Un texte à plusieurs sections s'ouvre sur la liste de ses chapitres.
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Berakhot");
    const chapter = page.getByRole("button", { name: /Chapitre 1/ }).first();
    await expect(chapter).toBeVisible();
    await chapter.click();
    await expect(page).toHaveURL(/\/bibliotheque\/talmud\/berakhot\/1$/);
    await expect(page.locator('[dir="rtl"]').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Daf 2a/).first()).toBeVisible();
  });

  test("la guemara et la Torah s'ouvrent dans la forme de leur page", async ({ page }) => {
    // La page de Vilna : la guemara au centre, Rachi et Tossafot autour.
    await gotoApp(page, "/bibliotheque/talmud/berakhot/1");
    await page.getByRole("button", { name: "Page", exact: true }).first().click();
    const daf = page.locator(".daf-page").first();
    await expect(daf).toBeVisible({ timeout: 20_000 });
    await expect(daf.locator(".daf-lead").first()).toBeVisible({ timeout: 20_000 });
    // Le choix est gardé : la Torah s'ouvre à son tour dans le Sefer Torah.
    await gotoApp(page, "/bibliotheque/tanakh/haazinu");
    await expect(page.locator(".torah-scroll")).toBeVisible({ timeout: 20_000 });
    // Haazinou en deux moitiés, sur les lignes du rouleau (torah-layout).
    await expect(page.locator(".scroll-line-halves").first()).toBeVisible();
    await page.getByRole("button", { name: "Hébreu", exact: true }).first().click();
    await expect(page.locator(".torah-scroll")).toHaveCount(0);
  });

  test("un passage de guemara ouvre ses commentaires, qui suivent la lecture", async ({ page }) => {
    await gotoApp(page, "/bibliotheque/talmud/berakhot/1");
    const passages = page.locator(".daf-passage");
    await expect(passages.first()).toBeVisible({ timeout: 20_000 });
    // Le premier passage : Rachi et Tossafot, annoncés dans la bulle.
    await passages.nth(0).click();
    const rangee = page.locator(".bubble-commentary");
    await expect(rangee).toContainText("Rachi 2 · Tossafot 1", { timeout: 20_000 });
    await rangee.click();
    const panneau = page.locator(".commentary-panel");
    await expect(panneau).toContainText("Daf 2a · passage 1");
    await expect(panneau).toContainText("Tossafot");
    // Le panneau ouvert, un autre passage y passe, sans bulle.
    await passages.nth(2).click();
    await expect(panneau).toContainText("Daf 2a · passage 3");
    await expect(page.locator(".reading-bubble")).toHaveCount(0);
    await expect(page.locator(".lead-mark").first()).toBeVisible();
    await panneau.getByRole("button", { name: "Fermer" }).click();
    await expect(panneau).toHaveCount(0);
  });

  test("l'ancienne adresse /lire/:id mène au texte, pas à une page vide", async ({ page }) => {
    // 103 est l'identifiant du Tehilim 1 (src/datas/textStudies.json).
    await gotoApp(page, "/lire/103");
    await expect(page).toHaveURL(/\/bibliotheque\/tehilim\/1$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Tehilim 1");
    await expect(page.locator('[dir="rtl"].reading-he').first()).toBeVisible();
  });

  test("« Reprendre » amène au verset d'un autre chapitre, et ne déplace pas la reprise", async ({
    page,
  }) => {
    // Shir Hashirim (id 331), une lecture laissée au chapitre 3, verset 9.
    // Le chapitre est dans le même fichier que la liste : le défilement du
    // routeur vers le haut annulait celui vers le verset, et le défilement
    // doux, pris pour un geste, enregistrait le haut de l'écran à sa place.
    const saved = {
      textId: "331",
      section: 3,
      line: 8,
      path: "/bibliotheque/tanakh/shir-hashirim/3",
      label: "Shir Hashirim · Chapitre 3",
      at: Date.now(),
    };
    await page.addInitScript((position) => {
      localStorage.setItem("pj-reading-positions", JSON.stringify({ "331": position }));
    }, saved);
    await gotoApp(page, "/bibliotheque/tanakh/shir-hashirim");
    await page.getByRole("button", { name: "Reprendre", exact: true }).click();

    await expect(page).toHaveURL(/\/shir-hashirim\/3\?verset=8$/);
    await expect(page.locator('[data-line="8"]').first()).toBeInViewport({ timeout: 5_000 });
    // Le temps que le défilement doux finisse et que la capture (600 ms
    // après le dernier défilement) ait pu passer : c'est elle qui écrasait.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 2_000)));
    const stored = await page.evaluate(
      () => JSON.parse(localStorage.getItem("pj-reading-positions") ?? "{}")["331"],
    );
    expect(stored).toMatchObject({ section: 3, line: 8 });
  });

  test("« Reprendre » ouvre le chapitre en haut quand le verset n'y est pas", async ({ page }) => {
    // Une reprise dont la ligne n'existe pas dans le chapitre (c'est le cas de
    // toute reprise dans la Guemara, sans lignes repérées) : le routeur ne
    // remonte plus pour une arrivée sur un verset, c'est donc au lecteur de
    // le faire, sans quoi le chapitre s'ouvrait à la hauteur de la liste.
    const saved = {
      textId: "331",
      section: 3,
      line: 999,
      path: "/bibliotheque/tanakh/shir-hashirim/3",
      label: "Shir Hashirim · Chapitre 3",
      at: Date.now(),
    };
    await page.addInitScript((position) => {
      localStorage.setItem("pj-reading-positions", JSON.stringify({ "331": position }));
    }, saved);
    await page.setViewportSize({ width: 390, height: 420 });
    await gotoApp(page, "/bibliotheque/tanakh/shir-hashirim");
    const resume = page.getByRole("button", { name: "Reprendre", exact: true });
    await expect(resume).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 150));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    // Le clic du DOM, et non celui de Playwright, qui ramènerait d'abord le
    // bouton à l'écran et remonterait la page à notre place.
    await resume.evaluate((button) => (button as HTMLElement).click());

    await expect(page).toHaveURL(/\/shir-hashirim\/3\?verset=999$/);
    await expect(page.locator('[data-line="0"]').first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  });
});

test.describe("le volet d'un passage au doigt", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  // The commands sheet is pulled from anywhere, not only by its handle. Its
  // body is a scroll container: without its own `touch-action: none`
  // (BottomSheet.vue), a finger rising from the commands was taken by the
  // browser as a pan, which cancelled the gesture.
  test("tiré vers le haut depuis ses commandes, il ouvre les commentaires", async ({ page }) => {
    await gotoApp(page, "/bibliotheque/talmud/berakhot/1");
    const passages = page.locator(".daf-passage");
    await expect(passages.first()).toBeVisible({ timeout: 20_000 });
    await passages.nth(0).tap();
    await expect(page.locator(".bubble-commentary")).toBeVisible({ timeout: 20_000 });

    const box = (await page.locator(".bubble-action").nth(1).boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let step = 1; step <= 12; step++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: y - step * 12 }],
      });
      await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();

    await expect(page.locator(".commentary-panel")).toContainText("Daf 2a · passage 1");
  });
});
