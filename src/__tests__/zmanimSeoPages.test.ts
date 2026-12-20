import { beforeAll, describe, expect, it } from "vitest";
import { buildZmanimSeoPages, seoCities, upcomingRestPeriods } from "../content/zmanimSeoPages";
import { COUNTRIES, FEATURED_CITY_NAMES, citySlug, findCityBySlug } from "../content/zmanimCities";
import { SEO_FESTIVALS, findFestivalBySlug } from "../content/zmanimFestivals";
import { SEO_LOCALES, sectionPath } from "../content/seoLocales";
import { ZMANIM_STRINGS } from "../content/zmanimSeoStrings";
import { festivalShortDates } from "../content/festivalDates";
import { buildAppShell, guidePages, staticFooterHtml } from "../content/seoPages";
import {
  DEFAULT_PLACE,
  localCandleLightingMinutes,
  placeFromCity,
  restPeriodAt,
  type City,
} from "../services/zmanimService";
import { HDate, months } from "@hebcal/core";
import citiesJson from "../datas/cities.json";

/**
 * Les pages /horaires et /calendrier sont générées au build avec des heures
 * calculées (hebcal) : on fige la date pour des assertions stables. Un
 * vendredi d'été ordinaire, loin des fêtes de Tichri.
 */
const NOW = new Date("2026-08-21T10:00:00Z");

const { pages, sitemapEntries, upcomingHtml } = buildZmanimSeoPages(NOW);
const horaires = pages.find((p) => p.path === "/horaires")!;
const calendrier = pages.find((p) => p.path === "/calendrier")!;

describe("zmanimSeoPages /horaires", () => {
  it("déclare la page avec ses champs requis", () => {
    expect(horaires).toBeDefined();
    expect(horaires.file).toBe("horaires.html");
    expect(horaires.title).toContain("Horaires de Chabbat");
    expect(horaires.description.length).toBeGreaterThan(50);
  });

  it("prérend un tableau d'horaires avec de vraies heures", () => {
    // Au moins dix blocs de repos sur douze semaines, chacun avec entrée et
    // sortie au format HH:MM.
    const times = horaires.bodyHtml.match(/\d{2}:\d{2}/g) ?? [];
    expect(times.length).toBeGreaterThanOrEqual(20);
    expect(horaires.bodyHtml).toContain("allumage");
    expect(horaires.bodyHtml).toContain("Chabbat");
  });

  it("nomme la paracha du Chabbat ordinaire", () => {
    // Le 21 août 2026 est le vendredi de Ki Tétzé.
    expect(horaires.bodyHtml).toContain("Chabbat Ki Tétzé");
  });

  it("lie vers le calendrier des fêtes", () => {
    expect(horaires.bodyHtml).toContain('href="/calendrier"');
  });

  it("émet BreadcrumbList + FAQPage", () => {
    const types = (horaires.jsonLd ?? []).map((o) => o["@type"]);
    expect(types).toContain("BreadcrumbList");
    expect(types).toContain("FAQPage");
  });

  it("date ses réponses de FAQ : elles restent justes entre deux déploiements", () => {
    const faq = (horaires.jsonLd ?? []).find((o) => o["@type"] === "FAQPage");
    expect(JSON.stringify(faq)).toContain("2026");
  });
});

describe("zmanimSeoPages /calendrier", () => {
  it("déclare la page avec ses champs requis", () => {
    expect(calendrier).toBeDefined();
    expect(calendrier.file).toBe("calendrier.html");
    expect(calendrier.title).toContain("Calendrier des fêtes juives");
    expect(calendrier.description).toContain("2026");
  });

  it("liste les grandes fêtes de l'année qui vient, avec leurs dates", () => {
    for (const name of ["Roch Hachanah", "Yom Kippour", "Soukkot", "Pessah", "Pourim"]) {
      expect(calendrier.bodyHtml).toContain(name);
    }
    expect(calendrier.bodyHtml).toContain("2026");
    expect(calendrier.bodyHtml).toContain("2027");
    // Les noms hebcal-fr sont nettoyés de leur trait souscrit (« H̲anoukah »).
    expect(calendrier.bodyHtml).not.toMatch(/[\u0331\u0332]/);
  });

  it("répond aux questions « Quand tombe… ? » des fêtes recherchées", () => {
    for (const label of ["Roch Hachana", "Yom Kippour", "Hanouka", "Pessah", "Chavouot"]) {
      expect(calendrier.bodyHtml).toContain(`Quand tombe ${label}`);
    }
  });

  it("lie vers les horaires de Chabbat", () => {
    expect(calendrier.bodyHtml).toContain('href="/horaires"');
  });

  it("émet BreadcrumbList + FAQPage", () => {
    const types = (calendrier.jsonLd ?? []).map((o) => o["@type"]);
    expect(types).toContain("BreadcrumbList");
    expect(types).toContain("FAQPage");
  });
});

describe("zmanimSeoPages sitemap + maillage", () => {
  it("fournit les entrées de sitemap des deux pages", () => {
    const paths = sitemapEntries.map((e) => e.path);
    expect(paths).toContain("/horaires");
    expect(paths).toContain("/calendrier");
  });

  it("le pied de page statique lie vers les deux pages", () => {
    expect(staticFooterHtml).toContain('href="/horaires"');
    expect(staticFooterHtml).toContain('href="/calendrier"');
  });
});

describe("zmanimSeoPages: the home page's next holidays", () => {
  const links = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);

  it("links the next four holidays in date order, then the calendar", () => {
    // 21 August 2026: Tishri is three weeks away.
    expect(links(upcomingHtml.fr)).toEqual([
      "/calendrier/roch-hachana",
      "/calendrier/jeune-guedalia",
      "/calendrier/yom-kippour",
      "/calendrier/souccot",
      "/calendrier",
    ]);
    expect(upcomingHtml.fr).toContain("Les prochaines fêtes");
    expect(upcomingHtml.fr).toMatch(/Roch Hachana<\/a>\u00a0: [^<]*2026/);
  });

  it("follows each language's addresses", () => {
    expect(links(upcomingHtml.en)[0]).toBe("/en/holidays/rosh-hashanah");
    expect(links(upcomingHtml.he)[0]).toBe("/he/chagim/rosh-hashana");
  });
});

describe("zmanimSeoPages pages par ville", () => {
  const marseille = pages.find((p) => p.path === "/horaires/marseille")!;
  const cityNames = seoCities().map((city) => city.name);

  it("génère une page par ville du catalogue, au bon chemin", () => {
    for (const name of cityNames) {
      const slug = citySlug(name);
      const page = pages.find((p) => p.path === `/horaires/${slug}`);
      expect(page).toBeDefined();
      expect(page!.file).toBe(`horaires/${slug}.html`);
      expect(page!.title).toContain(`à ${name}`);
    }
  });

  it("couvre tout le catalogue sauf Paris, dont /horaires est déjà la page", () => {
    expect(cityNames).toHaveLength((citiesJson as City[]).length - 1);
    expect(cityNames).not.toContain("Paris");
    expect(pages.find((p) => p.path === "/horaires/paris")).toBeUndefined();
  });

  it("chaque ville a un slug unique, résolu par le routeur", () => {
    const slugs = new Set<string>();
    for (const name of cityNames) {
      const slug = citySlug(name);
      expect(findCityBySlug(citiesJson as City[], slug)).not.toBeNull();
      slugs.add(slug);
    }
    expect(slugs.size).toBe(cityNames.length);
  });

  it("nomme chaque pays du catalogue, préposition comprise", () => {
    for (const city of citiesJson as City[]) {
      const country = COUNTRIES[city.country];
      expect(country).toBeDefined();
      expect(country.fr.where).toMatch(/^(en|au|aux|à) /);
      expect(country.en.where).toMatch(/^in /);
      expect(country.he.where.startsWith("ב")).toBe(true);
    }
    // L'annuaire du hub titre avec la locution, pas avec un « en » plaqué.
    expect(horaires.bodyHtml).toContain("Horaires de Chabbat au Maroc");
    expect(horaires.bodyHtml).toContain("Horaires de Chabbat en France");
    expect(horaires.bodyHtml).toContain("Horaires de Chabbat aux États-Unis");
  });

  it("chaque ville mise en avant existe dans le catalogue", () => {
    for (const name of FEATURED_CITY_NAMES) {
      expect(findCityBySlug(citiesJson as City[], citySlug(name))).not.toBeNull();
    }
  });

  it("la page de Marseille porte de vraies heures et le nom de la ville", () => {
    expect(marseille.bodyHtml).toContain("Chabbat à Marseille");
    const times = marseille.bodyHtml.match(/\d{2}:\d{2}/g) ?? [];
    expect(times.length).toBeGreaterThanOrEqual(20);
    // Marseille est à l'est et au sud de Paris : ses horaires diffèrent.
    expect(marseille.bodyHtml).not.toBe(horaires.bodyHtml);
  });

  it("chaque page ville lie le hub, le calendrier et des villes voisines", () => {
    for (const name of cityNames) {
      const page = pages.find((p) => p.path === `/horaires/${citySlug(name)}`)!;
      expect(page.bodyHtml).toContain('href="/horaires"');
      expect(page.bodyHtml).toContain('href="/calendrier"');
      expect(page.bodyHtml.match(/href="\/horaires\/[a-z-]+"/g)?.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("le hub lie chaque page ville", () => {
    for (const name of cityNames) {
      expect(horaires.bodyHtml).toContain(`href="/horaires/${citySlug(name)}"`);
    }
  });

  it("prérend les zmanim du jour, nommés et chiffrés", () => {
    for (const label of [
      "Alot haCha'har",
      "Netz haHama",
      "Fin du Chéma (Gaon de Vilna)",
      "Plag haMin'ha",
      "Tsét haKokhavim",
    ]) {
      expect(marseille.bodyHtml).toContain(label);
      expect(horaires.bodyHtml).toContain(label);
    }
    // « à quelle heure est le netz à … » : la question, et une heure.
    expect(marseille.bodyHtml).toContain("netz haHama (lever du soleil) à Marseille");
  });

  it("colle la lettre de service hébraïque au nom, avec un maqaf devant le latin", () => {
    // Une ville qui a son nom hébreu : la lettre se colle, comme en hébreu.
    const lyon = pages.find((p) => p.path === "/he/zmanei-shabbat/lyon")!;
    expect(lyon.bodyHtml).toContain("בליון");
    expect(lyon.bodyHtml).not.toContain("ב־ליון");
    // Une ville encore en graphie latine : le maqaf, sans quoi la lettre est
    // avalée par le mot étranger (« זמני שבת בCharleroi »).
    const charleroi = pages.find((p) => p.path === "/he/zmanei-shabbat/charleroi")!;
    expect(charleroi.bodyHtml).toContain("ב\u05beCharleroi");
    expect(charleroi.bodyHtml).not.toMatch(/ב[A-Za-z]/);
    expect(charleroi.title).toContain("ב\u05beCharleroi");
  });

  it("dit l'usage d'allumage du lieu dès qu'il n'est pas celui de la diaspora", () => {
    // Jérusalem allume 40 minutes avant la chkia, Haïfa 30, le reste d'Israël
    // 20 : trois usages, trois notes. Les 18 minutes de la diaspora, elles,
    // sont l'usage le plus répandu et ne se commentent pas.
    const noteOf = (slug: string) => pages.find((p) => p.path === `/horaires/${slug}`)!.bodyHtml;
    expect(noteOf("jerusalem")).toContain("40 minutes avant le coucher du soleil");
    expect(noteOf("haifa")).toContain("30 minutes avant le coucher du soleil");
    expect(noteOf("tel-aviv")).toContain("20 minutes avant le coucher du soleil");
    expect(noteOf("lyon")).not.toContain("l'usage est d'allumer");

    const cityPlace = (slug: string) => placeFromCity(findCityBySlug(citiesJson as City[], slug)!);
    expect(localCandleLightingMinutes(cityPlace("jerusalem"))).toBe(40);
    expect(localCandleLightingMinutes(cityPlace("haifa"))).toBe(30);
    expect(localCandleLightingMinutes(cityPlace("tel-aviv"))).toBe(20);
    expect(localCandleLightingMinutes(DEFAULT_PLACE)).toBe(18);
  });

  it("lie les villes les plus proches, distance à l'appui", () => {
    // Villeurbanne est à quelques kilomètres de Lyon : elle ouvre la liste.
    const lyon = pages.find((p) => p.path === "/horaires/lyon")!;
    expect(lyon.bodyHtml).toContain('href="/horaires/villeurbanne"');
    expect(lyon.bodyHtml).toMatch(/\(à \d+ km\)/);
  });

  it("émet un fil d'Ariane à trois niveaux + FAQPage", () => {
    const types = (marseille.jsonLd ?? []).map((o) => o["@type"]);
    expect(types).toContain("BreadcrumbList");
    expect(types).toContain("FAQPage");
    const breadcrumb = (marseille.jsonLd ?? []).find((o) => o["@type"] === "BreadcrumbList") as {
      itemListElement: { name: string }[];
    };
    expect(breadcrumb.itemListElement).toHaveLength(3);
    expect(breadcrumb.itemListElement[2].name).toBe("Marseille");
  });

  it("les slugs gomment accents et espaces", () => {
    expect(citySlug("Genève")).toBe("geneve");
    expect(citySlug("Tel Aviv")).toBe("tel-aviv");
    expect(citySlug("Boulogne-Billancourt")).toBe("boulogne-billancourt");
    expect(citySlug("Créteil")).toBe("creteil");
  });
});

describe("zmanimSeoPages pages par fête", () => {
  const pessah = pages.find((p) => p.path === "/calendrier/pessah")!;
  const tichaBeav = pages.find((p) => p.path === "/calendrier/ticha-beav")!;

  it("génère une page par fête déclarée, au bon chemin", () => {
    for (const festival of SEO_FESTIVALS) {
      const page = pages.find((p) => p.path === `/calendrier/${festival.slugs.fr}`);
      expect(page).toBeDefined();
      expect(page!.file).toBe(`calendrier/${festival.slugs.fr}.html`);
      expect(page!.title).toContain(festival.labels.fr);
    }
  });

  // A festival that opens inside a block (Simhat Torah after Chemini
  // Atseret, in the diaspora) enters at the lighting of that evening, the
  // one the times page gives (RestPeriod.lightings), not at ordinary
  // nightfall: since December 2026 nightfall leaves out the margin of
  // Chabbat, and the page said 20:04 where the times page lights at 20:13.
  it("fait entrer une fête prise dans un bloc à l'allumage de la page des horaires", () => {
    const simhatTorah = pages.find((p) => p.path === "/calendrier/simhat-torah")!;
    const day = new HDate(23, months.TISHREI, 5787);
    const lighting = restPeriodAt(DEFAULT_PLACE, day, "fr")!.lightings.find(
      (l) => l.day.abs() === day.abs(),
    )!;
    const heure = lighting.at.toLocaleTimeString("fr-FR", {
      timeZone: DEFAULT_PLACE.tzid,
      hour: "2-digit",
      minute: "2-digit",
    });
    const texte = simhatTorah.bodyHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(texte).toContain(`entrée à ${heure} à Paris`);
  });

  it("le titre d'une fête donne ses dates, sans répéter l'année", () => {
    // NOW tombe en août 2026 : la prochaine Pessah est celle de 2027.
    expect(pessah.title).toBe("Pessah 2027 : 22-29 avril, entrée et sortie | Petite Jérusalem");
    expect(pessah.description.startsWith("Pessah 2027 : 22-29 avril. ")).toBe(true);
    // Hanouka 2027 passe le Nouvel An : l'année ne se répète pas dans les dates.
    expect(festivalShortDates(new Date(2027, 11, 25), new Date(2028, 0, 1), "fr")).toBe(
      "25 décembre - 1 janvier",
    );
    expect(festivalShortDates(new Date(2027, 9, 11), new Date(2027, 9, 11), "en")).toBe(
      "11 October",
    );
  });

  it("chaque fête a son texte de présentation, dans les trois langues", () => {
    for (const locale of SEO_LOCALES) {
      const intros = ZMANIM_STRINGS[locale].festivalIntro;
      for (const festival of SEO_FESTIVALS) {
        expect(intros[festival.slugs.fr]?.length ?? 0).toBeGreaterThan(80);
      }
    }
  });

  it("le routeur et le prérendu partagent les mêmes slugs", () => {
    for (const festival of SEO_FESTIVALS) {
      for (const locale of SEO_LOCALES) {
        expect(findFestivalBySlug(festival.slugs[locale])).toEqual(festival);
      }
    }
    expect(findFestivalBySlug("fete-inconnue")).toBeNull();
  });

  it("donne les dates sur plusieurs années, sans occurrence passée", () => {
    // Six lignes à partir de 2027 : Pessah 2026 est passé au 21 août 2026.
    for (const year of ["2027", "2028", "2029", "2030", "2031", "2032"]) {
      expect(pessah.bodyHtml).toContain(year);
    }
    expect(pessah.bodyHtml).not.toContain("Quand tombe Pessah 2026");
  });

  it("existe dans les trois langues, pour que les hreflang se répondent", () => {
    // Une fête que hebcal nomme autrement en Israël (Simhat Torah, confondue
    // avec Chemini Atséret) faisait disparaître la page hébraïque, en laissant
    // le français et l'anglais se déclarer alternates d'une page absente.
    for (const festival of SEO_FESTIVALS) {
      for (const locale of SEO_LOCALES) {
        const path = sectionPath("calendrier", locale, festival.slugs[locale]);
        expect(pages.find((p) => p.path === path)?.path ?? null).toBe(path);
      }
    }
  });

  it("calcule les pages hébraïques sur Jérusalem, pas sur Paris", () => {
    // En diaspora, le second jour de Yom Tov double le premier : Souccot y
    // dure un jour de fête de plus, et Simhat Torah y est un jour à part,
    // le lendemain de Chemini Atséret. La page hébraïque s'adresse à un
    // lecteur qui est en Israël ; elle donnait pourtant les dates et les
    // heures d'allumage de Paris.
    const sukkotHe = pages.find((p) => p.path === "/he/chagim/sukkot")!;
    // Un seul jour de Yom Tov : la sortie tombe le samedi 26, pas le dimanche.
    expect(sukkotHe.bodyHtml).toContain("שבת, 26 בספט׳ בשעה 19:07");

    const simchatTorahHe = pages.find((p) => p.path === "/he/chagim/simchat-tora")!;
    expect(simchatTorahHe.bodyHtml).toContain("יום שבת, 3 באוקטובר 2026");
    expect(simchatTorahHe.bodyHtml).not.toContain("4 באוקטובר 2026");

    // Le français reste en diaspora, où Simhat Torah est le lendemain de
    // Chemini Atséret : le dimanche 4, pas le samedi 3.
    const simhatTorah = pages.find((p) => p.path === "/calendrier/simhat-torah")!;
    expect(simhatTorah.bodyHtml).toContain("dimanche 4 octobre 2026");
    const cheminiAtseret = pages.find((p) => p.path === "/calendrier/chemini-atseret")!;
    expect(cheminiAtseret.bodyHtml).toContain("samedi 3 octobre 2026");
    const souccot = pages.find((p) => p.path === "/calendrier/souccot")!;
    expect(souccot.bodyHtml).toContain("dim. 27 sept. à 20:25");
  });

  it("date la fête entière, 'Hol haMoed compris", () => {
    // Souccot dure sept jours, du 15 au 21 Tichri. La page n'en donnait que
    // les deux premiers (les seuls Yom Tov), sous un chapô annonçant « sept
    // jours durant » : le tableau contredisait son propre texte sur la
    // requête même à laquelle il répond.
    const souccot = pages.find((p) => p.path === "/calendrier/souccot")!;
    expect(souccot.bodyHtml).toContain("du samedi 26 septembre au vendredi 2 octobre 2026");
    expect(souccot.bodyHtml).toContain("du 15 au 21 Tichri 5787");
    // L'entrée et la sortie restent celles des jours de Yom Tov : ce sont les
    // seuls à en avoir, le 'Hol haMoed est ouvrable.
    expect(souccot.bodyHtml).toContain("dim. 27 sept. à 20:25");

    // Pessah a ses Yom Tov aux deux bouts, le 'Hol haMoed au milieu : la
    // plage couvre les huit jours, du 15 au 22 Nissan.
    const pessahDays = pages.find((p) => p.path === "/calendrier/pessah")!;
    expect(pessahDays.bodyHtml).toContain("du jeudi 22 au jeudi 29 avril 2027");
    expect(pessahDays.bodyHtml).toContain("du 15 au 22 Nissan 5787");

    // Une fête sans jour intermédiaire n'a pas la note, et ne s'étale pas.
    const rochHachana = pages.find((p) => p.path === "/calendrier/roch-hachana")!;
    expect(rochHachana.bodyHtml).not.toContain("'Hol haMoed");
  });

  it("date la fête de ses propres jours, pas du bloc de repos qui l'englobe", () => {
    // Chavouot 5789 tombe les 6 et 7 Sivan (dimanche 20 et lundi 21 mai 2029) ;
    // le samedi 19 est le Chabbat, réuni à la fête dans le même bloc de repos.
    // La page date la fête, pas le bloc : sinon elle commencerait un jour trop tôt.
    const chavouot = pages.find((p) => p.path === "/calendrier/chavouot")!;
    expect(chavouot.bodyHtml).toContain("du dimanche 20 au lundi 21 mai 2029");
    expect(chavouot.bodyHtml).toContain("Chavouot 2029 commence le samedi 19 mai 2029 au soir");
    expect(chavouot.bodyHtml).not.toContain("vendredi 18 mai 2029");

    // Sens inverse : Roch Hachana 5789 (jeudi 21 et vendredi 22 septembre 2028)
    // est suivi du Chabbat, que ses dates ne doivent pas absorber.
    const rochHachana = pages.find((p) => p.path === "/calendrier/roch-hachana")!;
    expect(rochHachana.bodyHtml).toContain("du jeudi 21 au vendredi 22 septembre 2028");
    expect(rochHachana.bodyHtml).not.toContain("au samedi 23 septembre 2028");
  });

  it("ne prête pas à Yom Kippour des jours de fête doublés en diaspora", () => {
    const kippour = pages.find((p) => p.path === "/calendrier/yom-kippour")!;
    expect(kippour.bodyHtml).toContain("le travail y est interdit comme à Chabbat");
    expect(kippour.bodyHtml).not.toContain("doublés");
  });

  it("porte les heures d'entrée et de sortie d'un Yom Tov", () => {
    expect(pessah.bodyHtml).toContain("Entrée");
    expect(pessah.bodyHtml).toContain("Sortie");
    expect(pessah.bodyHtml.match(/\d{2}:\d{2}/g)?.length).toBeGreaterThanOrEqual(10);
    // Pessah compte deux blocs séparés par le 'Hol haMoed : la page le dit.
    expect(pessah.bodyHtml).toContain("'Hol haMoed");
  });

  it("ne promet ni entrée ni sortie à un jour de jeûne", () => {
    expect(tichaBeav.bodyHtml).not.toContain("<th>Entrée</th>");
    expect(tichaBeav.bodyHtml).toContain("le travail y reste permis");
    expect(tichaBeav.bodyHtml).toContain("Quand tombe 9 Av");
  });

  it("émet un fil d'Ariane à trois niveaux + FAQPage", () => {
    const types = (pessah.jsonLd ?? []).map((o) => o["@type"]);
    expect(types).toContain("BreadcrumbList");
    expect(types).toContain("FAQPage");
    const crumb = (pessah.jsonLd ?? []).find((o) => o["@type"] === "BreadcrumbList") as {
      itemListElement: { name: string }[];
    };
    expect(crumb.itemListElement).toHaveLength(3);
    expect(crumb.itemListElement[2].name).toBe("Pessah");
  });

  it("le calendrier lie chaque page de fête", () => {
    for (const festival of SEO_FESTIVALS) {
      expect(calendrier.bodyHtml).toContain(`href="/calendrier/${festival.slugs.fr}"`);
    }
  });
});

describe("guidePages /zmanim", () => {
  const zmanim = guidePages.find((p) => p.path === "/zmanim")!;

  it("explique chaque horaire de la journée", () => {
    for (const term of [
      "Alot haCha'har",
      "Misheyakir",
      "Netz haHama",
      "Fin du Chéma",
      "'Hatsot",
      "Min'ha guedola",
      "Plag hamin'ha",
      "Chkia",
      "Tsét haKokhavim",
      "heures zmaniot",
    ]) {
      expect(zmanim.bodyHtml).toContain(term);
    }
  });

  it("émet BreadcrumbList + FAQPage + Article", () => {
    const types = (zmanim.jsonLd ?? []).map((o) => o["@type"]);
    expect(types).toContain("BreadcrumbList");
    expect(types).toContain("FAQPage");
    expect(types).toContain("Article");
  });

  it("est liée depuis le pied de page et depuis les horaires", () => {
    expect(staticFooterHtml).toContain('href="/zmanim"');
    expect(horaires.bodyHtml).toContain('href="/zmanim"');
  });
});

describe("upcomingRestPeriods", () => {
  const periods = upcomingRestPeriods(DEFAULT_PLACE, NOW, 12 * 7);

  it("couvre chaque semaine de l'horizon", () => {
    // Douze semaines contiennent au moins douze Chabbatot (les fêtes peuvent
    // ajouter des blocs).
    expect(periods.length).toBeGreaterThanOrEqual(12);
  });

  it("ne renvoie que des blocs à venir, en ordre chronologique", () => {
    for (const p of periods) expect(p.end!.getTime()).toBeGreaterThan(NOW.getTime());
    const starts = periods.map((p) => p.start.getTime());
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
  });
});

describe("buildAppShell", () => {
  it("retire le canonique et og:url du shell attrape-tout", () => {
    const template = [
      "<head>",
      '<link rel="canonical" href="https://petite-jerusalem.fr/" />',
      '<meta property="og:url" content="https://petite-jerusalem.fr/" />',
      '<meta property="og:title" content="t" />',
      "</head>",
    ].join("\n");
    const shell = buildAppShell(template);
    expect(shell).not.toContain('rel="canonical"');
    expect(shell).not.toContain('property="og:url"');
    // Le reste du head est intact.
    expect(shell).toContain('property="og:title"');
  });
});

describe("la paracha au calendrier du lieu", () => {
  // Semaine du 18 mai 2026 : Chavou'ot 5786 tombe le vendredi 22 mai. En
  // Israël, la fête ne dure qu'un jour et le Chabbat du 23 lit Nasso ; en
  // diaspora, ce Chabbat est le second jour de la fête, sans paracha, et les
  // deux cycles restent décalés d'une semaine jusqu'au 27 juin.
  let body: (path: string) => string;
  beforeAll(() => {
    const { pages: may } = buildZmanimSeoPages(new Date("2026-05-18T10:00:00Z"));
    body = (path) => may.find((p) => p.path === path)!.bodyHtml;
  }, 60_000);

  it("nomme Nasso le Chabbat qui suit Chavou'ot à Jérusalem", () => {
    expect(body("/horaires/jerusalem")).toContain("Chavou'ot · Chabbat Nasso");
    expect(body("/horaires/tel-aviv")).toContain("Chavou'ot · Chabbat Nasso");
  });

  it("sépare Houkat et Balak en Israël, les double en diaspora", () => {
    const jerusalem = body("/horaires/jerusalem");
    expect(jerusalem).toContain("Chabbat Houkat<");
    expect(jerusalem).toContain("Chabbat Balak<");
    expect(jerusalem).not.toContain("Houkat - Balak");
    expect(body("/horaires")).toContain("Chabbat Houkat - Balak");
  });

  it("garde la diaspora à Paris : Chavou'ot sans paracha, puis Nasso", () => {
    const paris = body("/horaires");
    expect(paris).toContain("Chabbat Chavou'ot");
    expect(paris).not.toContain("Chavou'ot · Chabbat");
    expect(paris).toContain("Chabbat Nasso");
  });
});
