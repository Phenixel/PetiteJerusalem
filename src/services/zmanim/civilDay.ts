/**
 * The civil day of a place, whatever the clock of the device says.
 */
import { civilDateIn, civilDateKey, civilDateTimeIn } from "../civilDate";
import { dateTimeFormat } from "../intlCache";
import type { ZmanimPlace } from "./place";

/**
 * Le jour civil du lieu, ramené dans le repère local de la machine.
 *
 * hebcal lit l'année, le mois et le jour d'une `Date` dans le fuseau du
 * navigateur. Sans cette conversion, un appareil réglé loin du lieu affiché
 * calcule le mauvais jour : à 9 h à Auckland il est encore la veille à Paris,
 * et la page servirait les horaires du lendemain. On repasse donc par la date
 * telle qu'elle est vécue **au lieu**, à midi pour ne jamais frôler un
 * changement de jour.
 */
export function dayInPlace(place: ZmanimPlace, date: Date): Date {
  const { year, month, day } = civilDateIn(place.tzid, date);
  return new Date(year, month - 1, day, 12);
}

/** L'instant de midi, au lieu, d'un jour civil du lieu (mois de 0 à 11). */
function noonInPlace(place: ZmanimPlace, year: number, month: number, day: number): Date {
  const guess = Date.UTC(year, month, day, 12);
  const there = civilDateTimeIn(place.tzid, guess);
  const seenThere = Date.UTC(there.year, there.month - 1, there.day, there.hour, there.minute);
  return new Date(guess - (seenThere - guess));
}

/**
 * Un instant du jour du LIEU qui suit (ou précède) de `offset` jours celui
 * de `from`. Le jour même, `from` lui-même : « maintenant » sert à l'horaire
 * qui vient. Les autres jours, midi au lieu.
 *
 * Avancer « d'un jour » à l'horloge de l'appareil gardait son heure murale :
 * quand l'écart entre son fuseau et celui du lieu change (une semaine de
 * changement d'heure où les deux pays ne basculent pas ensemble), un jour du
 * lieu sautait ou revenait deux fois. Appareil à Paris, lieu New York, le
 * samedi 24 octobre 2026 à 05:30 : vendredi, dimanche, lundi ; le samedi
 * manquait aux flèches, au widget et aux rappels.
 */
export function placeDayAfter(place: ZmanimPlace, from: Date, offset: number): Date {
  if (offset === 0) return from;
  const day = dayInPlace(place, from);
  day.setDate(day.getDate() + offset);
  return noonInPlace(place, day.getFullYear(), day.getMonth(), day.getDate());
}

/** Le jour du lieu d'un instant, en clé de champ `date` (YYYY-MM-DD). */
export function placeDayKey(place: ZmanimPlace, instant: Date): string {
  return civilDateKey(civilDateIn(place.tzid, instant));
}

/**
 * Combien de jours du lieu séparent le jour de `from` de celui que nomme
 * `key` (YYYY-MM-DD), ou null si la clé n'est pas une date. Le calendrier de
 * la page des horaires s'ouvre et se lit dans le jour du lieu, celui de
 * l'en-tête, et non dans celui de l'appareil.
 */
export function placeDayOffset(place: ZmanimPlace, from: Date, key: string): number | null {
  const [year, month, day] = key.split("-").map(Number);
  if (!year || !month || !day) return null;
  const today = dayInPlace(place, from);
  const picked = new Date(year, month - 1, day, 12);
  // Arrondi : une journée de l'appareil peut compter 23 ou 25 heures.
  return Math.round((picked.getTime() - today.getTime()) / 86_400_000);
}

/** Une date renvoyée par hebcal peut être invalide aux latitudes extrêmes. */
export function isUsable(date: Date | null): date is Date {
  return date instanceof Date && !Number.isNaN(date.getTime());
}

/**
 * Jour de la semaine au lieu affiché (0 = dimanche … 6 = samedi).
 *
 * Le fuseau de la machine ne fait pas foi : à 23 h à Paris, un appareil réglé
 * sur New York est encore la veille, et le vendredi, celui qui décide d'
 * afficher le Chabbat, se déclencherait au mauvais moment.
 */
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function weekdayIn(place: ZmanimPlace, date: Date): number {
  const short = dateTimeFormat("en-US", { timeZone: place.tzid, weekday: "short" }).format(date);
  return WEEKDAYS.indexOf(short);
}

/** Deux instants tombent-ils le même jour civil, au lieu affiché ? */
export function sameCivilDay(place: ZmanimPlace, a: Date, b: Date): boolean {
  return dayInPlace(place, a).getTime() === dayInPlace(place, b).getTime();
}
