/**
 * The times of a day, from dawn to the stars.
 */
import { Zmanim } from "@hebcal/core";
import { type OpinionContext, opinionZmanim, type OpinionZmanim } from "../zmanimOpinions";
import { dayInPlace, isUsable } from "./civilDay";
import { currentOpinion, opinionContext } from "./opinion";
import { geoLocationOf, type ZmanimPlace } from "./place";
import { ZMANIM_CACHE_LIMIT, zmanimCache } from "./timesCache";

/** Moments de la journée, dans l'ordre : sert à grouper l'affichage. */
export type ZmanPeriod = "dawn" | "morning" | "afternoon" | "evening";

export const ZMAN_PERIODS: ZmanPeriod[] = ["dawn", "morning", "afternoon", "evening"];

/**
 * Le sens dans lequel un horaire s'arrondit à la minute.
 *
 * Un horaire ne tombe jamais sur une minute ronde, et l'afficher demande de
 * couper les secondes. Le sens n'est pas indifférent :
 *
 *  - une FIN, dernier moment pour faire quelque chose (la fin du Chéma, la fin
 *    de la consommation du 'hamets, l'allumage, hatsot, la chkia), se coupe
 *    vers le BAS. La fin du Chéma à 10:37:48 s'affiche 10:37 : on se presse un
 *    peu, on ne dépasse pas ;
 *  - un DÉBUT, premier moment où une chose est permise (le talith, le netz,
 *    min'ha guedola, min'ha ketana, plag, la sortie des étoiles, la sortie du
 *    Chabbat, la fin d'un jeûne), monte à la minute SUPÉRIEURE. La sortie du
 *    Chabbat à 20:42:09 s'affiche 20:43, et non 20:42, qui la relâcherait
 *    cinquante et une secondes trop tôt ; le talith à 06:25:02 s'affiche
 *    06:26, et non 06:25, qui le ferait mettre deux secondes trop tôt.
 *
 * L'aube fait exception aux débuts, et se coupe vers le bas : elle n'ouvre pas
 * une permission, elle ouvre le JOUR du Maguen Avraham, dont tout le reste se
 * compte ; c'est aussi le sens que lui donne le calendrier source.
 *
 * Ces sens ne sont pas devinés : ce sont ceux que le calendrier Rabbi Ovadiah
 * Yosef marque zman par zman (`ROUND_EARLIER` et `ROUND_LATER` dans son
 * `ZmanimFactory.java`), relu pour l'occasion.
 *
 * L'arrondi se fait AU CALCUL, et non à l'affichage : le décompte de la page,
 * les rappels, les widgets et la montre lisent le même instant que la ligne
 * d'horaire, et annoncent donc la même minute. Voir
 * `docs/audit-horaires-2026-09.md`, point 3.3.
 */
export type ZmanRounding = "down" | "up";

/**
 * L'horaire coupé à la minute, dans le sens que sa nature commande.
 *
 * Le calcul se fait sur l'instant (l'epoch), jamais avec un setter de `Date` :
 * un setter recalculerait l'instant depuis les champs locaux de la machine, et
 * sauterait d'une heure à l'heure ambiguë du retour à l'heure d'hiver (voir le
 * correctif de `patches/` et le point 3.1 de l'audit).
 */
export function roundMinute(date: Date, round: ZmanRounding): Date {
  const ms = date.getTime();
  const rounded = round === "up" ? Math.ceil(ms / 60_000) : Math.floor(ms / 60_000);
  return new Date(rounded * 60_000);
}

/** Le même arrondi, mais qui laisse passer une date incalculable. */
export function roundUsable(date: Date | null, round: ZmanRounding): Date | null {
  return isUsable(date) ? roundMinute(date, round) : null;
}

/**
 * Les horaires retenus, dans l'ordre chronologique.
 *
 * Deux opinions sont données là où la pratique les distingue vraiment (fin du
 * Chéma et de la Amida) : le Maguen Avraham compte le jour de l'aube à la
 * sortie des étoiles, le Gaon de Vilna du lever au coucher du soleil, l'écart
 * atteint facilement une demi-heure.
 */
const ZMAN_DEFS = [
  // Milieu de la nuit en cours au petit matin : `chatzotNight` d'un jour donné
  // est celui de la nuit qui l'a précédé. Il ouvre la liste : après minuit, le
  // jour civil a changé, mais le milieu de sa nuit, souvent vers 1 h, n'est
  // pas forcément passé, et c'est lui qu'on vient vérifier à cette heure-là.
  { key: "chatzotNightDawn", period: "dawn", round: "up", at: (z: Zmanim) => z.chatzotNight() },
  {
    key: "alotHaShachar",
    period: "dawn",
    round: "down",
    at: (z, _n, o, c) => o.alotHaShachar(z, c),
  },
  { key: "misheyakir", period: "dawn", round: "up", at: (z, _n, o, c) => o.misheyakir(z, c) },
  { key: "sunrise", period: "dawn", round: "up", at: (z: Zmanim) => z.sunrise() },
  {
    key: "sofZmanShmaMGA",
    period: "morning",
    round: "down",
    at: (z, _n, o, c) => o.sofZmanShmaMGA(z, c),
  },
  { key: "sofZmanShma", period: "morning", round: "down", at: (z: Zmanim) => z.sofZmanShma() },
  {
    key: "sofZmanTfillaMGA",
    period: "morning",
    round: "down",
    at: (z, _n, o, c) => o.sofZmanTfillaMGA(z, c),
  },
  { key: "sofZmanTfilla", period: "morning", round: "down", at: (z: Zmanim) => z.sofZmanTfilla() },
  { key: "chatzot", period: "afternoon", round: "down", at: (z: Zmanim) => z.chatzot() },
  {
    key: "minchaGedola",
    period: "afternoon",
    round: "up",
    at: (z, _n, o, c) => o.minchaGedola(z, c),
  },
  { key: "minchaKetana", period: "afternoon", round: "up", at: (z: Zmanim) => z.minchaKetana() },
  {
    key: "plagHaMincha",
    period: "afternoon",
    round: "up",
    at: (z, _n, o, c) => o.plagHaMincha(z, c),
  },
  { key: "sunset", period: "evening", round: "down", at: (z: Zmanim) => z.sunset() },
  { key: "tzeit", period: "evening", round: "up", at: (z, _n, o, c) => o.tzeit(z, c) },
  // Milieu de la nuit qui suit le jour affiché : lu sur le lendemain, dont la
  // nuit précédente est justement celle-là.
  {
    key: "chatzotNight",
    period: "evening",
    round: "up",
    at: (_z: Zmanim, next: Zmanim) => next.chatzotNight(),
  },
] as const satisfies readonly {
  key: string;
  period: ZmanPeriod;
  round: ZmanRounding;
  at: (z: Zmanim, next: Zmanim, opinion: OpinionZmanim, ctx: OpinionContext) => Date;
}[];

export type ZmanKey = (typeof ZMAN_DEFS)[number]["key"];

/**
 * Les clés des horaires, dans l'ordre de la journée. Un horaire n'est pas
 * toujours calculable (nuit polaire) et la liste d'un jour peut donc être plus
 * courte : celle-ci dit ce qui existe, indépendamment d'un jour et d'un lieu.
 * Les rappels s'en servent pour donner à chaque horaire un identifiant système
 * stable (voir zmanReminderService).
 */
export const ZMAN_KEYS: ZmanKey[] = ZMAN_DEFS.map((def) => def.key);

/**
 * Le sens de l'arrondi de chaque horaire (voir ZmanRounding). Publié pour que
 * le test puisse le confronter à l'instant exact, horaire par horaire, plutôt
 * que de recopier la liste et de la laisser vieillir.
 */
export const ZMAN_ROUNDING: Record<ZmanKey, ZmanRounding> = Object.fromEntries(
  ZMAN_DEFS.map((def) => [def.key, def.round]),
) as Record<ZmanKey, ZmanRounding>;

export interface ZmanTime {
  key: ZmanKey;
  period: ZmanPeriod;
  /**
   * L'horaire, coupé à la minute dans le sens de sa nature (voir
   * ZmanRounding). C'est LUI que lisent la page, le décompte, les rappels, les
   * widgets et la montre : tous annoncent donc la même minute.
   */
  date: Date;
  /**
   * Le même horaire avant la coupe, à la seconde près.
   *
   * Il ne s'affiche jamais. Il sert à vérifier les définitions, que la minute
   * efface : hatsot est à mi-chemin EXACT du lever et du coucher, et non au
   * midi solaire, dont il ne s'écarte que d'une demi-seconde à une
   * demi-minute ; trois horaires coupés à la minute ne sauraient plus dire
   * lequel des deux le calcul a pris. Voir `zmanimInvariants.test.ts`.
   */
  exact: Date;
}

/**
 * Les horaires d'un jour civil, dans l'ordre chronologique.
 *
 * Mémoïsés par lieu et jour civil : les cartes de l'accueil (horaires, sidour
 * du moment, bénédiction de la lune) les redemandent à chaque tic de
 * l'horloge partagée, toutes les trente secondes, pour le même jour au même
 * endroit. Le calcul hebcal ne se refait que si l'un des deux change ; le
 * tableau rendu est partagé, les appelants ne le modifient pas.
 */
export function computeZmanim(place: ZmanimPlace, day: Date = new Date()): ZmanTime[] {
  const localDay = dayInPlace(place, day);
  const key = `${place.latitude}|${place.longitude}|${place.tzid}|${localDay.getTime()}|${currentOpinion}`;
  const cached = zmanimCache.get(key);
  if (cached) return cached;
  const times = computeZmanimFor(place, localDay);
  if (zmanimCache.size >= ZMANIM_CACHE_LIMIT) {
    zmanimCache.delete(zmanimCache.keys().next().value as string);
  }
  zmanimCache.set(key, times);
  return times;
}

function computeZmanimFor(place: ZmanimPlace, localDay: Date): ZmanTime[] {
  const gloc = geoLocationOf(place);
  const zmanim = new Zmanim(gloc, localDay, false);
  const nextDay = new Date(localDay);
  nextDay.setDate(nextDay.getDate() + 1);
  const nextZmanim = new Zmanim(gloc, nextDay, false);

  const opinion = opinionZmanim(currentOpinion);
  const ctx = opinionContext(place, localDay);
  const times: ZmanTime[] = [];
  for (const def of ZMAN_DEFS) {
    const computed = def.at(zmanim, nextZmanim, opinion, ctx);
    // Nuit ou jour polaire : l'horaire n'existe pas, on ne l'affiche pas.
    if (!isUsable(computed)) continue;
    // Coupé à la minute ici, dans le sens que sa nature commande (voir
    // ZmanRounding) : c'est cet instant-là que lisent la page, le décompte,
    // les rappels et les widgets, et ils annoncent donc tous la même minute.
    const date = roundMinute(computed, def.round);
    // Le milieu de la nuit en cours n'appartient au jour que s'il tombe après
    // minuit. À l'est du méridien de son fuseau (Israël l'hiver), il tombe
    // avant : c'est alors la soirée de la veille qui le porte, pas ce jour-ci.
    if (def.key === "chatzotNightDawn" && dayInPlace(place, date).getTime() !== localDay.getTime())
      continue;
    times.push({ key: def.key, period: def.period, date, exact: computed });
  }
  // ZMAN_DEFS les range dans l'ordre d'une journée ordinaire, mais cet ordre
  // n'est pas garanti partout : au nord de Manchester, en hiver, le jour du
  // Maguen Avraham (compté de 16,1° avant le lever à 16,1° après la chkia)
  // est si long devant celui du Gaon de Vilna que sa QUATRIÈME heure tombe
  // avant la TROISIÈME de l'autre, et la fin de la Amida s'affichait alors
  // au-dessus d'une fin du Chéma plus tardive. `nextZman` lit cette liste
  // dans l'ordre pour annoncer l'horaire qui vient : elle doit l'être.
  return times.sort((a, b) => a.date.getTime() - b.date.getTime());
}

/**
 * Pourquoi un horaire manque à la liste du jour.
 *
 *  - `degrees` : le soleil se lève et se couche, mais il ne descend jamais
 *    assez bas sous l'horizon pour l'angle que l'avis demande. C'est le cas
 *    de l'avis du Rav Posen, qui compte en degrés, au nord de Lille environ :
 *    l'aube (16,1°) n'existe pas une quinzaine de jours par an à Lille, une
 *    trentaine à Londres, une centaine à Helsinki, et les deux limites du
 *    Maguen Avraham, qui se comptent depuis elle, pas davantage.
 *  - `polar` : le soleil ne se lève pas ou ne se couche pas du tout. Là,
 *    aucun avis n'a d'heure à donner.
 *
 * La distinction porte la note affichée sous les horaires : le premier cas a
 * une issue (l'avis du Rav Ovadia Yossef compte en minutes zmaniyot,
 * proportionnelles au jour, et donne donc une heure sous toutes les
 * latitudes où le soleil se lève), le second n'en a pas. Elle se lit sans
 * connaître l'avis suivi : un calcul en minutes zmaniyot ne peut pas manquer
 * un horaire tant que le lever et la chkia existent, si bien que `degrees`
 * ne désigne jamais que l'avis par degrés.
 */
export interface ZmanimGap {
  /** Les horaires absents de la liste du jour. */
  keys: ZmanKey[];
  reason: "degrees" | "polar";
}

/** Ce que l'avis suivi ne sait pas calculer ce jour-là, en ce lieu, ou null. */
export function zmanimGap(place: ZmanimPlace, day: Date = new Date()): ZmanimGap | null {
  const present = new Set<string>(computeZmanim(place, day).map((zman) => zman.key));
  // `chatzotNightDawn` manque par construction certains jours (voir ZMAN_DEFS) :
  // son absence ne dit rien du soleil, et n'a donc rien à expliquer.
  const keys = ZMAN_KEYS.filter((key) => key !== "chatzotNightDawn" && !present.has(key));
  if (keys.length === 0) return null;
  const polar = !present.has("sunrise") || !present.has("sunset");
  return { keys, reason: polar ? "polar" : "degrees" };
}

/** Le prochain horaire à venir, pour mettre en avant « ce qui arrive ». */
export function nextZman(times: ZmanTime[], now: Date = new Date()): ZmanTime | null {
  return times.find((zman) => zman.date.getTime() > now.getTime()) ?? null;
}

/** La chkia (coucher du soleil) d'un jour civil, null aux latitudes extrêmes. */
export function getSunset(place: ZmanimPlace, day: Date = new Date()): Date | null {
  const sunset = new Zmanim(geoLocationOf(place), dayInPlace(place, day), false).sunset();
  return isUsable(sunset) ? sunset : null;
}

/** La plage où se disent les Sli'hot : de hatsot au lever du soleil. */
export interface SlihotWindow {
  /** Hatsot halayla, le milieu de la nuit, à partir duquel on peut commencer. */
  start: Date;
  /** Le lever du soleil (netz) : passé lui, ce n'est plus l'heure des Sli'hot. */
  end: Date;
  /** La nuit en cours (on est entre hatsot et le netz) ou celle qui vient. */
  tonight: boolean;
}

/**
 * La plage horaire des Sli'hot pour la nuit en cours, ou, une fois le jour
 * levé, pour la nuit qui vient.
 *
 * L'usage séfarade est de les dire à l'achmoret haboker, la dernière veille de
 * la nuit : jamais avant hatsot (le milieu de la nuit) et jusqu'au lever du
 * soleil, la prière du matin prenant alors le relais.
 *
 * `chatzotNight` d'un jour hébraïque donné est le milieu de la nuit qui l'a
 * précédé (voir ZMAN_DEFS) : le début et la fin se lisent donc tous deux sur
 * le jour du MATIN où les Sli'hot s'achèvent.
 */
export function slihotWindow(place: ZmanimPlace, now: Date = new Date()): SlihotWindow | null {
  const gloc = geoLocationOf(place);
  const today = dayInPlace(place, now);
  const sunriseToday = new Zmanim(gloc, today, false).sunrise();
  // Avant le lever du soleil, la nuit en cours est encore celle des Sli'hot ;
  // après, on annonce déjà la nuit suivante.
  const tonight = !isUsable(sunriseToday) || now.getTime() < sunriseToday.getTime();
  const morning = new Date(today);
  if (!tonight) morning.setDate(morning.getDate() + 1);
  const zmanim = new Zmanim(gloc, morning, false);
  const start = zmanim.chatzotNight();
  const end = zmanim.sunrise();
  if (!isUsable(start) || !isUsable(end)) return null;
  // Hatsot ouvre la plage (on ne commence pas avant), le netz la ferme : la
  // première monte à la minute supérieure, la seconde descend (voir
  // ZmanRounding).
  return { start: roundMinute(start, "up"), end: roundMinute(end, "down"), tonight };
}

/**
 * Hatsot halayla est-il passé, pour la nuit en cours ?
 *
 * Ce que ça décide : le Chema du coucher dit la bénédiction Hamapil en entier
 * tant qu'on se couche avant le milieu de la nuit ; passé lui, le Nom et la
 * royauté se pensent au lieu de se dire (voir le fichier chema-al-hamita).
 *
 * La plage des Sli'hot répond déjà à la question : elle s'ouvre précisément à
 * hatsot, et elle sait de quelle nuit il s'agit (celle qui s'achève ce matin
 * avant le lever du soleil, celle qui vient une fois le jour levé). Un début
 * déjà passé, c'est donc une nuit dont on a dépassé le milieu ; à 22 h, le
 * hatsot annoncé est celui de la nuit qui commence, il est devant nous.
 */
export function pastChatzotNight(place: ZmanimPlace, now: Date = new Date()): boolean {
  const window = slihotWindow(place, now);
  return !!window && now.getTime() >= window.start.getTime();
}

/**
 * Combien de minutes avant la chkia part le rappel « dernier appel ».
 * Recopié dans functions/src/sunsetReminder.ts, qui ne peut pas importer src/.
 */
export const SUNSET_REMINDER_OFFSET_MINUTES = 20;

/** L'instant du rappel d'avant-chkia, pour le jour civil demandé. */
export function sunsetReminderAt(place: ZmanimPlace, day: Date = new Date()): Date | null {
  const sunset = getSunset(place, day);
  return sunset ? new Date(sunset.getTime() - SUNSET_REMINDER_OFFSET_MINUTES * 60_000) : null;
}
