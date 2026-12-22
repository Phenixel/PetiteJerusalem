/**
 * The fasts, and the last times for chametz on the eve of Pesach.
 */
import { flags, HDate, holidayDesc, months, Zmanim } from "@hebcal/core";
import { type EndRule, opinionZmanim } from "../zmanimOpinions";
import { dayInPlace, isUsable } from "./civilDay";
import { hebcalLocale } from "./hebrewDay";
import { civilNoon, holidaysOn } from "./holidays";
import { currentOpinion, opinionContext } from "./opinion";
import { geoLocationOf, isIsraelPlace, type ZmanimPlace } from "./place";
import { roundMinute, roundUsable } from "./times";

/**
 * Un jeûne public et ses heures : celui de Guedalia, le 10 Tévet, Esther, les
 * premiers-nés, le 17 Tamouz, Tich'a beAv. Kippour n'en fait pas partie : il
 * est aussi un Yom Tov, et c'est son cadre de repos qui porte son entrée et
 * sa sortie (voir RestPeriod).
 */
export interface FastPeriod {
  /** Le nom du jeûne, dans la langue demandée. */
  name: string;
  /** Le jour hébraïque du jeûne, tel qu'il est observé (reporté s'il tombe un Chabbat). */
  day: HDate;
  /**
   * Début : l'aube du jour pour les petits jeûnes, le coucher du soleil de
   * la veille pour Tich'a beAv, qui dure de soir à soir comme Kippour.
   *
   * Null quand l'avis suivi ne sait pas donner l'aube ici ce jour-là : au
   * nord de l'Angleterre et en Scandinavie, le soleil ne descend pas à 16,1°
   * au cœur de l'été, et le 17 Tamouz tombe justement là. Le jeûne a lieu
   * quand même : on l'annonce avec sa fin, et la note dit pourquoi son début
   * n'a pas d'heure, plutôt que de le faire disparaître du calendrier (voir
   * ZmanimGap).
   */
  start: Date | null;
  /**
   * Fin : la nuit, telle que l'opinion suivie la compte POUR UN JEÛNE, ce qui
   * n'est ni la sortie des étoiles ordinaire ni celle du Chabbat (voir
   * OpinionZmanim.fastEnd). Sous nos latitudes, une dizaine de minutes plus
   * tôt que la sortie du Chabbat.
   */
  end: Date;
  /**
   * Comment cette fin se compte, pour la note sous le cadre : null quand ce
   * sont les trois étoiles moyennes, un nombre de minutes après la chkia
   * sinon (voir zmanimOpinions, EndRule).
   */
  endRule: EndRule;
  /** Le jeûne commence la veille au soir (Tich'a beAv), non à l'aube. */
  fromEve: boolean;
  /**
   * Ta'anit Bekhorot, la veille de Pessah, qui n'oblige QUE les premiers-nés,
   * et dont un siyoum dispense.
   *
   * Il montait en tête de page comme un jeûne public, avec une fin que
   * personne ne suit, le jour même où tout le monde cherche les limites du
   * 'hamets. Il garde son cadre, mais il ne passe plus devant, et sa note le
   * dit.
   */
  firstbornOnly: boolean;
}

/** Les jeûnes du calendrier, petits et grands, hors la veille (« Erev Tich'a beAv »). */
const FAST_FLAGS = flags.MAJOR_FAST | flags.MINOR_FAST;

/** Le jeûne des premiers-nés, la veille de Pessah (voir FastPeriod.firstbornOnly). */
const FIRSTBORN_FAST = holidayDesc.TAANIT_BECHOROT;

/**
 * Le jeûne observé ce jour hébraïque-là, avec ses heures, ou null s'il n'y en
 * a pas. Le calendrier de hebcal donne déjà le jour OBSERVÉ : un jeûne qui
 * tombe un Chabbat est lu au dimanche (ou au jeudi pour les premiers-nés).
 */
export function fastAt(place: ZmanimPlace, hd: HDate, locale: string): FastPeriod | null {
  const event = holidaysOn(hd, isIsraelPlace(place)).find((ev) => {
    const eventFlags = ev.getFlags();
    return (
      (eventFlags & FAST_FLAGS) !== 0 &&
      (eventFlags & flags.CHAG) === 0 &&
      (eventFlags & flags.EREV) === 0
    );
  });
  if (!event) return null;

  const gloc = geoLocationOf(place);
  const opinion = opinionZmanim(currentOpinion);
  const fastCivil = civilNoon(hd);
  const ctx = opinionContext(place, fastCivil);
  const fastDay = new Zmanim(gloc, fastCivil, false);
  const fromEve = (event.getFlags() & flags.MAJOR_FAST) !== 0;
  let start: Date;
  if (fromEve) {
    const eve = civilNoon(hd);
    eve.setDate(eve.getDate() - 1);
    start = new Zmanim(gloc, eve, false).sunset();
  } else {
    start = opinion.alotHaShachar(fastDay, ctx);
  }
  // Le début est une LIMITE (dernier moment pour manger), la fin une FIN :
  // l'un descend à la minute, l'autre monte (voir ZmanRounding). Sans arrondi,
  // le jeûne se rompait jusqu'à cinquante-neuf secondes trop tôt.
  const end = roundUsable(opinion.fastEnd(fastDay, ctx), "up");
  // La fin, elle, est indispensable : sans elle il n'y a rien à annoncer.
  if (!end) return null;
  return {
    name: event.render(hebcalLocale(locale)),
    day: hd,
    start: roundUsable(start, "down"),
    end,
    endRule: opinion.fastEndRule(ctx),
    fromEve,
    firstbornOnly: event.basename() === FIRSTBORN_FAST,
  };
}

/**
 * Le jeûne qui concerne le jour affiché : celui du jour, tant qu'il n'est pas
 * fini, sinon celui du lendemain. Annoncé dès la veille : c'est le soir
 * d'avant qu'on regarde à quelle heure il commence, pour savoir jusqu'à quand
 * on peut manger.
 *
 * `now` dit l'heure qu'il est, pour ne plus annoncer un jeûne sorti ; null
 * pour un jour parcouru avec les flèches, qui se lit comme une journée
 * entière et garde son jeûne jusqu'à minuit.
 */
export function fastNear(
  place: ZmanimPlace,
  day: Date,
  locale: string,
  now: Date | null = day,
): FastPeriod | null {
  const today = new HDate(dayInPlace(place, day));
  for (const hd of [today, today.next()]) {
    const fast = fastAt(place, hd, locale);
    if (fast && (!now || fast.end.getTime() > now.getTime())) return fast;
  }
  return null;
}

/**
 * Les limites du 'hamets, la veille de Pessah.
 *
 * Deux heures, et non une : on cesse de MANGER du 'hamets à la fin de la
 * quatrième heure du jour, on cesse d'en POSSÉDER à la fin de la cinquième.
 * Ce sont les mêmes heures zmaniyot que partout ailleurs sur la page, et les
 * deux avis les découpent donc différemment : le cadre donne les deux, comme
 * il le fait pour la fin du Chéma et de la Amida.
 *
 * Le 14 Nissan tombe parfois un Chabbat (en 5785, puis en 5805). On ne brûle
 * pas le 'hamets un Chabbat : la destruction se fait alors le VENDREDI, avant
 * la cinquième heure de ce vendredi-là, et ce qui reste le Chabbat matin
 * s'annule de la voix, avant la cinquième heure du Chabbat. Le cadre porte
 * donc les trois heures ces années-là, sans quoi il annoncerait un feu le
 * jour où l'on n'en allume pas.
 */
export interface ChametzDeadlines {
  /** Le 14 Nissan, veille de Pessah. */
  day: HDate;
  /** Fin de la consommation : la quatrième heure, Maguen Avraham puis Gaon. */
  eatingMGA: Date;
  eating: Date;
  /**
   * La cinquième heure du 14 Nissan : fin de la destruction une année
   * ordinaire, fin de l'annulation quand ce jour-là est un Chabbat.
   */
  disposalMGA: Date;
  disposal: Date;
  /** Le 14 Nissan est un Chabbat : on n'y brûle pas, on annule. */
  onShabbat: boolean;
  /**
   * La cinquième heure du VENDREDI, dernière limite pour brûler ces
   * années-là. Null les autres, où la destruction se fait le jour même.
   */
  burningEveMGA: Date | null;
  burningEve: Date | null;
}

/** Le jour des limites : le 14 Nissan, veille de Pessah. */
const CHAMETZ_DAY = 14;

/** Les limites du 'hamets de ce jour hébraïque, ou null si ce n'est pas le 14 Nissan. */
export function chametzAt(place: ZmanimPlace, hd: HDate): ChametzDeadlines | null {
  if (hd.getMonth() !== months.NISAN || hd.getDate() !== CHAMETZ_DAY) return null;

  const gloc = geoLocationOf(place);
  const opinion = opinionZmanim(currentOpinion);
  const erevCivil = civilNoon(hd);
  const ctx = opinionContext(place, erevCivil);
  const erev = new Zmanim(gloc, erevCivil, false);
  const eatingMGA = opinion.sofZmanTfillaMGA(erev, ctx);
  const eating = erev.sofZmanTfilla();
  const disposalMGA = opinion.sofZmanBiurChametzMGA(erev, ctx);
  const disposal = erev.sofZmanBiurChametzGRA();
  // Les quatre heures du jour vont ensemble : si l'une manque, le cadre
  // n'aurait que des trous à montrer.
  if (![eatingMGA, eating, disposalMGA, disposal].every(isUsable)) return null;

  const onShabbat = hd.getDay() === 6;
  const fridayCivil = onShabbat ? civilNoon(hd.prev()) : null;
  const friday = fridayCivil ? new Zmanim(gloc, fridayCivil, false) : null;
  const burningEveMGA =
    friday && fridayCivil
      ? opinion.sofZmanBiurChametzMGA(friday, opinionContext(place, fridayCivil))
      : null;
  const burningEve = friday ? friday.sofZmanBiurChametzGRA() : null;

  // Quatre LIMITES : toutes descendent à la minute (voir ZmanRounding). On ne
  // gagne pas une minute pour finir son pain.
  return {
    day: hd,
    eatingMGA: roundMinute(eatingMGA, "down"),
    eating: roundMinute(eating, "down"),
    disposalMGA: roundMinute(disposalMGA, "down"),
    disposal: roundMinute(disposal, "down"),
    onShabbat,
    burningEveMGA: roundUsable(burningEveMGA, "down"),
    burningEve: roundUsable(burningEve, "down"),
  };
}

/**
 * Les limites du 'hamets qui concernent le jour affiché : celles du jour, ou
 * celles du lendemain. Annoncées dès la veille comme le jeûne : le 13 Nissan
 * au soir on cherche l'heure du lendemain matin, et les années où le 14 tombe
 * un Chabbat, c'est justement ce vendredi-là qu'il faut brûler.
 *
 * `now` dit l'heure qu'il est, pour ne plus annoncer des limites passées ;
 * null pour un jour parcouru avec les flèches, qui se lit comme une journée
 * entière.
 */
export function chametzNear(
  place: ZmanimPlace,
  day: Date,
  now: Date | null = day,
): ChametzDeadlines | null {
  const today = new HDate(dayInPlace(place, day));
  for (const hd of [today, today.next()]) {
    const deadlines = chametzAt(place, hd);
    if (!deadlines) continue;
    // Passé la dernière des deux cinquièmes heures, il n'y a plus rien à
    // annoncer : le 'hamets est détruit, ou il aurait dû l'être.
    const last = Math.max(
      deadlines.disposal.getTime(),
      deadlines.burningEve?.getTime() ?? 0,
      deadlines.disposalMGA.getTime(),
    );
    if (!now || last > now.getTime()) return deadlines;
  }
  return null;
}
