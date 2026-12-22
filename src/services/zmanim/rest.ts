/**
 * Shabbat and Yom Tov: when they come in, when they go out.
 */
import { flags, HDate, Zmanim } from "@hebcal/core";
import {
  type EndRule,
  opinionZmanim,
  type OpinionZmanim,
  type RabbenouTamRule,
} from "../zmanimOpinions";
import { candleLightingMinutes } from "./candles";
import { dayInPlace, isUsable } from "./civilDay";
import { civilNoon, festivalsOn, holidaysOn, isRestDay, isYomTov } from "./holidays";
import { currentOpinion, opinionContext } from "./opinion";
import { geoLocationOf, isIsraelPlace, type ZmanimPlace } from "./place";
import { roundUsable } from "./times";

/**
 * Un temps de repos : le Chabbat, un Yom Tov, ou la suite des deux quand ils
 * se touchent, Roch Hachana un dimanche prolonge le Chabbat de la veille, et
 * l'ensemble n'a qu'une entrée et qu'une sortie. C'est ce bloc-là qu'on
 * affiche, pas un cadre par jour.
 */
export interface RestPeriod {
  /** Allumage des bougies : 18 minutes avant la chkia de la veille (40 à Jérusalem). */
  start: Date;
  /**
   * Sortie du dernier jour, telle que l'opinion suivie la donne : la sortie
   * des étoiles pour le Rav Posen, 40 minutes après la chkia pour le luah
   * Or Ha'Haïm (voir zmanimOpinions).
   *
   * Null quand l'avis suivi ne sait pas la donner ici ce jour-là : à partir
   * de Stockholm, le soleil ne descend pas à 8,5° au cœur de l'été, et six à
   * huit Chabbats par an n'avaient alors ni entrée ni sortie, faute de quoi
   * le bloc disparaissait tout entier de la page. L'allumage, lui, se lit sur
   * la chkia et existe toujours : on annonce donc le Chabbat avec son entrée,
   * et la note dit pourquoi sa sortie n'a pas d'heure (voir ZmanimGap).
   */
  end: Date | null;
  /**
   * Sortie selon Rabbénou Tam, 72 minutes après la chkia du dernier jour
   * (fixes ou zmaniyot selon l'opinion), pour qui suit cet avis. Null quand
   * la chkia ne se calcule pas.
   */
  endRabbenouTam: Date | null;
  /**
   * Comment la sortie se compte, pour la note sous le cadre : sans elle, la
   * note annoncerait « à la sortie des étoiles » là où le cadre affiche trente
   * minutes après la chkia (voir zmanimOpinions, EndRule).
   */
  endRule: EndRule;
  /** Comment Rabbénou Tam se compte, même raison. */
  rabbenouTamRule: RabbenouTamRule;
  /**
   * Les allumages À L'INTÉRIEUR du bloc : un par soir, sauf le premier, qui
   * est déjà `start`.
   *
   * Un bloc de plusieurs jours n'a qu'une entrée et qu'une sortie, mais il a
   * plusieurs soirs, et chacun demande une heure que l'on cherchait en vain :
   * le deuxième soir d'un Yom Tov, le vendredi pris dans une fête, le Yom Tov
   * qui commence à la sortie du Chabbat. La note disait « on allume après la
   * sortie, à partir d'une flamme déjà allumée », sans jamais donner l'heure.
   */
  lightings: RestLighting[];
  /**
   * Le jour civil où faire l'érouv tavchilin, ou null.
   *
   * Quand un Yom Tov tombe le vendredi et que le Chabbat suit, on ne peut
   * cuisiner le vendredi pour le samedi qu'en ayant posé l'érouv la veille de
   * la fête. Ni la page ni le calendrier ne le disaient.
   */
  eruvTavshilin: Date | null;
  first: HDate;
  last: HDate;
  /** Le bloc couvre un Chabbat, son jour civil, pour retrouver la paracha. */
  shabbat: Date | null;
  /** Fêtes couvertes, nommées dans la langue demandée, sans numéro de jour. */
  festivals: string[];
  /**
   * Le bloc porte Kippour : son entrée est aussi le début du jeûne.
   *
   * Kippour n'a pas de cadre de jeûne, il a un cadre de repos, dont l'entrée
   * s'appelait « Allumage des bougies ». Qui cherchait « à quelle heure
   * commence le jeûne » ne trouvait pas le mot.
   */
  fastStarts: boolean;
}

/**
 * Un allumage à l'intérieur d'un bloc de repos, et la règle qui le place.
 *
 *  - `beforeSunset` : le soir qui ouvre un Chabbat, avant la chkia, comme
 *    l'entrée du bloc. Depuis une flamme déjà allumée si le jour qui s'achève
 *    est lui-même un Yom Tov ;
 *  - `afterShabbat` : un Yom Tov qui commence à la sortie du Chabbat ;
 *  - `afterNightfall` : le deuxième soir d'un Yom Tov de deux jours, à la
 *    nuit. C'est la fin de jeûne (tsét le'houmra) que le calendrier source
 *    retient là, et non la sortie des étoiles ordinaire.
 */
export interface RestLighting {
  /** Le jour hébraïque qui COMMENCE à cet allumage. */
  day: HDate;
  at: Date;
  rule: "beforeSunset" | "afterShabbat" | "afterNightfall";
}

/** Trois jours de repos d'affilée au maximum (Yom Tov de deux jours + Chabbat). */
const MAX_REST_DAYS = 3;

/**
 * Le temps de repos auquel appartient ce jour hébraïque, ou null si c'en est
 * un ordinaire. Le bloc s'étend de part et d'autre tant que les jours se
 * suivent : c'est ce qui réunit « Chabbat » et « Roch Hachana » sous un seul
 * cadre au lieu de deux.
 */
export function restPeriodAt(place: ZmanimPlace, hd: HDate, locale: string): RestPeriod | null {
  const il = isIsraelPlace(place);
  if (!isRestDay(hd, il)) return null;

  let first = hd;
  for (let i = 0; i < MAX_REST_DAYS && isRestDay(first.prev(), il); i++) first = first.prev();
  let last = hd;
  for (let i = 0; i < MAX_REST_DAYS && isRestDay(last.next(), il); i++) last = last.next();

  const gloc = geoLocationOf(place);
  const eve = civilNoon(first);
  eve.setDate(eve.getDate() - 1);
  const start = new Zmanim(gloc, eve, false).sunsetOffset(-candleLightingMinutes(place), true);
  const lastCivil = civilNoon(last);
  const lastDay = new Zmanim(gloc, lastCivil, false);
  const opinion = opinionZmanim(currentOpinion);
  // Le contexte se pose sur le DERNIER jour du bloc : c'est son soir qui donne
  // la sortie, et c'est sa nuit que l'Amudei Horaah ne dépasse pas.
  const ctx = opinionContext(place, lastCivil);
  const end = opinion.restEnd(lastDay, ctx);
  // L'allumage, lui, est indispensable : sans lui il n'y a rien à annoncer.
  if (!isUsable(start)) return null;
  // La sortie est une FIN : elle monte à la minute supérieure, sans quoi le
  // Chabbat se relâcherait jusqu'à cinquante-neuf secondes trop tôt (voir
  // ZmanRounding). L'allumage, une limite, est déjà coupé vers le bas par
  // hebcal.
  const restEnd = roundUsable(end, "up");
  // Aux hautes latitudes en été, la sortie des étoiles peut dépasser les
  // 72 minutes : une sortie Rabbénou Tam plus tôt que la sortie ordinaire
  // n'apprend rien, on ne la donne pas. Sans sortie du tout, elle n'apprend
  // rien non plus : ce serait la seule heure du cadre, sous un nom que peu
  // suivent.
  const rabbenouTam = roundUsable(opinion.rabbenouTam(lastDay, ctx), "up");
  const endRabbenouTam =
    restEnd && rabbenouTam && rabbenouTam.getTime() > restEnd.getTime() ? rabbenouTam : null;

  const lightings = restLightings(place, first, last, opinion);
  const eruvTavshilin = eruvTavshilinDay(first, last, il);

  const festivals: string[] = [];
  let shabbat: Date | null = null;
  let fastStarts = false;
  for (let day = first; day.abs() <= last.abs(); day = day.next()) {
    if (day.getDay() === 6) shabbat = civilNoon(day);
    // Kippour est à la fois un grand jeûne et un jour de repos : c'est cette
    // réunion des deux drapeaux qui le distingue des autres Yom Tov.
    if (
      holidaysOn(day, il).some(
        (ev) => (ev.getFlags() & flags.MAJOR_FAST) !== 0 && (ev.getFlags() & flags.CHAG) !== 0,
      )
    ) {
      fastStarts = true;
    }
    for (const name of festivalsOn(place, day, locale)) {
      if (!festivals.includes(name)) festivals.push(name);
    }
  }
  return {
    start,
    end: restEnd,
    endRabbenouTam,
    endRule: opinion.restEndRule(ctx),
    rabbenouTamRule: opinion.rabbenouTamRule(ctx),
    lightings,
    eruvTavshilin,
    first,
    last,
    shabbat,
    festivals,
    fastStarts,
  };
}

/**
 * Les allumages des soirs qui suivent l'entrée du bloc.
 *
 * On parcourt les jours de `first` à l'avant-dernier : le soir de chaque jour
 * `d` ouvre `d.next()`, et c'est donc un allumage, sauf pour le premier soir,
 * qui est l'entrée du bloc. Trois règles, selon ce qui s'achève et ce qui
 * commence (voir RestLighting).
 */
function restLightings(
  place: ZmanimPlace,
  first: HDate,
  last: HDate,
  opinion: OpinionZmanim,
): RestLighting[] {
  const gloc = geoLocationOf(place);
  const lightings: RestLighting[] = [];
  for (let day = first; day.abs() < last.abs(); day = day.next()) {
    const next = day.next();
    const civil = civilNoon(day);
    const zmanim = new Zmanim(gloc, civil, false);
    const ctx = opinionContext(place, civil);
    let at: Date;
    let rule: RestLighting["rule"];
    if (next.getDay() === 6) {
      // Le Chabbat entre avant la chkia, même pris dans une fête : on allume
      // à la même avance que l'entrée du bloc.
      at = zmanim.sunsetOffset(-candleLightingMinutes(place), true);
      rule = "beforeSunset";
    } else if (day.getDay() === 6) {
      // Le Chabbat s'achève, un Yom Tov commence : on allume à sa sortie.
      at = opinion.restEnd(zmanim, ctx);
      rule = "afterShabbat";
    } else {
      // Deux Yom Tov qui se suivent : à la nuit, depuis une flamme existante.
      at = opinion.yomTovLighting(zmanim, ctx);
      rule = "afterNightfall";
    }
    // L'allumage ouvre le jour suivant : c'est un DÉBUT, il monte à la minute
    // supérieure, sauf celui d'avant la chkia, qui est une limite.
    const rounded = roundUsable(at, rule === "beforeSunset" ? "down" : "up");
    if (rounded) lightings.push({ day: next, at: rounded, rule });
  }
  return lightings;
}

/**
 * Le jour civil où poser l'érouv tavchilin, ou null.
 *
 * Il le faut dès qu'un Yom Tov tombe le vendredi et que le Chabbat le suit :
 * sans l'érouv, on ne peut pas cuisiner le vendredi pour le samedi. On le pose
 * la veille du PREMIER jour du bloc, donc le mercredi pour un Yom Tov de
 * jeudi et vendredi, le jeudi pour un vendredi seul.
 *
 * Kippour ne tombe jamais un vendredi ; Roch Hachana un jeudi et un vendredi
 * est le cas le plus fréquent.
 */
function eruvTavshilinDay(first: HDate, last: HDate, il: boolean): Date | null {
  let needed = false;
  for (let day = first; day.abs() <= last.abs(); day = day.next()) {
    if (day.getDay() !== 5) continue; // vendredi
    if (!isYomTov(day, il)) continue;
    // Le Chabbat doit suivre dans le bloc, sans quoi rien n'est à préparer.
    if (last.abs() > day.abs()) needed = true;
  }
  if (!needed) return null;
  const eve = civilNoon(first);
  eve.setDate(eve.getDate() - 1);
  return eve;
}

/**
 * L'instant où une date personnelle commence, pour y allumer la bougie d'une
 * hazkara : au coucher du soleil de la veille, sauf quand le Chabbat ou une
 * fête s'en mêle.
 *
 *  - La date ouvre un temps de repos (un décès au 29 Tichri, un samedi) : la
 *    bougie s'allume avant l'entrée du Chabbat, à l'heure de l'allumage. Au
 *    coucher du soleil, le Chabbat est déjà entré.
 *  - La date tombe au milieu d'un temps de repos (le second jour d'une fête,
 *    un Chabbat qui suit une fête) : l'allumage de ce jour-là, à la nuit ou à
 *    la sortie du Chabbat, celui du cadre des horaires.
 *  - La date suit un temps de repos (un décès au 30 Tichri, un dimanche) :
 *    à sa sortie. Au coucher du soleil, le Chabbat dure encore.
 *
 * La veille se prend à midi, dans le calendrier du lieu (civilNoon) : passer
 * par minuit de l'appareil décalait d'un jour un lieu à l'ouest de lui (un
 * appareil à Paris pour Montréal recevait le rappel la veille de la veille).
 *
 * Aux hautes latitudes, l'été, la sortie du Chabbat ne se calcule pas
 * toujours (`end` nul) : le coucher du soleil de la veille reste alors le
 * repère, plutôt que de ne rien rappeler.
 */
export function occasionEntryAt(place: ZmanimPlace, hd: HDate, locale: string): Date | null {
  const period = restPeriodAt(place, hd, locale);
  if (period) {
    if (period.first.abs() === hd.abs()) return period.start;
    const lighting = period.lightings.find((l) => l.day.abs() === hd.abs());
    if (lighting && isUsable(lighting.at)) return lighting.at;
  }
  const before = restPeriodAt(place, hd.prev(), locale);
  if (before && !period && before.end) return before.end;
  const sunset = new Zmanim(geoLocationOf(place), civilNoon(hd.prev()), false).sunset();
  return isUsable(sunset) ? sunset : null;
}

/** La sortie des étoiles d'un jour hébraïque, en ce lieu, ou null aux latitudes extrêmes. */
export function nightfallOf(place: ZmanimPlace, hd: HDate): Date | null {
  const day = civilNoon(hd);
  const zmanim = new Zmanim(geoLocationOf(place), day, false);
  // Une FIN, comme la sortie des étoiles de la liste du jour : minute
  // supérieure, pour que les deux annoncent la même (voir ZmanRounding).
  return roundUsable(opinionZmanim(currentOpinion).tzeit(zmanim, opinionContext(place, day)), "up");
}

/**
 * Les temps de repos qui concernent le jour affiché : celui qui est en cours
 * ou qui vient, puis le suivant s'il tombe dans la semaine. Une semaine de
 * fête en compte deux (le Yom Tov, puis le Chabbat) ; une semaine ordinaire
 * n'en a qu'un, le Chabbat.
 *
 * Un bloc déjà sorti ne s'annonce plus : le samedi soir après la sortie des
 * étoiles, c'est le Chabbat suivant qui prend la place.
 */
export function restPeriodsNear(
  place: ZmanimPlace,
  day: Date,
  locale: string,
  horizonDays = 7,
  limit = 2,
): RestPeriod[] {
  const periods: RestPeriod[] = [];
  const firstAbs = new HDate(dayInPlace(place, day)).abs();
  let abs = firstAbs;
  while (abs <= firstAbs + horizonDays && periods.length < limit) {
    const period = restPeriodAt(place, new HDate(abs), locale);
    if (!period) {
      abs++;
      continue;
    }
    // Sans heure de sortie, le bloc reste annoncé : c'est son entrée qu'on
    // vient chercher, et la disparition du Chabbat serait pire que l'absence
    // d'une de ses deux heures.
    if (!period.end || period.end.getTime() > day.getTime()) periods.push(period);
    abs = period.last.abs() + 1;
  }
  // Une fois dedans, le bloc en cours suffit : annoncer le Chabbat suivant en
  // plein Roch Hachana n'aide personne. C'est avant qu'il faut les deux.
  const inProgress = periods[0] && periods[0].start.getTime() <= day.getTime();
  return inProgress ? periods.slice(0, 1) : periods;
}
