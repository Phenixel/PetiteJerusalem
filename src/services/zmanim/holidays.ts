/**
 * What the calendar says of a day: feasts, Rosh Hodesh, tachanun.
 */
import { flags, getHolidaysOnDate, HDate, Locale } from "@hebcal/core";
import { saidTachanun } from "../tachanun";
import { hebcalLocale, hebrewMonthName } from "./hebrewDay";
import { isIsraelPlace, type ZmanimPlace } from "./place";

/**
 * Ce que hebcal range parmi les jeûnes sans que le calendrier de
 * l'application le suive :
 *
 *  - le **Yom Kippour Katan**, jeûne facultatif de la veille de chaque Roch
 *    Hodech, tenu par des particuliers et non par la communauté ;
 *  - le **Ta'anit BeHaB**, usage achkénaze des lundi, jeudi et lundi qui
 *    suivent Pessah et Soukkot.
 *
 * `HebrewCalendar.calendar`, dont vit la page du calendrier, les écarte de
 * lui-même : il faut les demander par ses options `yomKippurKatan` et
 * `behab`. `getHolidaysOnDate`, lui, rend la liste brute, et la page des
 * horaires annonçait donc une quinzaine de faux jeûnes par an, avec leur
 * heure de début et de fin, à côté des six vrais. Les deux pages lisent
 * maintenant le même calendrier.
 */
const NOT_OBSERVED_FLAGS = flags.YOM_KIPPUR_KATAN | flags.BEHAB;

/** Les fêtes et jeûnes d'un jour, tels que l'application les suit. */
export function holidaysOn(hd: HDate, il: boolean) {
  return (getHolidaysOnDate(hd, il) ?? []).filter(
    (ev) => (ev.getFlags() & NOT_OBSERVED_FLAGS) === 0,
  );
}

/** Jour où le travail est interdit : Chabbat ou Yom Tov, pas 'Hol haMoed. */
export function isRestDay(hd: HDate, il: boolean): boolean {
  if (hd.getDay() === 6) return true;
  return holidaysOn(hd, il).some((ev) => (ev.getFlags() & flags.CHAG) !== 0);
}

/**
 * Le nom d'une fête, sans son numéro de jour ni son millésime : « Pessah II »
 * et « Roch Hachanah 5787 » se ramènent à la fête elle-même, qu'on ne nomme
 * qu'une fois pour un bloc de deux jours.
 */
export const festivalName = (ev: { basename(): string }, lg: string): string =>
  Locale.gettext(ev.basename(), lg);

/**
 * Ce que le jour a de particulier hors temps de repos : Roch Hodech, 'Hanouka,
 * un jeûne, 'Hol haMoed, un Chabbat spécial… nommés dans la langue de
 * l'interface (hebcal porte les catalogues en, he et fr, voir l'import de
 * @hebcal/locales/fr en tête de fichier).
 *
 * Les Yom Tov en sont exclus : ils ont leur propre cadre, avec leurs heures
 * d'entrée et de sortie (voir RestPeriod).
 */
export function dayHighlights(place: ZmanimPlace, hd: HDate, locale: string): string[] {
  return holidaysOn(hd, isIsraelPlace(place))
    .filter((ev) => (ev.getFlags() & flags.CHAG) === 0)
    .map((ev) => ev.render(hebcalLocale(locale)));
}

/**
 * The Roch Hodech of a Hebrew day, by its name (« Roch 'Hodech Tévet »), or
 * null. The home page adds it to the Hebrew date of the times card, as the
 * zmanim page names it under its date (owner's request, December 10, 2026).
 */
export function rochHodechOn(place: ZmanimPlace, hd: HDate, locale: string): string | null {
  const ev = holidaysOn(hd, isIsraelPlace(place)).find(
    (event) => (event.getFlags() & flags.ROSH_CHODESH) !== 0,
  );
  if (!ev) return null;
  if (locale !== "fr") return ev.render(hebcalLocale(locale));
  // French through the month table, as the dates: hebcal writes « Roch
  // H̲odech » with a diacritic the rest of the site does not use. The 30th
  // opens the next month.
  const month = hd.getDate() === 30 ? hd.next() : hd;
  return `Roch 'Hodech ${hebrewMonthName(month.getMonth(), month.getFullYear(), "fr")}`;
}

/**
 * Les Yom Tov d'un jour hébraïque, sans leur numéro de jour : « Pessah », pas
 * « Pessah II ».
 *
 * Le cadre du repos les porte d'ordinaire (voir RestPeriod), et c'est pour
 * cela que `dayHighlights` les écarte. Mais ce cadre n'est pas toujours là :
 * un jour parcouru avec les flèches dont le bloc est déjà sorti à l'heure
 * qu'il est, ou un lieu où l'entrée et la sortie ne se calculent pas. Le jour
 * ne doit pas rester anonyme pour autant : la page redemande alors les noms
 * ici.
 */
export function festivalsOn(place: ZmanimPlace, hd: HDate, locale: string): string[] {
  const lg = hebcalLocale(locale);
  const names: string[] = [];
  for (const ev of holidaysOn(hd, isIsraelPlace(place))) {
    if ((ev.getFlags() & flags.CHAG) === 0) continue;
    const name = festivalName(ev, lg);
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/**
 * Les fêtes dont ce jour hébraïque est un jour de 'Hol haMoed, sans numéro de
 * jour : « Souccot », pas « Souccot III ». Pendant de `festivalsOn` pour les
 * demi-fêtes, où l'on travaille, que le widget des horaires nomme aussi.
 */
export function cholHamoedOn(place: ZmanimPlace, hd: HDate, locale: string): string[] {
  return namesOn(place, hd, locale, (f) => (f & flags.CHOL_HAMOED) !== 0);
}

/**
 * Toutes les fêtes d'un jour, 'Hol haMoed compris, sous le nom de la fête
 * entière : le 18 Tichri rend « Soukkot », comme le 15.
 *
 * `festivalsOn` ne rend que les Yom Tov, `cholHamoedOn` que les demi-fêtes ;
 * le calendrier de l'année écarte de même les jours intermédiaires, et c'est
 * la bonne règle pour lui : ce sont des jours ouvrables, ils n'ont ni entrée
 * ni sortie, et une ligne par jour noierait les fêtes. Mais la question
 * « quand tombe Souccot ? » porte sur la fête entière, sept jours, pas sur
 * ses deux premiers : c'est cette durée-là que ceci sert à mesurer (voir les
 * pages de fête, zmanimSeoPages.ts). Les deux familles de jours y passent
 * donc ensemble, et 'Hanouka, Pourim et les jeûnes avec elles.
 *
 * La veille est exclue comme partout ailleurs : le 14 Tichri est Érev
 * Soukkot, pas Soukkot.
 */
export function holidayNamesOn(place: ZmanimPlace, hd: HDate, locale: string): string[] {
  return namesOn(place, hd, locale, (f) => (f & flags.EREV) === 0);
}

/** Les noms des fêtes du jour que `keep` retient, chacun une fois. */
function namesOn(
  place: ZmanimPlace,
  hd: HDate,
  locale: string,
  keep: (eventFlags: number) => boolean,
): string[] {
  const lg = hebcalLocale(locale);
  const names: string[] = [];
  for (const ev of holidaysOn(hd, isIsraelPlace(place))) {
    if (!keep(ev.getFlags())) continue;
    const name = festivalName(ev, lg);
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/** Le jour civil d'une date hébraïque, à midi, comme le veut `dayInPlace`. */
export function civilNoon(hd: HDate): Date {
  const greg = hd.greg();
  return new Date(greg.getFullYear(), greg.getMonth(), greg.getDate(), 12);
}

/** Un Yom Tov, par opposition à un Chabbat ordinaire. */
export function isYomTov(hd: HDate, il: boolean): boolean {
  return holidaysOn(hd, il).some((ev) => (ev.getFlags() & flags.CHAG) !== 0);
}

/**
 * Dit-on le tahanoun ce jour hébraïque-là ?
 *
 * - "full" : à Cha'harit et à Min'ha (jour ordinaire) ;
 * - "shacharitOnly" : le matin seulement, veille d'un jour sans tahanoun
 *   (dont chaque vendredi, veille de Chabbat), sauf les trois lendemains qui
 *   le laissent à Min'ha (voir saidTachanun) ;
 * - "none" : pas du tout (Roch Hodech, fêtes, tout Nissan…).
 *
 * Le Chabbat renvoie null : le tahanoun n'y existe pas, la question ne se
 * pose pas (le champ mincha de hebcal y décrit le Tsidkatekha, pas un
 * tahanoun, l'afficher sèmerait la confusion).
 */
export type TachanunStatus = "full" | "shacharitOnly" | "none";

export function tachanunStatus(place: ZmanimPlace, hd: HDate): TachanunStatus | null {
  if (hd.getDay() === 6) return null;
  const said = saidTachanun(hd, isIsraelPlace(place));
  if (!said.shacharit) return "none";
  return said.mincha ? "full" : "shacharitOnly";
}
