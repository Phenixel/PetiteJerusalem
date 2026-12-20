import type { SeoLocale } from "./seoLocales";
import { dateTimeFormat } from "../services/intlCache";

/**
 * Les dates courtes d'une fête, pour son titre de page : « 10-11 octobre »,
 * « 31 mars - 7 avril », ou « 22 juillet » pour un seul jour.
 *
 * Sur « kippour 2027 » ou « hanouka 2026 », la page sortait en 7e ou 8e
 * position avec presque aucun clic : le titre promettait « dates, heure
 * d'entrée et de sortie » sans en donner aucune. La date dans le titre répond
 * à la question depuis la page de résultats, et c'est elle qu'on clique.
 *
 * Le prérendu et l'application posent ce même titre : la langue d'Intl est
 * donc fixée ici, une fois, et non prise de l'interface (« en » et « en-GB »
 * n'ordonnent pas le jour et le mois de la même façon). La plage s'écrit à la
 * main, avec un trait d'union : formatRange y mettrait un demi-cadratin, et
 * l'année quand la fête passe le Nouvel An, alors que le titre a déjà la sienne.
 */
const INTL: Record<SeoLocale, string> = { fr: "fr-FR", en: "en-GB", he: "he-IL" };

export function festivalShortDates(from: Date, to: Date, locale: SeoLocale): string {
  const format = dateTimeFormat(INTL[locale], { day: "numeric", month: "long" });
  const sameMonth = from.getFullYear() === to.getFullYear() && from.getMonth() === to.getMonth();
  if (sameMonth && from.getDate() === to.getDate()) return format.format(from);
  // Dans les trois langues le jour vient en tête (« 11 octobre », « 11 October »,
  // « 11 באוקטובר ») : le premier jour se pose donc devant, le mois une fois.
  if (sameMonth) return `${from.getDate()}-${format.format(to)}`;
  return `${format.format(from)} - ${format.format(to)}`;
}
