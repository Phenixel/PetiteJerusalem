/**
 * What is said today, in a text whose passages depend on the calendar.
 */
import type { TextDay } from "./model";

/**
 * Une condition tient-elle parmi les occasions du jour ?
 *
 * `when` est une clé d'occasion (voir dailyCycles.activeOccasions) ; `unless`
 * est l'occasion qui retire le passage, et l'emporte sur `when`. Chacune
 * accepte plusieurs clés séparées par `|`, dont une seule suffit, et la
 * négation `!`. Sans condition, le passage se dit toujours.
 *
 * C'est la seule règle qui décide de ce qui se lit un jour donné : les blocs,
 * les paragraphes, les fragments et les halakhot la suivent tous.
 *
 * Les deux champs ne sont pas interchangeables : les fichiers servis par le
 * site sont lus par des versions plus anciennes de l'application, qui ne
 * savent d'une condition que ce que leur code sait déjà (voir
 * docs/compatibilite-textes.md). Ce qu'elles ne comprennent pas d'un `when`,
 * elles le masquent : c'est un passage qui manque au milieu d'une prière.
 * Un champ qu'elles ignorent, elles l'affichent. `when` ne porte donc qu'une
 * clé simple, que les versions publiées connaissent déjà ; ce qui affine un
 * passage qui existait, l'exception comme la négation, passe par `unless`.
 */
export function saidOn(when: string | undefined, occasions: Set<string>, unless?: string): boolean {
  const holds = (condition: string): boolean =>
    condition.split("|").some((alternative) => {
      const key = alternative.trim();
      return key.startsWith("!") ? !occasions.has(key.slice(1)) : occasions.has(key);
    });
  if (unless && holds(unless)) return false;
  return !when || holds(when);
}

/**
 * Le jour que le calendrier fait lire dans un texte à jours (voir TextDay) :
 * le premier qui tient parmi les occasions, à défaut aucun (hors de la fête).
 */
export function calendarDay(days: TextDay[], occasions: Set<string>): TextDay | null {
  return days.find((day) => saidOn(day.when, occasions, day.unless)) ?? null;
}

/**
 * Les occasions sous lesquelles se lit un jour donné d'un texte à jours : les
 * clés de tous ses jours retirées, la sienne posée. Le reste du calendrier ne
 * bouge pas (le renvoi vers Cha'harit suit toujours le jour réel).
 */
export function occasionsForDay(
  occasions: Set<string>,
  days: TextDay[],
  day: TextDay,
): Set<string> {
  const keys = new Set(days.map((d) => d.when));
  const out = new Set([...occasions].filter((key) => !keys.has(key)));
  out.add(day.when);
  return out;
}
