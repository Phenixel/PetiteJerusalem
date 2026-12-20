/**
 * Pages SEO des horaires et du calendrier, générées au build, dans les trois
 * langues.
 *
 * Ces routes existent dans l'application (ZmanimPage, CalendarPage) mais,
 * sans ce module, les crawlers ne recevaient que la coquille vide app.html :
 * rien à indexer pour « horaires de chabbat », « allumage des bougies », « à
 * quelle heure est le netz » ou « date de Roch Hachana ». On prérend donc un
 * contenu réel, calculé à la date du build :
 *
 * - /horaires : les prochains horaires d'entrée et de sortie de Chabbat et
 *   des fêtes à Paris, les zmanim du jour, la paracha des semaines qui
 *   viennent et l'annuaire des villes ;
 * - /horaires/<ville> : la même chose pour chaque ville du catalogue ;
 * - /calendrier : les fêtes de l'année hébraïque en cours et de la suivante,
 *   plus les dates des grandes fêtes sur plusieurs années ;
 * - /calendrier/<fete> : une page par fête, avec ses dates sur six ans et ses
 *   heures d'entrée et de sortie.
 *
 * Chacune existe en français, en anglais et en hébreu, à trois adresses
 * distinctes (/horaires, /en/shabbat-times, /he/zmanei-shabbat) reliées par
 * des hreflang : sans cela, seule la version française était visible des
 * moteurs. Les phrases vivent dans zmanimSeoStrings.ts, écrites langue par
 * langue ; ce module n'assemble que les tableaux et les liens.
 *
 * Il vit à part de seoPages.ts : il importe @hebcal/core (via zmanimService),
 * trop lourd pour les chunks des vues qui importent seoPages (ContentPage,
 * TehilimPage). Il n'est chargé que par scripts/prerender-seo.mjs (au build,
 * via jiti), par scripts/indexnow.mjs et par les tests. Les horaires montrés
 * aux visiteurs, eux, restent calculés sur l'appareil : Vue remplace ce
 * contenu au montage.
 *
 * Les heures embarquées sont calculées à la date du build. Les tableaux
 * couvrent plusieurs semaines ou plusieurs années pour rester justes entre
 * deux déploiements, et chaque ligne est datée : même ancienne, elle reste
 * exacte.
 */

import { HDate, Locale, Sedra } from "@hebcal/core";
import citiesJson from "../datas/cities.json";
import localeMessages from "../locales/fr";
import enMessages from "../locales/en";
import heMessages from "../locales/he";
import { getParashaForShabbat } from "../services/dailyCycles";
import { haversineKm } from "../services/geo";
import { hubPath } from "./etudeTexts";
import {
  DEFAULT_PLACE,
  localCandleLightingMinutes,
  computeZmanim,
  festivalsOn,
  formatHebrewDate,
  formatZmanTime,
  hebrewDayOf,
  holidayNamesOn,
  nightfallOf,
  placeFromCity,
  restPeriodAt,
  yearCalendar,
  type CalendarEntry,
  type City,
  type RestPeriod,
  type ZmanimPlace,
} from "../services/zmanimService";
import { SEO_FESTIVALS, type SeoFestival } from "./zmanimFestivals";
import { festivalLinks } from "./festivalLinks";
import { festivalShortDates } from "./festivalDates";
import { APP_STORE_URL, PLAY_STORE_URL } from "../config/stores";
import {
  COUNTRY_ORDER,
  FEATURED_CITY_NAMES,
  HUB_CITY_NAME,
  cityName,
  citySlug,
  countryName,
  inCountry,
} from "./zmanimCities";
import { ZMANIM_STRINGS, type Faq, type ZmanimLinks, type ZmanimStrings } from "./zmanimSeoStrings";
import { SEO_LOCALES, alternatesOf, fileForPath, sectionPath, type SeoLocale } from "./seoLocales";
import {
  SITE_URL,
  breadcrumb,
  faqHtml,
  faqJsonLd,
  type SeoPage,
  type SitemapEntry,
} from "./seoPages";

const TZ = DEFAULT_PLACE.tzid;

/** Jérusalem, telle que le catalogue des villes la porte. */
const JERUSALEM_PLACE: ZmanimPlace = {
  source: "city",
  latitude: 31.769,
  longitude: 35.2163,
  tzid: "Asia/Jerusalem",
  city: "Jérusalem",
};

/**
 * Le lieu de référence des pages de calendrier, langue par langue.
 *
 * Tout le prérendu se calculait sur Paris, y compris les pages hébraïques :
 * `/he/chagim/simchat-tora` annonçait Simhat Torah « du 3 au 4 octobre », avec
 * l'heure d'allumage de Paris, à un lecteur qui est en Israël, où la fête
 * tombe le 3 et s'y arrête. Ce n'est pas un écart d'une heure, c'est un jour
 * de fête en trop : en diaspora, le second jour de Yom Tov double le premier,
 * et Souccot comme Pessah y durent un jour de plus.
 *
 * La page hébraïque se calcule donc sur Jérusalem, le français et l'anglais
 * restent en diaspora. Le tzid suffit à `yearCalendar` pour basculer le
 * calendrier (voir isIsraelPlace), et l'allumage y passe de lui-même à
 * quarante minutes, l'usage de Jérusalem.
 */
const CALENDAR_PLACE: Record<SeoLocale, ZmanimPlace> = {
  fr: DEFAULT_PLACE,
  en: DEFAULT_PLACE,
  he: JERUSALEM_PLACE,
};

/** La ville dont les pages de calendrier donnent les heures, par langue. */
const CALENDAR_CITY: Record<SeoLocale, string> = {
  fr: HUB_CITY_NAME,
  en: HUB_CITY_NAME,
  he: "Jérusalem",
};

/** Les libellés des zmanim, déjà traduits pour l'application. */
const ZMAN_MESSAGES: Record<
  SeoLocale,
  { names: Record<string, string>; hints: Record<string, string> }
> = {
  fr: localeMessages.zmanim as never,
  en: enMessages.zmanim as never,
  he: heMessages.zmanim as never,
};

/** Israël ou diaspora, pour le cycle des parachiot (même règle que zmanimService). */
const isIsraelPlace = (place: ZmanimPlace): boolean => place.tzid === "Asia/Jerusalem";

/** hebcal-fr écrit « H̲anoukah » (H + trait souscrit) : on retire la marque. */
const cleanName = (name: string): string => name.replace(/[̱̲]/g, "");

/** « 20:32 », l'instant vu du lieu. */
const clock = (date: Date, tz: string, locale: SeoLocale): string =>
  formatZmanTime(date, tz, locale);

/** « vendredi 21 août 2026 », un instant précis vu du lieu. */
const instantDayYear = (date: Date, tz: string, s: ZmanimStrings): string =>
  new Intl.DateTimeFormat(s.intl, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: tz,
  }).format(date);

/** « ven. 11 sept. à 19:54 » : la cellule compacte d'un tableau d'horaires. */
const instantCell = (date: Date, tz: string, locale: SeoLocale, s: ZmanimStrings): string =>
  s.at(
    new Intl.DateTimeFormat(s.intl, {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: tz,
    }).format(date),
    clock(date, tz, locale),
  );

// Les dates civiles issues de HDate.greg() sont construites à midi dans le
// repère local de la machine : on les formate sans fuseau, dans ce même
// repère, pour ne jamais glisser d'un jour (même logique que CalendarPage).

/**
 * « 2026-09-26 » : le jour civil d'une date hébraïque, pour les données
 * structurées. Lu dans le même repère local que les formateurs ci-dessous,
 * pour ne jamais glisser d'un jour.
 */
const isoDay = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;

/** « samedi 12 septembre 2026 », le jour civil d'une date hébraïque. */
const civilDayYear = (date: Date, s: ZmanimStrings): string =>
  new Intl.DateTimeFormat(s.intl, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);

/**
 * Le début d'une plage « du samedi 12 au dimanche 13 septembre 2026 » : le
 * mois ne s'écrit qu'une fois quand les deux bouts le partagent, mais il
 * reparaît dès que la plage change de mois (« du samedi 31 mars au samedi
 * 7 avril 2029 »), sans quoi la première date devient fausse.
 */
const civilRangeStart = (from: Date, to: Date, s: ZmanimStrings): string => {
  const sameYear = from.getFullYear() === to.getFullYear();
  return new Intl.DateTimeFormat(s.intl, {
    weekday: "long",
    day: "numeric",
    ...(sameYear && from.getMonth() === to.getMonth() ? {} : { month: "long" }),
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(from);
};

/**
 * « 15 Nissan 5786 », ou « du 15 au 22 Nissan 5786 » : le mois hébraïque ne
 * s'écrit qu'une fois quand la plage n'en change pas.
 */
function hebrewRange(first: HDate, last: HDate, locale: SeoLocale, s: ZmanimStrings): string {
  const to = formatHebrewDate(last, locale);
  if (first.abs() === last.abs()) return to;
  if (first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear()) {
    return s.range(String(first.getDate()), to);
  }
  return s.range(formatHebrewDate(first, locale), to);
}

/** « sam. 12 sept. », la cellule compacte d'une date civile. */
const civilCell = (date: Date, s: ZmanimStrings): string =>
  new Intl.DateTimeFormat(s.intl, { weekday: "short", day: "numeric", month: "short" }).format(
    date,
  );

/** « sam. 12 sept. 2026 » : la même, datée, quand la colonne ne dit pas l'année. */
const civilCellYear = (date: Date, s: ZmanimStrings): string =>
  new Intl.DateTimeFormat(s.intl, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);

/**
 * Les temps de repos (Chabbat et Yom Tov) à venir au lieu donné, du jour du
 * build à l'horizon demandé. Même parcours que restPeriodsNear, sans sa
 * limite à deux blocs : ici on veut le tableau des semaines qui viennent.
 */
export function upcomingRestPeriods(
  place: ZmanimPlace,
  now: Date,
  horizonDays: number,
  locale: SeoLocale = "fr",
): RestPeriod[] {
  const periods: RestPeriod[] = [];
  const firstAbs = hebrewDayOf(place, now).abs();
  let abs = firstAbs;
  while (abs <= firstAbs + horizonDays) {
    const period = restPeriodAt(place, new HDate(abs), locale);
    if (!period) {
      abs += 1;
      continue;
    }
    if (!period.end || period.end.getTime() > now.getTime()) periods.push(period);
    abs = period.last.abs() + 1;
  }
  return periods;
}

/** « Ki Tétzé », ou « Nitzavim - Vayelekh » pour une paracha double. */
function parashaName(place: ZmanimPlace, period: RestPeriod, locale: SeoLocale): string | null {
  if (!period.shabbat) return null;
  const hd = new HDate(period.shabbat);
  const reading = new Sedra(hd.getFullYear(), isIsraelPlace(place)).lookup(hd);
  if (reading.chag) return null;
  return reading.parsha.map((name) => cleanName(Locale.gettext(name, locale))).join(" - ");
}

/**
 * « Chabbat Ki Tétzé », « Chabbat Roch Hachanah », « Yom Kippour », ou
 * « Chavou'ot · Chabbat Nasso ».
 *
 * Un bloc de repos réunit parfois une fête et le Chabbat qui la suit sans en
 * faire partie : en Israël, Chavou'ot 5786 tombe le vendredi 22 mai 2026 et le
 * Chabbat du 23 lit Nasso, que la diaspora, encore en fête, ne lit pas. Ce
 * Chabbat garde alors sa paracha, au calendrier du lieu ; sans elle, Nasso
 * n'apparaissait nulle part sur la page de Jérusalem.
 */
function periodLabel(place: ZmanimPlace, period: RestPeriod, locale: SeoLocale, s: ZmanimStrings) {
  if (period.festivals.length) {
    const names = cleanName(period.festivals.join(" · "));
    if (!period.shabbat) return names;
    const parasha = parashaName(place, period, locale);
    return parasha ? `${names} · ${s.shabbatOf(parasha)}` : s.shabbatOf(names);
  }
  const parasha = parashaName(place, period, locale);
  return parasha ? s.shabbatOf(parasha) : s.shabbat;
}

/** Les lignes du tableau entrée/sortie d'un lieu. */
function restRows(
  place: ZmanimPlace,
  periods: RestPeriod[],
  locale: SeoLocale,
  s: ZmanimStrings,
): string {
  return periods
    .map(
      (p) => `
          <tr>
            <td>${periodLabel(place, p, locale, s)}</td>
            <td>${instantCell(p.start, place.tzid, locale, s)}</td>
            <td>${p.end ? instantCell(p.end, place.tzid, locale, s) : ""}</td>
          </tr>`,
    )
    .join("");
}

/** Un tableau, en-tête et lignes. */
const table = (head: string[], rows: string): string => `
      <table class="seo-table">
        <thead>
          <tr>${head.map((cell) => `<th>${cell}</th>`).join("")}</tr>
        </thead>
        <tbody>${rows}
        </tbody>
      </table>`;

/** Une section : un titre, puis ce qui suit. */
const section = (title: string, html: string): string => `
    <section class="seo-section">
      <h2>${title}</h2>
      ${html}
    </section>`;

// ---- Les zmanim du jour, prérendus --------------------------------------

/**
 * Les horaires halakhiques de la journée, nommés comme dans l'application
 * (mêmes libellés que src/locales, jamais deux vocabulaires pour la même
 * chose) et suivis de ce qu'ils marquent.
 *
 * Le tableau vaut pour le jour du build : il est daté en toutes lettres, et
 * la page rappelle que l'application recalcule celui d'aujourd'hui. C'est ce
 * qui manquait pour qu'une recherche « heure du netz à Lyon » trouve autre
 * chose qu'une coquille vide.
 */
function zmanimTable(place: ZmanimPlace, now: Date, locale: SeoLocale, s: ZmanimStrings): string {
  const times = computeZmanim(place, now);
  if (!times.length) return "";
  const { names, hints } = ZMAN_MESSAGES[locale];
  const rows = times
    .map(
      (zman) => `
          <tr>
            <td>${names[zman.key] ?? zman.key}</td>
            <td>${clock(zman.date, place.tzid, locale)}</td>
            <td>${hints[zman.key] ?? ""}</td>
          </tr>`,
    )
    .join("");
  return table(s.zmanimHead, rows);
}

/** L'heure d'un zman précis au lieu donné, pour les réponses de FAQ. */
function zmanAt(place: ZmanimPlace, now: Date, key: string, locale: SeoLocale): string | null {
  const zman = computeZmanim(place, now).find((z) => z.key === key);
  return zman ? clock(zman.date, place.tzid, locale) : null;
}

/**
 * Les questions de FAQ sur les zmanim d'un lieu, datées comme le reste : une
 * heure du jour du build reste vraie pour ce jour-là.
 */
function zmanimFaq(
  place: ZmanimPlace,
  now: Date,
  where: string,
  locale: SeoLocale,
  s: ZmanimStrings,
): Faq[] {
  const day = instantDayYear(now, place.tzid, s);
  const netz = zmanAt(place, now, "sunrise", locale);
  const chema = zmanAt(place, now, "sofZmanShma", locale);
  const chkia = zmanAt(place, now, "sunset", locale);
  const tzeit = zmanAt(place, now, "tzeit", locale);
  const faq: Faq[] = [];
  if (netz) faq.push(s.faqSunrise(where, day, netz));
  if (chema) faq.push(s.faqShema(where, day, chema));
  if (chkia && tzeit) faq.push(s.faqShkiaTzeit(where, day, chkia, tzeit));
  return faq;
}

// ---- Villes -------------------------------------------------------------

/**
 * Les villes qui reçoivent leur page : tout le catalogue sauf Paris, dont
 * /horaires est déjà la page. L'ordre du catalogue est celui du sélecteur de
 * l'application (les grandes communautés d'abord) ; on le garde.
 */
export function seoCities(): City[] {
  return (citiesJson as City[]).filter((city) => city.name !== HUB_CITY_NAME);
}

/** Distance approximative entre deux villes, en kilomètres (voir geo.ts). */
function distanceKm(a: City, b: City): number {
  return haversineKm(a.lat, a.lon, b.lat, b.lon);
}

/** Les villes les plus proches, pour un maillage qui suit la géographie. */
function nearestCities(city: City, all: City[], count: number): { city: City; km: number }[] {
  return all
    .filter((other) => other.name !== city.name)
    .map((other) => ({ city: other, km: distanceKm(city, other) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, count);
}

/** Le chemin de la page d'une ville, dans la langue demandée. */
const cityPath = (name: string, locale: SeoLocale): string =>
  name === HUB_CITY_NAME
    ? sectionPath("horaires", locale)
    : sectionPath("horaires", locale, citySlug(name));

/** Le lien d'une ville vers sa page d'horaires (Paris renvoie au hub). */
const cityLink = (name: string, locale: SeoLocale, s: ZmanimStrings): string =>
  `<a href="${cityPath(name, locale)}">${s.cityLink(cityName(name, locale))}</a>`;

/** L'annuaire complet, groupé par pays : le public d'abord, le reste ensuite. */
function citiesByCountry(cities: City[], locale: SeoLocale, s: ZmanimStrings): string {
  const groups = new Map<string, City[]>();
  for (const city of cities) {
    const group = groups.get(city.country);
    if (group) group.push(city);
    else groups.set(city.country, [city]);
  }
  const rank = (code: string): number => {
    const index = COUNTRY_ORDER.indexOf(code);
    return index === -1 ? COUNTRY_ORDER.length : index;
  };
  return [...groups.entries()]
    .sort(
      ([a], [b]) =>
        rank(a) - rank(b) || countryName(a, locale).localeCompare(countryName(b, locale), s.intl),
    )
    .map(([code, group]) => {
      const links = group
        .map((city) => `<li>${cityLink(city.name, locale, s)}</li>`)
        .join("\n          ");
      return `
      <h3>${s.countryHeading(inCountry(code, locale))}</h3>
      <ul>
          ${links}
      </ul>`;
    })
    .join("\n");
}

// ---- /horaires : horaires de Chabbat semaine par semaine -----------------

/** Douze semaines d'avance : le tableau reste juste entre deux déploiements. */
const HORAIRES_HORIZON_DAYS = 12 * 7;

/**
 * La paracha des Chabbats qui viennent, chacune liée à son texte dans la
 * bibliothèque : la question « quelle est la paracha de la semaine » est
 * l'une des plus posées, et la réponse mène ici à la lecture elle-même.
 * Calendrier de diaspora, comme le reste du hub (calculé pour Paris).
 */
/**
 * Le nom d'une paracha tel que le tableau l'affiche : celui de la
 * bibliothèque, rendu en hébreu sur la page hébraïque. La FAQ passe par le
 * même chemin, sans quoi elle nommerait la paracha en caractères latins au
 * milieu du texte hébreu.
 */
function parashaLabel(
  parasha: NonNullable<ReturnType<typeof getParashaForShabbat>>,
  index: number,
  locale: SeoLocale,
): string {
  const entry = parasha.entries[index];
  return locale === "he"
    ? (Locale.gettext(parasha.names[index] ?? entry.name, "he") ?? entry.name)
    : entry.name;
}

/**
 * Le tableau des parachiot à venir, au calendrier du lieu (Israël ou
 * diaspora), comme les libellés des blocs de repos (voir parashaName).
 */
function parashaRows(
  place: ZmanimPlace,
  periods: RestPeriod[],
  locale: SeoLocale,
  s: ZmanimStrings,
): string {
  return periods
    .flatMap((period) => {
      if (!period.shabbat) return [];
      const parasha = getParashaForShabbat(period.shabbat, isIsraelPlace(place));
      if (!parasha) return [];
      const links = parasha.entries
        .map(
          (entry, index) =>
            `<a href="${hubPath(entry)}">${parashaLabel(parasha, index, locale)}</a>`,
        )
        .join(" · ");
      return [
        `
          <tr>
            <td>${links}</td>
            <td>${civilCell(period.shabbat, s)}</td>
            <td>${instantCell(period.start, TZ, locale, s)}</td>
          </tr>`,
      ];
    })
    .join("");
}

/** Les chemins vers lesquels les pages d'une langue renvoient. */
const linksOf = (locale: SeoLocale): ZmanimLinks => ({
  horaires: sectionPath("horaires", locale),
  calendrier: sectionPath("calendrier", locale),
  zmanim: sectionPath("zmanim", locale),
  paracha: sectionPath("paracha", locale),
});

/** Le chemin de la page d'une fête, désignée par son slug français. */
function festivalPathOf(frSlug: string, locale: SeoLocale): string {
  const festival = SEO_FESTIVALS.find((f) => f.slugs.fr === frSlug);
  return sectionPath("calendrier", locale, festival ? festival.slugs[locale] : frSlug);
}

function buildHorairesPage(now: Date, locale: SeoLocale): SeoPage {
  const s = ZMANIM_STRINGS[locale];
  const links = linksOf(locale);
  const periods = upcomingRestPeriods(DEFAULT_PLACE, now, HORAIRES_HORIZON_DAYS, locale);
  const nextShabbat = periods.find((p) => p.shabbat) ?? periods[0];
  const cities = seoCities();
  const hubCity = cityName(HUB_CITY_NAME, locale);
  const day = instantDayYear(now, TZ, s);

  const featured = FEATURED_CITY_NAMES.map((name) => `<li>${cityLink(name, locale, s)}</li>`).join(
    "\n        ",
  );

  const currentShabbat = periods.find((p) => p.shabbat)?.shabbat;
  // La page hub est celle de Paris : son calendrier est celui de la diaspora,
  // mais c'est le lieu qui en décide, comme sur les pages de ville.
  const currentParasha = currentShabbat
    ? getParashaForShabbat(currentShabbat, isIsraelPlace(DEFAULT_PLACE))
    : null;

  const faq: Faq[] = [
    ...(nextShabbat
      ? [
          s.faqShabbatStart(
            hubCity,
            instantDayYear(nextShabbat.start, TZ, s),
            clock(nextShabbat.start, TZ, locale),
            18,
          ),
          ...(nextShabbat.end
            ? [
                s.faqShabbatEnd(
                  hubCity,
                  instantDayYear(nextShabbat.end, TZ, s),
                  clock(nextShabbat.end, TZ, locale),
                ),
              ]
            : []),
        ]
      : []),
    s.faqHowComputed(hubCity, 18),
    s.faqJerusalem,
    ...zmanimFaq(DEFAULT_PLACE, now, s.inCity(hubCity), locale, s),
    ...(currentParasha && currentShabbat
      ? [
          s.faqParasha(
            currentParasha.entries
              .map((_, index) => parashaLabel(currentParasha, index, locale))
              .join(" - "),
            civilDayYear(currentShabbat, s),
          ),
        ]
      : []),
    s.faqOffline,
  ];

  const path = sectionPath("horaires", locale);
  return {
    file: fileForPath(path),
    path,
    locale,
    alternates: alternatesOf("horaires"),
    title: s.hubTitle,
    description: s.hubDescription,
    sitemap: { priority: 0.8, changefreq: "weekly" },
    bodyHtml: `
  <main class="seo-article">
    <h1>${s.hubH1}</h1>
    <p class="seo-lead">${s.hubLead(hubCity)}</p>
${section(
  s.hubRestTitle(hubCity),
  `${table(s.restHead, restRows(DEFAULT_PLACE, periods, locale, s))}
      <p>${s.hubRestNote(hubCity)}</p>`,
)}
${section(
  s.zmanimTitle(hubCity, day),
  `<p>${s.zmanimIntro(hubCity, day)}</p>
      ${zmanimTable(DEFAULT_PLACE, now, locale, s)}
      <p>${s.zmanimGuideNote(links.zmanim)}</p>`,
)}
${section(
  s.parashaTitle,
  `<p>${s.parashaIntro(links.paracha)}</p>
      ${table(s.parashaHead, parashaRows(DEFAULT_PLACE, periods, locale, s))}`,
)}
${section(
  s.featuredTitle,
  `<p>${s.featuredIntro}</p>
      <ul>
        ${featured}
      </ul>`,
)}
${section(
  s.directoryTitle,
  `<p>${s.directoryIntro}</p>
      ${citiesByCountry(cities, locale, s)}`,
)}
${section(
  s.festivalsTitle,
  s.festivalsHtml(links, (slug) => festivalPathOf(slug, locale)),
)}

    ${faqHtml(faq, s.hubFaqHeading)}
  </main>`,
    jsonLd: [
      breadcrumb([
        { name: s.breadcrumbHome, path: sectionPath("home", locale) },
        { name: s.hubH1, path },
      ]),
      faqJsonLd(faq),
      // Les villes mises en avant seulement : les 242 pages sont dans le
      // sitemap et liées en clair dans le corps ; les répéter toutes ici ne
      // ferait qu'alourdir la page de vingt kilo-octets de JSON.
      {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: s.featuredTitle,
        itemListElement: FEATURED_CITY_NAMES.map((name, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: s.cityLink(cityName(name, locale)),
          url: `${SITE_URL}${cityPath(name, locale)}`,
        })),
      },
    ],
  };
}

// ---- /horaires/:ville : les horaires d'une ville -------------------------

function buildCityPage(city: City, all: City[], now: Date, locale: SeoLocale): SeoPage {
  const s = ZMANIM_STRINGS[locale];
  const links = linksOf(locale);
  const place = placeFromCity(city);
  const slug = citySlug(city.name);
  const name = cityName(city.name, locale);
  const tz = place.tzid;
  // L'usage DU LIEU, et non le réglage de qui lit : ces pages sont
  // prérendues, les mêmes pour tout le monde.
  const minutes = localCandleLightingMinutes(place);
  const periods = upcomingRestPeriods(place, now, HORAIRES_HORIZON_DAYS, locale);
  const nextShabbat = periods.find((p) => p.shabbat) ?? periods[0];
  const neighbours = nearestCities(city, all, 6);
  const day = instantDayYear(now, tz, s);

  const faq: Faq[] = [
    ...(nextShabbat
      ? [
          s.faqShabbatStart(
            name,
            instantDayYear(nextShabbat.start, tz, s),
            clock(nextShabbat.start, tz, locale),
            minutes,
          ),
          ...(nextShabbat.end
            ? [
                s.faqShabbatEnd(
                  name,
                  instantDayYear(nextShabbat.end, tz, s),
                  clock(nextShabbat.end, tz, locale),
                ),
              ]
            : []),
        ]
      : []),
    s.faqHowComputed(name, minutes),
    ...zmanimFaq(place, now, s.inCity(name), locale, s),
  ];

  const neighbourLinks = neighbours
    .map(
      ({ city: other, km }) =>
        `<li>${cityLink(other.name, locale, s)} ${s.distance(Math.round(km))}</li>`,
    )
    .join("\n        ");

  // Dix-huit minutes est l'usage le plus répandu : on ne le commente pas.
  // Tout écart, lui, se dit, sans quoi le lecteur croirait à une erreur.
  const candleNote = minutes === 18 ? "" : `<p>${s.cityCandleNote(name, minutes)}</p>`;
  const path = sectionPath("horaires", locale, slug);

  return {
    file: fileForPath(path),
    path,
    locale,
    alternates: alternatesOf("horaires", slug),
    title: s.cityTitle(name),
    description: s.cityDescription(name),
    sitemap: { priority: 0.6, changefreq: "weekly" },
    bodyHtml: `
  <main class="seo-article">
    <h1>${s.cityH1(name)}</h1>
    <p class="seo-lead">${s.cityLead(name, minutes)}</p>
${section(
  s.cityRestTitle(name),
  `${table(s.restHead, restRows(place, periods, locale, s))}
      ${candleNote}
      <p>${s.cityRestNote(name, minutes, links)}</p>`,
)}
${section(
  s.zmanimTitle(name, day),
  `<p>${s.cityZmanimIntro(name, day)}</p>
      ${zmanimTable(place, now, locale, s)}
      <p>${s.zmanimGuideNote(links.zmanim)}</p>`,
)}
${section(
  s.neighboursTitle(name),
  `<p>${s.neighboursIntro(name, inCountry(city.country, locale))}</p>
      <ul>
        ${neighbourLinks}
      </ul>`,
)}

    ${faqHtml(faq, s.cityFaqHeading(name))}
  </main>`,
    jsonLd: [
      breadcrumb([
        { name: s.breadcrumbHome, path: sectionPath("home", locale) },
        { name: s.hubH1, path: links.horaires },
        { name, path },
      ]),
      faqJsonLd(faq),
    ],
  };
}

// ---- Les fêtes : socle commun au calendrier et aux pages par fête --------

/** Combien d'années hébraïques les tableaux et les FAQ des fêtes couvrent. */
const FESTIVAL_YEARS = 6;

/** L'année hébraïque à partir de laquelle on compte, au jour du build. */
const openingHebrewYear = (now: Date): number => {
  const todayHd = hebrewDayOf(DEFAULT_PLACE, now);
  const entries = yearCalendar(DEFAULT_PLACE, todayHd.getFullYear(), "fr");
  return entries.some((entry) => entry.last.abs() >= todayHd.abs())
    ? todayHd.getFullYear()
    : todayHd.getFullYear() + 1;
};

/** Une année hébraïque et ses fêtes, dans une langue. */
type YearEntries = { year: number; entries: CalendarEntry[] };

/**
 * Les entrées d'une fête dans une année, reconnues à leur nom hebcal exact
 * dans la langue du calendrier. L'égalité est stricte : sans quoi Pourim
 * attraperait Chouchan Pourim. Pessah en compte deux, séparées par le
 * 'Hol haMoed.
 */
function entriesOf(entries: CalendarEntry[], def: SeoFestival, locale: SeoLocale) {
  // Un bloc de repos peut réunir deux fêtes sous un nom composé (« Chemini
  // Atzéret · Simhat Torah » en diaspora) et n'en porter qu'une en Israël, où
  // les deux tombent le même jour. On compare donc nom à nom, de part et
  // d'autre : l'égalité reste stricte sur chacun, sans quoi Pourim
  // attraperait Chouchan Pourim.
  const wanted = def.names[locale].split(" · ");
  return entries.filter((entry) =>
    cleanName(entry.name)
      .split(" · ")
      .some((name) => wanted.includes(name)),
  );
}

/**
 * Un bloc d'une fête, réduit à ses propres jours.
 *
 * Les entrées du calendrier portent les bornes du bloc de repos entier, qui
 * réunit la fête et le Chabbat qui la jouxte : c'est la bonne présentation
 * pour le calendrier (on vit le bloc d'un trait), mais pas pour dater la fête.
 * Présenté tel quel, Chavouot 5789 « commencerait » le vendredi soir, un jour
 * trop tôt : le samedi 5 Sivan est le Chabbat, pas la fête. Ici, les dates
 * sont celles de la fête seule ; l'entrée est l'allumage de sa veille (la
 * sortie du Chabbat quand la veille en est un), la sortie celle de son
 * dernier jour.
 */
type FestivalBlock = { first: HDate; last: HDate; start: Date | null; end: Date | null };

function festivalBlock(entry: CalendarEntry, def: SeoFestival, locale: SeoLocale): FestivalBlock {
  // « Chemini Atzéret · Simhat Torah » : le nom d'un bloc peut réunir deux
  // fêtes, chaque jour n'en porte qu'une.
  const wanted = def.names[locale].split(" · ");
  let first: HDate | null = null;
  let last: HDate | null = null;
  for (let day = entry.first; day.abs() <= entry.last.abs(); day = day.next()) {
    const owns = festivalsOn(CALENDAR_PLACE[locale], day, locale).some((name) =>
      wanted.includes(cleanName(name)),
    );
    if (!owns) continue;
    first ??= day;
    last = day;
  }
  // Fête sans bloc de repos ('Hanouka, Pourim, les jeûnes) : ses bornes sont
  // déjà les siennes, et elle n'a ni entrée ni sortie.
  if (!first || !last || !entry.period) {
    return { first: entry.first, last: entry.last, start: null, end: null };
  }
  // Inside the block, a festival starts and ends at the lighting of the
  // evening between two holy days, the one the times page gives
  // (RestPeriod.lightings): not at ordinary nightfall, which falls earlier
  // since the margin of Chabbat left it (December 2026), and which the
  // opinion of Rav Ovadia never used for that lighting.
  const lightingOf = (day: HDate): Date | null =>
    entry.period?.lightings.find((l) => l.day.abs() === day.abs())?.at ?? null;
  const start =
    first.abs() === entry.first.abs()
      ? entry.period.start
      : (lightingOf(first) ?? nightfallOf(CALENDAR_PLACE[locale], first.prev()));
  const end =
    last.abs() === entry.last.abs()
      ? entry.period.end
      : (lightingOf(last.next()) ?? nightfallOf(CALENDAR_PLACE[locale], last));
  return { first, last, start, end };
}

/**
 * Les blocs d'une fête dans une année, réduits à leurs propres jours.
 *
 * Une fête que hebcal ne nomme pas à part (Hochaana Rabba, septième jour de
 * Souccot) n'a aucune entrée à filtrer : c'est sa date hébraïque qui la
 * donne, et son jour n'a ni entrée ni sortie, le travail y étant permis.
 */
function blocksOf(entries: CalendarEntry[], def: SeoFestival, locale: SeoLocale): FestivalBlock[] {
  if (def.hebrewDate) {
    const year = entries[0]?.first.getFullYear();
    if (!year) return [];
    const day = new HDate(def.hebrewDate.day, def.hebrewDate.month, year);
    return [{ first: day, last: day, start: null, end: null }];
  }
  return entriesOf(entries, def, locale).map((entry) => festivalBlock(entry, def, locale));
}

/** Garde-fou du parcours jour par jour : aucune fête ne dure dix jours. */
const MAX_FESTIVAL_DAYS = 10;

/** Ce jour porte-t-il cette fête, Yom Tov ou 'Hol haMoed ? */
function carriesFestival(day: HDate, def: SeoFestival, locale: SeoLocale): boolean {
  // Une fête tenue par sa date est ce seul jour : la chercher par son nom
  // l'étendrait à toute la fête dont elle fait partie (Hochaana Rabba
  // avalerait les sept jours de Souccot).
  if (def.hebrewDate) return false;
  const wanted = def.names[locale].split(" · ");
  return holidayNamesOn(CALENDAR_PLACE[locale], day, locale).some((name) =>
    wanted.includes(cleanName(name)),
  );
}

/**
 * La fête entière, 'Hol haMoed compris : du 15 au 21 Tichri pour Souccot, du
 * 15 au 22 Nissan pour Pessah.
 *
 * Les blocs, eux, ne portent que les jours de Yom Tov : ce sont les seuls à
 * avoir une entrée et une sortie, et c'est à eux que le calendrier de
 * l'année se tient. Mais la page répond à « quand tombe Souccot ? », et
 * Souccot dure sept jours : s'en tenir aux blocs faisait dire à la page
 * « du 26 au 27 septembre » juste sous un chapô annonçant « sept jours
 * durant ». On repart donc des blocs et on s'étend de part et d'autre tant
 * que le jour porte encore le nom de la fête.
 *
 * Les fêtes sans 'Hol haMoed (Roch Hachana, les jeûnes, Pourim) rendent
 * exactement leurs blocs : le parcours s'arrête au premier jour qui ne les
 * porte pas.
 */
function fullSpanOf(blocks: FestivalBlock[], def: SeoFestival, locale: SeoLocale): DaySpan | null {
  const span = spanOf(blocks);
  if (!span) return null;
  let first = span.first.first;
  for (let i = 0; i < MAX_FESTIVAL_DAYS && carriesFestival(first.prev(), def, locale); i++) {
    first = first.prev();
  }
  let last = span.last.last;
  for (let i = 0; i < MAX_FESTIVAL_DAYS && carriesFestival(last.next(), def, locale); i++) {
    last = last.next();
  }
  return { first, last };
}

/** La fête a-t-elle des jours intermédiaires, hors de ses Yom Tov ? */
function hasCholHamoed(blocks: FestivalBlock[], full: DaySpan | null): boolean {
  if (!full) return false;
  const yomTovDays = blocks.reduce(
    (total, block) => total + (block.last.abs() - block.first.abs() + 1),
    0,
  );
  return full.last.abs() - full.first.abs() + 1 > yomTovDays;
}

/** Des jours qui se suivent : un bloc de repos, ou un bloc de fête réduit. */
type DaySpan = { first: HDate; last: HDate };

/** « jeudi 22 avril 2027 », ou « du jeudi 22 au vendredi 23 avril 2027 ». */
function entryRange(entry: DaySpan, s: ZmanimStrings): string {
  if (entry.first.abs() === entry.last.abs()) return civilDayYear(entry.first.greg(), s);
  const from = entry.first.greg();
  const to = entry.last.greg();
  return s.range(civilRangeStart(from, to, s), civilDayYear(to, s));
}

/** La plage complète d'une fête en plusieurs blocs (Pessah, du 15 au 22 Nissan). */
function spanOf<T extends DaySpan>(entries: T[]): { first: T; last: T } | null {
  if (!entries.length) return null;
  return { first: entries[0], last: entries[entries.length - 1] };
}

/** La question-réponse « Quand tombe X ? » d'une fête, une année donnée. */
function festivalFaq(
  def: SeoFestival,
  blocks: FestivalBlock[],
  locale: SeoLocale,
  s: ZmanimStrings,
): Faq | null {
  const span = spanOf(blocks);
  const full = fullSpanOf(blocks, def, locale);
  if (!span || !full) return null;
  const label = def.labels[locale];
  const year = full.first.greg().getFullYear();
  const tz = CALENDAR_PLACE[locale].tzid;
  const hubCity = cityName(CALENDAR_CITY[locale], locale);
  // La fête entière, jours intermédiaires compris : c'est la réponse à
  // « quand tombe Souccot ? ». L'entrée et la sortie, elles, restent celles
  // des jours de Yom Tov, les seuls à en avoir.
  const when = entryRange(full, s);
  if (span.first.start && span.last.end) {
    const startDay = instantDayYear(span.first.start, tz, s);
    const startTime = clock(span.first.start, tz, locale);
    const endDay = instantDayYear(span.last.end, tz, s);
    const endTime = clock(span.last.end, tz, locale);
    return hasCholHamoed(blocks, full)
      ? s.faqWhenFestivalDays(label, year, when, startDay, startTime, endDay, endTime, hubCity)
      : s.faqWhenFestival(label, year, startDay, startTime, endDay, endTime, hubCity);
  }
  if (def.slugs.fr === "hanouka") {
    const eve = new Date(full.first.greg());
    eve.setDate(eve.getDate() - 1);
    return s.faqWhenHanukkah(label, year, civilDayYear(eve, s), when);
  }
  if (def.fast) return s.faqWhenFast(label, year, when, def.fast);
  return s.faqWhenPlain(label, year, when);
}

// ---- /calendrier : les fêtes de l'année en cours et de la suivante -------

/** « Chabbat Roch Hachanah » quand le bloc englobe un Chabbat, sinon le nom. */
function entryTitle(entry: CalendarEntry, s: ZmanimStrings): string {
  const name = cleanName(entry.name);
  return entry.period?.shabbat ? s.shabbatOf(name) : name;
}

/** Le nom de l'entrée, lié à sa page de fête quand elle en a une. */
function entryTitleLinked(entry: CalendarEntry, locale: SeoLocale, s: ZmanimStrings): string {
  const def = SEO_FESTIVALS.find((f) => f.names[locale] === cleanName(entry.name));
  const title = entryTitle(entry, s);
  return def
    ? `<a href="${sectionPath("calendrier", locale, def.slugs[locale])}">${title}</a>`
    : title;
}

function calendarRow(entry: CalendarEntry, locale: SeoLocale, s: ZmanimStrings): string {
  const period = entry.period;
  return `
          <tr>
            <td>${entryTitleLinked(entry, locale, s)}</td>
            <td>${entryRange(entry, s)}</td>
            <td>${period ? instantCell(period.start, CALENDAR_PLACE[locale].tzid, locale, s) : ""}</td>
            <td>${period?.end ? instantCell(period.end, CALENDAR_PLACE[locale].tzid, locale, s) : ""}</td>
          </tr>`;
}

/**
 * Le tableau « les grandes fêtes, année après année ».
 *
 * Une colonne par année hébraïque, pas par année civile : une même année
 * hébraïque s'étale sur deux années civiles (Roch Hachana 5786 est en 2025,
 * Pessah 5786 en 2026), et une colonne « 2026 » mentirait sur la moitié de
 * ses lignes. Les cellules portent donc leur année.
 */
function multiYearTable(years: YearEntries[], locale: SeoLocale, s: ZmanimStrings): string {
  const head = years.map(({ year, entries }) => {
    const from = entries[0]?.first.greg().getFullYear();
    const to = entries[entries.length - 1]?.last.greg().getFullYear();
    const civil = from && to ? ` (${from === to ? from : `${from}-${to}`})` : "";
    return `${year}${civil}`;
  });
  const rows = SEO_FESTIVALS.map((def) => {
    const cells = years
      .map((year) => {
        const span = spanOf(blocksOf(year.entries, def, locale));
        return `<td>${span ? civilCellYear(span.first.first.greg(), s) : ""}</td>`;
      })
      .join("");
    return `
          <tr>
            <td><a href="${sectionPath("calendrier", locale, def.slugs[locale])}">${def.labels[locale]}</a></td>${cells}
          </tr>`;
  }).join("");
  return table([s.multiYearHead, ...head], rows);
}

function buildCalendrierPage(now: Date, years: YearEntries[], locale: SeoLocale): SeoPage {
  const s = ZMANIM_STRINGS[locale];
  const links = linksOf(locale);
  const today = hebrewDayOf(CALENDAR_PLACE[locale], now).abs();
  const openingYear = years[0].year;
  const nextYear = years[1].year;
  const openingEntries = years[0].entries.filter((entry) => entry.last.abs() >= today);
  const nextEntries = years[1].entries;

  // Années civiles couvertes par ce qui est affiché : du jour du build à la
  // dernière fête de la dernière année hébraïque calculée.
  const civilFrom = now.getFullYear();
  const lastEntries = years[years.length - 1].entries;
  const lastEntry = lastEntries[lastEntries.length - 1];
  const civilTo = lastEntry ? lastEntry.last.greg().getFullYear() : civilFrom + 1;

  const faq = SEO_FESTIVALS.flatMap((def) => {
    for (const year of years) {
      // La fête entière tant qu'elle n'est pas finie : filtrée bloc par bloc,
      // un build pendant 'Hol haMoed Pessah daterait la fête de ses derniers
      // jours seulement.
      const blocks = blocksOf(year.entries, def, locale);
      if (!blocks.length || blocks[blocks.length - 1].last.abs() < today) continue;
      const faqEntry = festivalFaq(def, blocks, locale, s);
      if (faqEntry) return [faqEntry];
    }
    return [];
  });

  const openingSection = openingEntries.length
    ? section(
        s.calendarOpeningTitle(openingYear),
        table(s.calendarHead, openingEntries.map((e) => calendarRow(e, locale, s)).join("")),
      )
    : "";

  const festivalLinks = SEO_FESTIVALS.map(
    (def) =>
      `<li><a href="${sectionPath("calendrier", locale, def.slugs[locale])}">${s.festivalListItem(def.labels[locale])}</a></li>`,
  ).join("\n        ");

  const path = sectionPath("calendrier", locale);
  return {
    file: fileForPath(path),
    path,
    locale,
    alternates: alternatesOf("calendrier"),
    title: s.calendarTitle,
    description: s.calendarDescription(civilFrom, civilTo),
    sitemap: { priority: 0.7, changefreq: "weekly" },
    bodyHtml: `
  <main class="seo-article">
    <h1>${s.calendarH1(openingYear, nextYear, civilFrom, civilTo)}</h1>
    <p class="seo-lead">${s.calendarLead}</p>
${openingSection}
${section(
  s.calendarNextTitle(nextYear),
  table(s.calendarHead, nextEntries.map((e) => calendarRow(e, locale, s)).join("")),
)}
${section(
  s.multiYearTitle(years.length),
  `<p>${s.multiYearIntro}</p>
      ${multiYearTable(years, locale, s)}`,
)}
${section(
  s.festivalListTitle,
  `<ul>
        ${festivalLinks}
      </ul>`,
)}
${section(s.calendarShabbatTitle, s.calendarShabbatHtml(links))}

    ${faqHtml(faq, s.calendarFaqHeading)}
  </main>`,
    jsonLd: [
      breadcrumb([
        { name: s.breadcrumbHome, path: sectionPath("home", locale) },
        { name: s.calendarH1(openingYear, nextYear, civilFrom, civilTo), path },
      ]),
      faqJsonLd(faq),
    ],
  };
}

// ---- /calendrier/:fete : une page par fête -------------------------------

/**
 * Un `Event` schema.org par occurrence à venir de la fête.
 *
 * Les pages portaient déjà `BreadcrumbList` et `FAQPage` ; il leur manquait
 * ce qui dit à un moteur que la page parle d'une date. C'est l'objet même de
 * la requête à laquelle elle répond (« quand tombe Souccot »), et c'est ce
 * qui permet à un résultat de porter la date plutôt que le seul titre.
 *
 * Les dates sont celles de la fête entière, 'Hol haMoed compris, comme le
 * tableau. Le lieu est la ville dont la page donne les heures : elle ne
 * limite pas la fête, elle dit à quelles coordonnées l'entrée et la sortie
 * ont été calculées.
 */
function festivalEvents(
  def: SeoFestival,
  fullPerYear: (DaySpan | null)[],
  locale: SeoLocale,
  path: string,
): Record<string, unknown>[] {
  const cityLabel = cityName(CALENDAR_CITY[locale], locale);
  const country = CALENDAR_PLACE[locale].tzid === "Asia/Jerusalem" ? "IL" : "FR";
  const label = def.labels[locale];
  return fullPerYear.flatMap((full) => {
    if (!full) return [];
    const year = full.first.greg().getFullYear();
    return [
      {
        "@context": "https://schema.org",
        "@type": "Event",
        name: `${label} ${year}`,
        startDate: isoDay(full.first.greg()),
        endDate: isoDay(full.last.greg()),
        eventStatus: "https://schema.org/EventScheduled",
        eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
        isAccessibleForFree: true,
        description: ZMANIM_STRINGS[locale].festivalIntro[def.slugs.fr] ?? "",
        url: `${SITE_URL}${path}`,
        location: {
          "@type": "Place",
          name: cityLabel,
          address: {
            "@type": "PostalAddress",
            addressLocality: cityLabel,
            addressCountry: country,
          },
        },
      },
    ];
  });
}

/**
 * Les liens propres à la fête : ce qu'on dit et ce qu'on lit ce jour-là.
 * Vide quand le site ne porte rien de particulier pour elle.
 */
function festivalLinksHtml(def: SeoFestival, locale: SeoLocale): string {
  const items = festivalLinks(def.slugs.fr);
  if (!items.length) return "";
  const list = items
    .map(
      (link) =>
        `<li><a href="${link.path(locale)}" data-cta="${link.id}">${link.labels[locale]}</a></li>`,
    )
    .join("\n        ");
  return `<ul>
        ${list}
      </ul>`;
}

function buildFestivalPage(
  def: SeoFestival,
  years: YearEntries[],
  today: number,
  locale: SeoLocale,
): SeoPage | null {
  const s = ZMANIM_STRINGS[locale];
  const links = linksOf(locale);
  const label = def.labels[locale];
  const tz = CALENDAR_PLACE[locale].tzid;
  const refCity = cityName(CALENDAR_CITY[locale], locale);

  // Seules les occurrences à venir : une page qui s'ouvre sur « Hanouka 2025 »
  // a l'air périmée, même quand la date est juste.
  const perYear = years
    .map((year) => blocksOf(year.entries, def, locale))
    .filter((blocks) => blocks.length > 0 && blocks[blocks.length - 1].last.abs() >= today)
    .slice(0, FESTIVAL_YEARS);
  if (!perYear.length) return null;

  // Un Yom Tov a une entrée et une sortie ; un jeûne ou une fête de travail
  // permis n'en a pas, et deux colonnes vides valent moins que pas de colonne.
  const hasTimes = perYear.some((blocks) => blocks.some((block) => block.start && block.end));
  // La fête entière, jours intermédiaires compris : c'est elle que la colonne
  // des dates annonce, l'entrée et la sortie restant celles des Yom Tov.
  const fullPerYear = perYear.map((blocks) => fullSpanOf(blocks, def, locale));
  const intermediate = perYear.some((blocks, index) => hasCholHamoed(blocks, fullPerYear[index]));

  const rows = perYear
    .map((blocks, index) => {
      const span = spanOf(blocks);
      const full = fullPerYear[index];
      if (!span || !full) return "";
      const times = hasTimes
        ? `
            <td>${span.first.start ? instantCell(span.first.start, tz, locale, s) : ""}</td>
            <td>${span.last.end ? instantCell(span.last.end, tz, locale, s) : ""}</td>`
        : "";
      return `
          <tr>
            <td>${full.first.greg().getFullYear()}</td>
            <td>${entryRange(full, s)}</td>
            <td>${hebrewRange(full.first, full.last, locale, s)}</td>${times}
          </tr>`;
    })
    .join("");

  const faq = perYear.flatMap((blocks) => {
    const entry = festivalFaq(def, blocks, locale, s);
    return entry ? [entry] : [];
  });
  faq.push(s.faqFestivalWork(label, hasTimes, Boolean(def.fast)));
  faq.push(s.faqFestivalCity(label, refCity));

  const fromYear = fullPerYear[0] ? fullPerYear[0].first.greg().getFullYear() : 0;
  // Les dates de la prochaine occurrence, celles du titre : la même plage que
  // la première ligne du tableau, jours intermédiaires compris.
  const nextDates = fullPerYear[0]
    ? festivalShortDates(fullPerYear[0].first.greg(), fullPerYear[0].last.greg(), locale)
    : "";
  const head = hasTimes
    ? [...s.festivalHead, s.calendarHead[2], s.calendarHead[3]]
    : [...s.festivalHead];
  const path = sectionPath("calendrier", locale, def.slugs[locale]);

  return {
    file: fileForPath(path),
    path,
    locale,
    alternates: Object.fromEntries(
      SEO_LOCALES.map((l) => [l, sectionPath("calendrier", l, def.slugs[l])]),
    ),
    title: s.festivalTitle(label, fromYear, nextDates),
    description: s.festivalDescription(label, perYear.length, fromYear, hasTimes, nextDates),
    sitemap: { priority: 0.6, changefreq: "monthly" },
    bodyHtml: `
  <main class="seo-article">
    <h1>${s.festivalH1(label)}</h1>
    <p class="seo-lead">${s.festivalIntro[def.slugs.fr] ?? ""}</p>
${section(
  s.festivalWhenTitle(label),
  `${table(head, rows)}
      ${intermediate ? `<p>${s.festivalCholHamoedNote(label)}</p>` : ""}
      <p>${hasTimes ? s.festivalTimesNote(links, refCity) : s.festivalNoTimesNote(links)}</p>`,
)}
${section(
  s.festivalAroundTitle(label),
  `${s.festivalAroundHtml(links)}
      ${festivalLinksHtml(def, locale)}
      ${s.festivalAppHtml(APP_STORE_URL, PLAY_STORE_URL)}`,
)}

    ${faqHtml(faq, s.festivalFaqHeading(label))}
  </main>`,
    jsonLd: [
      breadcrumb([
        { name: s.breadcrumbHome, path: sectionPath("home", locale) },
        { name: s.calendarTitle.split(":")[0], path: links.calendrier },
        { name: label, path },
      ]),
      faqJsonLd(faq),
      ...festivalEvents(def, fullPerYear, locale, path),
    ],
  };
}

/** How many holidays the home page announces. */
const UPCOMING_COUNT = 4;

/**
 * The next holidays, each linked to its page, for the home page: the site's
 * most linked page passes some of its weight to the holiday pages weeks
 * before people search for them (the Hanukkah page, linked from nowhere but
 * the calendar, drew 6 visits from search in December 2026, Yom Kippur 152
 * in September). Rebuilt with the site, twice a week (refresh-seo.yml).
 */
function upcomingFestivalsHtml(years: YearEntries[], today: number, locale: SeoLocale): string {
  const s = ZMANIM_STRINGS[locale];
  const next = SEO_FESTIVALS.flatMap((def) => {
    for (const year of years) {
      const blocks = blocksOf(year.entries, def, locale);
      if (!blocks.length || blocks[blocks.length - 1].last.abs() < today) continue;
      const full = fullSpanOf(blocks, def, locale);
      return full ? [{ def, full }] : [];
    }
    return [];
  })
    .sort((a, b) => a.full.first.abs() - b.full.first.abs())
    .slice(0, UPCOMING_COUNT);
  if (!next.length) return "";
  const items = next
    .map(
      ({ def, full }) =>
        `<li><a href="${sectionPath("calendrier", locale, def.slugs[locale])}">${def.labels[locale]}</a>${locale === "fr" ? "\u00a0: " : ": "}${entryRange(full, s)}</li>`,
    )
    .join("\n        ");
  return section(
    s.upcomingTitle,
    `<ul>
        ${items}
      </ul>
      <p><a href="${sectionPath("calendrier", locale)}">${s.upcomingAllLink}</a></p>`,
  );
}

// ---- Assemblage ----------------------------------------------------------

export type ZmanimSeoBuild = {
  pages: SeoPage[];
  sitemapEntries: SitemapEntry[];
  /** The home page's « next holidays » section, per language (see prerender-seo.mjs). */
  upcomingHtml: Record<SeoLocale, string>;
};

/**
 * Toutes les pages (hub des horaires, une page par ville, calendrier, une
 * page par fête), dans les trois langues, et leurs entrées de sitemap,
 * calculées à `now` (la date du build en production, une date fixe dans les
 * tests).
 */
export function buildZmanimSeoPages(now: Date = new Date()): ZmanimSeoBuild {
  const cities = seoCities();
  const all = citiesJson as City[];

  const opening = openingHebrewYear(now);
  // Une année de plus que ce qu'on affiche : les fêtes déjà passées de
  // l'année en cours sont écartées des pages par fête, et il en faut une de
  // rab pour que le tableau garde ses six lignes.
  const yearNumbers = Array.from({ length: FESTIVAL_YEARS + 1 }, (_, i) => opening + i);
  const yearsByLocale = Object.fromEntries(
    SEO_LOCALES.map((locale) => [
      locale,
      yearNumbers.map((year) => ({
        year,
        entries: yearCalendar(CALENDAR_PLACE[locale as SeoLocale], year, locale),
      })),
    ]),
  ) as Record<SeoLocale, YearEntries[]>;

  const pages = SEO_LOCALES.flatMap((locale) => {
    const years = yearsByLocale[locale];
    // Le jour courant se lit au lieu de la langue : la date hébraïque de
    // Jérusalem a déjà tourné quand celle de Paris attend le soir.
    const today = hebrewDayOf(CALENDAR_PLACE[locale], now).abs();
    return [
      buildHorairesPage(now, locale),
      buildCalendrierPage(now, years, locale),
      ...cities.map((city) => buildCityPage(city, all, now, locale)),
      ...SEO_FESTIVALS.flatMap((def) => {
        const page = buildFestivalPage(def, years, today, locale);
        return page ? [page] : [];
      }),
    ];
  });

  const upcomingHtml = Object.fromEntries(
    SEO_LOCALES.map((locale) => [
      locale,
      upcomingFestivalsHtml(
        yearsByLocale[locale],
        hebrewDayOf(CALENDAR_PLACE[locale], now).abs(),
        locale,
      ),
    ]),
  ) as Record<SeoLocale, string>;

  return {
    pages,
    upcomingHtml,
    sitemapEntries: pages.map((page) => {
      const s = page.sitemap || { priority: 0.5, changefreq: "weekly" };
      return {
        path: page.path,
        priority: s.priority,
        changefreq: s.changefreq,
        alternates: page.alternates,
      };
    }),
  };
}
