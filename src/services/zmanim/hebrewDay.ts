/**
 * The Hebrew day of an instant, and its date in words.
 */
import { HDate, Locale, Zmanim } from "@hebcal/core";
import { dayInPlace, isUsable } from "./civilDay";
import { geoLocationOf, type ZmanimPlace } from "./place";
// Noms des fêtes en français : hebcal ne les rend qu'en anglais ou en hébreu
// sans ce catalogue (4 Ko), qui s'enregistre auprès de hebcal à l'import.
import "@hebcal/locales/fr";

/**
 * Le jour hébraïque d'un jour civil au lieu, sans bascule à la chkia : celui
 * qui court de la chkia de la veille à la sienne.
 */
export function hebrewDayOf(place: ZmanimPlace, day: Date): HDate {
  return new HDate(dayInPlace(place, day));
}

/**
 * La date hébraïque du jour affiché.
 *
 * Le jour hébraïque commence au coucher du soleil : pour aujourd'hui, on tient
 * compte de l'heure qu'il est (après la chkia, on est déjà demain). Pour un
 * autre jour, seule la date civile compte.
 */
export function hebrewDateFor(place: ZmanimPlace, day: Date, now: Date = new Date()): HDate {
  const localDay = dayInPlace(place, day);
  const hd = hebrewDayOf(place, day);
  if (localDay.getTime() !== dayInPlace(place, now).getTime()) return hd;

  // Aujourd'hui : après la chkia, le jour hébraïque a déjà changé. Le calcul
  // est fait ici plutôt qu'avec `Zmanim.makeSunsetAwareHDate`, qui déduit le
  // jour de base du fuseau du navigateur et se trompe d'un jour dès que
  // l'appareil est réglé loin du lieu affiché.
  const sunset = new Zmanim(geoLocationOf(place), localDay, false).sunset();
  return isUsable(sunset) && now.getTime() >= sunset.getTime() ? hd.next() : hd;
}

/** hebcal ne porte que trois catalogues : en, he et fr (voir l'import en tête). */
export const hebcalLocale = (locale: string): string =>
  locale === "he" || locale === "fr" ? locale : "en";

/**
 * Noms des mois hébraïques en français : hebcal ne les rend qu'en anglais ou
 * en hébreu, et les graphies anglaises ("Cheshvan", "Sh'vat") ne sont pas
 * celles que lit le public francophone de l'application.
 */
const FRENCH_MONTHS: Record<string, string> = {
  Nisan: "Nissan",
  Iyyar: "Iyar",
  Sivan: "Sivan",
  Tamuz: "Tamouz",
  Av: "Av",
  Elul: "Eloul",
  Tishrei: "Tichri",
  Cheshvan: "'Hechvan",
  Kislev: "Kislev",
  Tevet: "Tévet",
  "Sh'vat": "Chevat",
  Adar: "Adar",
  "Adar I": "Adar I",
  "Adar II": "Adar II",
};

/**
 * Le nom d'un mois hébraïque, dans la langue de l'interface.
 *
 * L'année compte : le douzième mois s'appelle « Adar » dans une année
 * ordinaire et « Adar I » dans une année à treize mois. Le français passe par
 * la table ci-dessus plutôt que par hebcal, qui écrit « H̲echvan » avec une
 * marque diacritique que le reste du site n'emploie pas.
 */
export function hebrewMonthName(month: number, year: number, locale: string): string {
  const name = HDate.getMonthName(month, year);
  if (locale === "he") return Locale.gettext(name, "he");
  if (locale === "fr") return FRENCH_MONTHS[name] ?? name;
  return name;
}

/** "21 Av 5786", en hébreu pointé pour la locale he, translittéré sinon. */
export function formatHebrewDate(hd: HDate, locale: string): string {
  if (locale === "he") return hd.renderGematriya();
  if (locale === "fr") {
    const month = hd.getMonthName();
    return `${hd.getDate()} ${FRENCH_MONTHS[month] ?? month} ${hd.getFullYear()}`;
  }
  return hd.render("en");
}

/**
 * Le début d'une plage de dates hébraïques, allégé de ce que la fin répète.
 *
 * « du 1 Tichri 5787 au 2 Tichri 5787 » écrit le mois et l'année deux fois
 * pour ne rien apprendre, et fait trois lignes sur un téléphone là où « du 1
 * au 2 Tichri 5787 » en fait une. On retire donc du premier les mots que le
 * second redit, en partant de la fin.
 *
 * La comparaison se fait mot à mot, jamais caractère par caractère : « 12
 * Adar » et « 2 Adar » finissent pareil sans commencer pareil. Et il reste
 * toujours au moins un mot, le jour, qui est ce que la plage vient dire. Rien
 * n'est traduit ici : on ne fait que couper ce que `formatHebrewDate` a écrit
 * dans la langue de l'interface, ce qui vaut aussi pour l'hébreu.
 */
export function formatHebrewRangeStart(first: HDate, last: HDate, locale: string): string {
  const from = formatHebrewDate(first, locale).split(" ");
  const to = formatHebrewDate(last, locale).split(" ");
  let kept = from.length;
  let mirror = to.length;
  while (kept > 1 && mirror > 0 && from[kept - 1] === to[mirror - 1]) {
    kept--;
    mirror--;
  }
  return from.slice(0, kept).join(" ");
}
