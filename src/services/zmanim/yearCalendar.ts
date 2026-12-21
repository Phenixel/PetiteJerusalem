/**
 * The feasts and the fasts of a Hebrew year.
 */
import { flags, HDate, HebrewCalendar, holidayDesc } from "@hebcal/core";
import { hebcalLocale } from "./hebrewDay";
import { festivalName } from "./holidays";
import { isIsraelPlace, type ZmanimPlace } from "./place";
import { type RestPeriod, restPeriodAt } from "./rest";

/**
 * Une entrée du calendrier des fêtes : une fête (ou un bloc de fêtes qui se
 * suivent), avec ses dates et, quand le travail y est interdit, ses heures.
 */
export interface CalendarEntry {
  /** Clé stable d'affichage. */
  key: string;
  /** Nom localisé, pour les fêtes sans horaires ('Hanouka, Pourim, jeûnes). */
  name: string;
  first: HDate;
  last: HDate;
  /** Le temps de repos, quand c'en est un : ses heures et les fêtes couvertes. */
  period: RestPeriod | null;
}

/**
 * Ce que porte le calendrier : les fêtes et les jeûnes. Les Roch Hodech en
 * sont exclus (douze par an, ils noieraient le reste), les commémorations
 * civiles israéliennes aussi, la page sert à savoir quand commence et
 * quand finit une fête.
 */
const CALENDAR_FLAGS = flags.CHAG | flags.MAJOR_FAST | flags.MINOR_FAST | flags.MINOR_HOLIDAY;

/**
 * Ce que `MINOR_HOLIDAY` ramène et qui n'a rien à faire dans un calendrier
 * séfarade.
 *
 *  - **Lel Selihot** (23 Eloul) est un usage ACHKÉNAZE : les Séfarades disent
 *    les Sli'hot depuis Roch Hodech Eloul, et c'est ainsi que l'application
 *    les propose. L'annoncer le 23 contredirait sa propre page ;
 *  - **Roch Hachanah LaBehemot** (1er Eloul), le nouvel an du bétail, et
 *    **'Hag haBanot** (30 Kislev) ne sont pas des jours que le calendrier a à
 *    tenir : ils n'ont ni heures, ni office, ni interdit.
 *
 * Les noms viennent de `holidayDesc`, que hebcal exporte : une chaîne
 * recopiée à la main vieillirait sans bruit le jour où il la renommerait.
 */
const CALENDAR_EXCLUDED = new Set<string>([
  holidayDesc.LEIL_SELICHOT,
  holidayDesc.ROSH_HASHANA_LABEHEMOT,
  holidayDesc.CHAG_HABANOT,
]);

/**
 * Les fêtes d'une année hébraïque, dans l'ordre.
 *
 * Les jours de Yom Tov qui se suivent, et le Chabbat qui les prolonge, sont
 * réunis en un seul bloc, avec une entrée et une sortie : c'est ainsi qu'on
 * les vit, et Pessah y compte bien deux blocs séparés par le 'Hol haMoed. Les
 * fêtes sans interdit de travail ('Hanouka, Pourim, les jeûnes) donnent une
 * entrée par fête, 'Hanouka couvrant ses huit jours d'un trait.
 */
export function yearCalendar(
  place: ZmanimPlace,
  hebrewYear: number,
  locale: string,
): CalendarEntry[] {
  const il = isIsraelPlace(place);
  const lg = hebcalLocale(locale);
  const events = HebrewCalendar.calendar({
    year: hebrewYear,
    isHebrewYear: true,
    il,
    noRoshChodesh: true,
    noSpecialShabbat: true,
    noModern: true,
    sedrot: false,
    omer: false,
  });

  const entries: CalendarEntry[] = [];
  // Un bloc de repos est atteint par chacun de ses jours : on ne le garde
  // qu'une fois, reconnu à son premier jour.
  const seenPeriods = new Set<number>();
  // Dernière entrée ouverte par fête, pour recoller les jours qui se suivent.
  const running = new Map<string, CalendarEntry>();

  for (const ev of events) {
    const eventFlags = ev.getFlags();
    if ((eventFlags & CALENDAR_FLAGS) === 0 || (eventFlags & flags.EREV) !== 0) continue;
    if (CALENDAR_EXCLUDED.has(ev.basename())) continue;
    const hd = ev.getDate();

    // Une fête dont le bloc de repos n'a pas d'heures (pas de chkia ni de
    // sortie des étoiles, aux latitudes extrêmes) reste une fête : elle rejoint
    // alors les entrées sans horaires plus bas, plutôt que de disparaître du
    // calendrier de qui vit à Tromsø.
    const period = (eventFlags & flags.CHAG) !== 0 ? restPeriodAt(place, hd, locale) : null;
    if (period) {
      if (seenPeriods.has(period.first.abs())) continue;
      seenPeriods.add(period.first.abs());
      entries.push({
        key: `rest-${period.first.abs()}`,
        name: period.festivals.join(" · "),
        first: period.first,
        last: period.last,
        period,
      });
      continue;
    }

    const family = ev.basename();
    const open = running.get(family);
    if (open && hd.abs() === open.last.abs() + 1) {
      open.last = hd;
      continue;
    }
    const entry: CalendarEntry = {
      key: `${family}-${hd.abs()}`,
      name: festivalName(ev, lg),
      first: hd,
      last: hd,
      period: null,
    };
    running.set(family, entry);
    entries.push(entry);
  }

  return entries.sort((a, b) => a.first.abs() - b.first.abs());
}
