import { HDate, Sedra, flags, getHolidaysOnDate, months } from "@hebcal/core";
import textStudiesJson from "../datas/textStudies.json";
import type { TextStudiesJson, TextStudyJsonEntry } from "../models/models";
import { TORAH_LIVRES } from "../content/etudeTexts";
import { appendHebrewNumeral } from "./hebrewNumerals";
import { saidTachanun } from "./tachanun";

/**
 * Lectures « du moment » de la lecture quotidienne : des entrées qui suivent
 * le calendrier hébraïque au lieu d'être choisies une à une.
 *
 * - Paracha de la semaine (chnei mikra) : la paracha lue au prochain Chabbat,
 *   affichée toute la semaine, au calendrier du lieu des horaires (Israël ou
 *   diaspora). C'est une lecture de la semaine : son suivi tient jusqu'au
 *   changement de paracha, pas jusqu'à minuit.
 * - Tehilim du jour : le cycle mensuel traditionnel (les 150 psaumes répartis
 *   sur les jours du mois hébraïque).
 */

export const DAILY_OPTION_KEYS = ["parasha", "tehilim-jour"] as const;
export type DailyOptionKey = (typeof DAILY_OPTION_KEYS)[number];

const allTexts = (textStudiesJson as TextStudiesJson).textStudies;

const normalize = (name: string): string => name.toLowerCase().replace(/[^a-z]/g, "");

// Parachiot du catalogue, indexées par nom normalisé (Torah uniquement,
// le Choftim des Nevi'im ne doit pas masquer celui du Deutéronome).
const parashaByKey = new Map<string, TextStudyJsonEntry>();
for (const entry of allTexts) {
  if (String(entry.type) === "Tanakh" && TORAH_LIVRES.has(entry.livre)) {
    parashaByKey.set(normalize(entry.name), entry);
  }
}

// Psaumes du catalogue par numéro (lien "…/Psalms.N").
const psalmByNumber = new Map<number, TextStudyJsonEntry>();
for (const entry of allTexts) {
  if (String(entry.type) === "Tehilim") {
    const num = Number(String(entry.link).split(".").pop());
    if (Number.isInteger(num)) psalmByNumber.set(num, entry);
  }
}

// Graphies hebcal → graphies du catalogue (après normalisation des deux côtés).
const HEBCAL_ALIASES: Record<string, string> = {
  bereshit: "berechit",
  noach: "noah",
  chayeisara: "chayeisarah",
  vayetzei: "vayetze",
  shmini: "shemini",
  achreimot: "achareimot",
  shlach: "shelach",
  eikev: "ekev",
  kiteitzei: "kitetze",
  vayeilech: "vayelech",
  vezothaberakhah: "vzothaberachah",
};

export interface WeeklyParasha {
  /** Noms hebcal ("Eikev", ou deux noms pour une paracha double). */
  names: string[];
  /** Entrées du catalogue correspondantes (2 pour une paracha double). */
  entries: TextStudyJsonEntry[];
  /**
   * Identifiant de la semaine : la date civile (YYYY-MM-DD) du Chabbat où
   * cette paracha est lue. Sert au suivi hebdomadaire du chnei mikra.
   */
  weekKey: string;
}

/** La date civile locale d'un jour, au format d'une `weekKey` ("2026-08-08"). */
function dateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * La paracha de la semaine : celle du Chabbat à venir (aujourd'hui si Chabbat).
 * Les semaines de fête n'ont pas de paracha ordinaire ; on affiche alors celle
 * du prochain Chabbat ordinaire, que le chnei mikra anticipe.
 *
 * `il` suit le calendrier d'Israël, la diaspora par défaut. Les deux cycles
 * divergent six Chabbats par an, cinq années sur sept, dès qu'un dernier jour
 * de Yom Tov tombe un Chabbat en diaspora (la prochaine fois de mai à juin
 * 2026) : la page des horaires, le chnei mikra et la lecture du lundi et du
 * jeudi passent donc le calendrier du lieu des horaires.
 */
export function getWeeklyParasha(date: Date = new Date(), il = false): WeeklyParasha | null {
  const saturday = new Date(date);
  saturday.setDate(saturday.getDate() + ((6 - saturday.getDay() + 7) % 7));
  for (let i = 0; i < 6; i++) {
    const hd = new HDate(saturday);
    const reading = new Sedra(hd.getFullYear(), il).lookup(hd);
    if (!reading.chag) {
      const entries = reading.parsha
        .map((name) => parashaByKey.get(HEBCAL_ALIASES[normalize(name)] ?? normalize(name)))
        .filter((e): e is TextStudyJsonEntry => Boolean(e));
      return entries.length === reading.parsha.length
        ? { names: [...reading.parsha], entries, weekKey: dateKey(saturday) }
        : null;
    }
    saturday.setDate(saturday.getDate() + 7);
  }
  return null;
}

/**
 * La paracha lue à un Chabbat donné, ou null si ce Chabbat n'en a pas.
 *
 * `getWeeklyParasha` anticipe : sur une semaine de fête, elle renvoie la
 * paracha du Chabbat ordinaire suivant, ce que veut le chnei mikra. Pour
 * annoncer « la paracha de CE Chabbat », cette anticipation est trompeuse
 * on ne garde donc le résultat que s'il tombe bien sur le samedi demandé.
 */
export function getParashaForShabbat(saturday: Date, il = false): WeeklyParasha | null {
  const parasha = getWeeklyParasha(saturday, il);
  if (!parasha) return null;
  return parasha.weekKey === dateKey(saturday) ? parasha : null;
}

/**
 * La paracha lue le lundi et le jeudi matin : le début de celle du Chabbat
 * qui vient, comme `getWeeklyParasha`, sauf avant Souccot.
 *
 * `getWeeklyParasha` enjambe les Chabbats de fête (le chnei mikra anticipe),
 * et saute donc Vezot Haberakha, qui n'a pas de Chabbat : on la lit à Sim'hat
 * Torah. Mais les lundis et jeudis de Tichri qui précèdent un Chabbat de fête
 * la lisent : entre Kippour et Souccot, ou dès la semaine de Kippour quand
 * Kippour tombe un Chabbat (Roch Hachana un jeudi : les 5 et 8 Tichri).
 *
 * `il` suit le calendrier d'Israël, où Sim'hat Torah tombe le 22 Tichri, et
 * non le 23.
 */
export function getWeekdayTorahParasha(date: Date, il = false): WeeklyParasha | null {
  const hd = new HDate(date);
  const simchatTorah = il ? 22 : 23;
  if (hd.getMonth() === months.TISHREI && hd.getDate() < simchatTorah) {
    const saturday = new Date(date);
    saturday.setDate(saturday.getDate() + ((6 - saturday.getDay() + 7) % 7));
    const shabbat = new HDate(saturday);
    const entry = parashaByKey.get(HEBCAL_ALIASES.vezothaberakhah);
    if (entry && new Sedra(shabbat.getFullYear(), il).lookup(shabbat).chag) {
      return { names: ["Vezot Haberakhah"], entries: [entry], weekKey: dateKey(saturday) };
    }
  }
  return getWeeklyParasha(date, il);
}

/**
 * La paracha du chnei mikra pour un Chabbat donné : celle de ce Chabbat
 * (`getParashaForShabbat`), plus Vezot Haberakha.
 *
 * Vezot Haberakha n'a pas de Chabbat : on la lit à Sim'hat Torah, et son
 * chnei mikra se fait la semaine de Souccot, avant la fête. On la range donc
 * sur le dernier Chabbat avant Sim'hat Torah, celui du 16 au 22 Tichri
 * (toujours un Chabbat de fête, sans paracha ordinaire), pour que le
 * feuilletage passe de Ha'azinou à elle, puis à Berechit. En Israël, quand le
 * 22 Tichri tombe un Chabbat, c'est même le jour où on la lit.
 */
export function getChneiMikraForShabbat(saturday: Date, il = false): WeeklyParasha | null {
  const parasha = getParashaForShabbat(saturday, il);
  if (parasha) return parasha;
  const hd = new HDate(saturday);
  if (hd.getMonth() === months.TISHREI && hd.getDate() >= 16 && hd.getDate() <= 22) {
    const entry = parashaByKey.get(HEBCAL_ALIASES.vezothaberakhah);
    if (entry) return { names: ["Vezot Haberakhah"], entries: [entry], weekKey: dateKey(saturday) };
  }
  return null;
}

/** Vrai pour Vezot Haberakha, qui se lit à Sim'hat Torah et non un Chabbat. */
export function isVezotHaberakha(parasha: WeeklyParasha | null): boolean {
  return parasha?.names.length === 1 && parasha.names[0] === "Vezot Haberakhah";
}

/**
 * Sim'hat Torah qui suit le Chabbat d'une `weekKey` : le 22 Tichri en Israël,
 * le 23 en diaspora.
 */
export function simhatTorahAfter(weekKey: string, il = false): Date {
  const year = new HDate(shabbatOfWeek(weekKey)).getFullYear();
  return new HDate(il ? 22 : 23, months.TISHREI, year).greg();
}

/** Le Chabbat d'une `weekKey` ("2026-08-08"), dans le repère local. */
export function shabbatOfWeek(weekKey: string): Date {
  const [year, month, day] = weekKey.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}

/**
 * La paracha du Chabbat qui suit (`direction` = 1) ou précède (-1) celui de
 * `weekKey` : de quoi feuilleter les parachiot une à une, Vezot Haberakha
 * comprise (voir getChneiMikraForShabbat).
 *
 * Les autres Chabbats de fête n'ont pas de paracha ordinaire ; on les enjambe
 * plutôt que de s'arrêter sur une semaine vide.
 * Deux Chabbats de fête ne se suivent jamais de plus de deux crans, la borne
 * est large.
 *
 * `il` suit le calendrier d'Israël, comme `getParashaForShabbat`.
 */
export function adjacentParasha(
  weekKey: string,
  direction: 1 | -1,
  il = false,
): WeeklyParasha | null {
  const saturday = shabbatOfWeek(weekKey);
  for (let step = 0; step < 8; step++) {
    saturday.setDate(saturday.getDate() + direction * 7);
    const parasha = getChneiMikraForShabbat(saturday, il);
    if (parasha) return parasha;
  }
  return null;
}

/**
 * Cycle mensuel des Tehilim : plages de psaumes par jour du mois hébraïque
 * (1..30). Les jours 25 et 26 se partagent traditionnellement le psaume 119
 * (moitié chacun) ; l'application affiche le psaume entier les deux jours.
 */
export const TEHILIM_MONTHLY: [number, number][] = [
  [1, 9],
  [10, 17],
  [18, 22],
  [23, 28],
  [29, 34],
  [35, 38],
  [39, 43],
  [44, 48],
  [49, 54],
  [55, 59],
  [60, 65],
  [66, 68],
  [69, 71],
  [72, 76],
  [77, 78],
  [79, 82],
  [83, 87],
  [88, 89],
  [90, 96],
  [97, 103],
  [104, 105],
  [106, 107],
  [108, 112],
  [113, 118],
  [119, 119],
  [119, 119],
  [120, 134],
  [135, 139],
  [140, 144],
  [145, 150],
];

export interface TehilimCycle {
  /** Jour du cycle : jour du mois hébraïque (1..30). */
  day: number;
  /** Numéros des psaumes du jour. */
  psalms: number[];
  entries: TextStudyJsonEntry[];
}

/** The catalog entries of these psalms, in the order given (unknown numbers left out). */
export function psalmEntries(psalms: number[]): TextStudyJsonEntry[] {
  return psalms.map((n) => psalmByNumber.get(n)).filter((e): e is TextStudyJsonEntry => Boolean(e));
}

function expand(ranges: [number, number][]): number[] {
  const psalms: number[] = [];
  for (const [from, to] of ranges) {
    for (let n = from; n <= to; n++) if (!psalms.includes(n)) psalms.push(n);
  }
  return psalms;
}

function toCycle(day: number, ranges: [number, number][]): TehilimCycle {
  const psalms = expand(ranges);
  return {
    day,
    psalms,
    entries: psalmEntries(psalms),
  };
}

/**
 * L'hiver de la Amida (« machiv haroua'h oumorid haguéchem ») : du 22 Tichri
 * au 14 Nissan inclus. Les bascules exactes se font à Moussaf de Chemini
 * Atséret et de Pessah, deux Yom Tov où le sidour de semaine ne se lit pas :
 * à la journée près, la règle est exacte pour tous les jours qu'il couvre.
 */
export function isWinterMention(hd: HDate): boolean {
  const year = hd.getFullYear();
  const start = new HDate(22, months.TISHREI, year).abs();
  const end = new HDate(14, months.NISAN, year).abs();
  const abs = hd.abs();
  return abs >= start && abs <= end;
}

/** Année civile bissextile (grégorienne). */
const isGregLeap = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/**
 * La demande de pluie (« barekh alénou », avec tal oumatar) : en Israël dès le
 * 7 'Hechvan, en diaspora depuis Arvit du 4 décembre (du 5 quand le février
 * suivant compte 29 jours). Le jour hébraïque bascule à la chkia : celui qui
 * commence le 4 décembre au soir porte la date civile du 5, la comparaison se
 * fait donc sur le 5 (ou le 6). Dans les deux calendriers, on la dit jusqu'au
 * 14 Nissan inclus, la veille de Pessah.
 */
export function isRainRequest(hd: HDate, il: boolean): boolean {
  const year = hd.getFullYear();
  const abs = hd.abs();
  const end = new HDate(14, months.NISAN, year).abs();
  if (abs > end) return false;
  return abs >= rainRequestStart(year, il);
}

/** Le jour (absolu) où la demande de pluie commence pour l'année hébraïque. */
function rainRequestStart(year: number, il: boolean): number {
  if (il) return new HDate(7, months.CHESHVAN, year).abs();
  // Décembre de l'année civile où cette année hébraïque a commencé.
  const civilYear = new HDate(1, months.TISHREI, year).greg().getFullYear();
  const startDay = isGregLeap(civilYear + 1) ? 6 : 5;
  return new HDate(new Date(civilYear, 11, startDay)).abs();
}

/**
 * Les variantes saisonnières de la 'Amida qui viennent de basculer : pendant
 * les trois premières semaines d'une mention (machiv haroua'h / morid hatal)
 * ou d'une demande (barekh 'alénou / barkhénou), le lecteur affiche le
 * passage à la couleur du thème plutôt qu'en couleur ordinaire, le temps que
 * le pli se prenne, c'est là qu'on se trompe.
 */
const RECENT_CHANGE_DAYS = 21;

export function recentSeasonalChanges(hd: HDate, il: boolean): Set<string> {
  const recent = new Set<string>();
  const abs = hd.abs();
  const year = hd.getFullYear();
  // L'été (mention et demande) commence le 15 Nissan ; pour les jours entre
  // Tichri et Nissan, celui de l'année hébraïque précédente.
  const summerStart = (() => {
    const nissan = new HDate(15, months.NISAN, year).abs();
    return abs >= nissan ? nissan : new HDate(15, months.NISAN, year - 1).abs();
  })();
  if (isWinterMention(hd)) {
    if (abs - new HDate(22, months.TISHREI, year).abs() < RECENT_CHANGE_DAYS) recent.add("hiver");
  } else if (abs - summerStart < RECENT_CHANGE_DAYS) {
    recent.add("ete");
  }
  if (isRainRequest(hd, il)) {
    if (abs - rainRequestStart(year, il) < RECENT_CHANGE_DAYS) recent.add("barekh-alenou");
  } else if (abs - summerStart < RECENT_CHANGE_DAYS) {
    recent.add("barkhenou");
  }
  return recent;
}

/**
 * Occasions du calendrier actives un jour hébraïque donné : les clés `when`
 * des blocs conditionnels des textes de tefila (public/texts/tefila/*),
 * qui ne s'affichent que le jour où leur ajout se dit, Retsé le Chabbat,
 * Yaalé véyavo à Roch Hodech et aux fêtes, Al hanissim à Hanouka et Pourim…
 *
 * `il` : calendrier d'Israël (un seul jour de Yom Tov) ou de diaspora.
 * `walledCity` : Jérusalem, où Pourim se fête le 15 Adar (isWalledCityPlace).
 */
/**
 * Le rang du jour dans le 'Omer (1 à 49), ou null hors de la période. Le
 * premier jour est le 16 Nissan, le dernier le 5 Sivan, veille de Chavouot ;
 * entre les deux le compte ne saute pas, quelle que soit la longueur des mois
 * (Nissan a toujours 30 jours, Iyar 29), d'où le calcul par différence de
 * jours absolus plutôt que par quantième.
 */
export function omerDay(hd: HDate): number | null {
  const premier = new HDate(16, months.NISAN, hd.getFullYear()).abs();
  const rang = hd.abs() - premier + 1;
  return rang >= 1 && rang <= 49 ? rang : null;
}

export function activeOccasions(hd: HDate, il: boolean, walledCity = false): Set<string> {
  const events = getHolidaysOnDate(hd, il) ?? [];
  const has = (mask: number) => events.some((ev) => (ev.getFlags() & mask) !== 0);
  // La fête elle-même, reconnue à son `basename` : « Pessah III (CH''M) » et
  // « Roch Hachana 5787 » se ramènent à « Pesach » et « Rosh Hashana ». Un
  // préfixe ne suffirait pas : « Rosh Hashana LaBehemot » (1 Eloul) et
  // « Pesach Sheni » (14 Iyar) sont des fêtes mineures, sans aucun ajout, et
  // commencent pourtant par le nom de la grande. Les veilles sont écartées :
  // le basename d'« Erev Pessah » est « Pesach », mais on n'y dit rien.
  const festival = (name: string) =>
    events.some((ev) => (ev.getFlags() & flags.EREV) === 0 && ev.basename() === name);
  const occ = new Set<string>();
  if (hd.getDay() === 6) occ.add("shabbat");
  if (has(flags.ROSH_CHODESH)) occ.add("rosh-chodesh");
  if (festival("Rosh Hashana")) occ.add("rosh-hashana");
  if (has(flags.CHAG)) occ.add("yom-tov");
  if (festival("Sukkot")) occ.add("sukkot");
  // Hanouka : hebcal pose « 1 Candle » sur la VEILLE (l'allumage du soir) ;
  // le premier jour porte « 2 Candles », le dernier « 8th Day ».
  const hanukkah = events.some((ev) => /^Chanukah: (?:[2-8] Candles|8th Day)/.test(ev.getDesc()));
  // Pourim : le 14 Adar, sauf dans une ville entourée d'une muraille depuis
  // Josué (Jérusalem), où il se fête le 15, Chouchan Pourim. Al hanissim, la
  // lecture de Vayavo Amalek et Migdol suivent le jour de la ville.
  const purim = events.some((ev) => ev.getDesc() === (walledCity ? "Shushan Purim" : "Purim"));
  if (hanukkah || purim) occ.add("nissim");
  // Le quantième de 'Hanouka : la Torah s'y lit un passage par jour, celui du
  // nassi correspondant. Les bougies comptent un cran de plus que le jour,
  // sauf le huitième que hebcal nomme autrement.
  if (hanukkah) {
    const bougies = events
      .map((ev) => /^Chanukah: ([2-8]) Candles/.exec(ev.getDesc()))
      .find((m) => m !== null);
    occ.add(bougies ? `hanouka-${Number(bougies[1]) - 1}` : "hanouka-8");
    // 'Hanouka tout court : le Kaddich qui suit le Hallel n'y est qu'un demi,
    // la lecture de la Torah venant juste après (à Roch Hodech, c'est le
    // Titkabal entier).
    occ.add("hanouka");
    // Roch Hodech Tévet, qui tombe dans 'Hanouka : la lecture de Roch Hodech
    // se fait en trois montées, et le nassi du jour en quatrième.
    if (occ.has("rosh-chodesh")) occ.add("rosh-chodesh-hanouka");
  }
  // Pourim nommé à part de `nissim` : le jeûne d'Esther partage le psaume du
  // jour de Pourim, mais pas sa lecture de la Torah ni Al hanissim.
  if (purim) occ.add("pourim");
  if (["Pesach", "Shavuot", "Sukkot", "Shmini Atzeret", "Simchat Torah"].some(festival))
    occ.add("moadim");
  // La fête nommée, pour les ajouts qui la citent (le Mé'ein chaloch dit
  // laquelle) : à Souccot déjà posée plus haut, ici ses trois sœurs.
  if (festival("Pesach")) occ.add("pesach");
  if (festival("Shavuot")) occ.add("shavuot");
  if (festival("Shmini Atzeret") || festival("Simchat Torah")) occ.add("shemini-atzeret");
  if (occ.has("rosh-chodesh") || has(flags.CHAG) || has(flags.CHOL_HAMOED)) occ.add("moed");
  // Le Hallel, et sa longueur. Il se dit à Roch Hodech, à 'Hanouka et à 'Hol
  // haMoed ; entier à 'Hanouka et à Souccot, abrégé à Roch Hodech et à 'Hol
  // haMoed de Pessah, où l'on saute « Lo lanou » et « Ahavti ». Roch Hodech
  // Tévet tombe dans 'Hanouka : c'est 'Hanouka qui l'emporte, et le Hallel s'y
  // dit entier.
  const holHamoed = has(flags.CHOL_HAMOED);
  // 'Hol haMoed, les jours intermédiaires : l'office y est celui de la
  // semaine, avec le Hallel, la lecture de la Torah du jour et le Moussaf de
  // la fête en plus. La clé nomme ces trois ajouts, qui n'ont pas d'autre
  // jour où se dire ; les fêtes qu'elle sert se nomment par ailleurs
  // (`sukkot`, `pesach`), pour le passage du Moussaf qui dit laquelle.
  if (holHamoed) occ.add("hol-hamoed");
  // Les jours où le sidour de semaine dit Moussaf (Roch 'Hodech, 'Hol
  // haMoed) : le Kaddich Titkabal passe d'Ouva letsion à la fin de Moussaf,
  // et un demi-Kaddich précède Moussaf. Une clé à part, que les versions
  // publiées ne connaissent pas : elles gardent l'ordre de semaine.
  if (occ.has("rosh-chodesh") || holHamoed) occ.add("moussaf");
  // Le loulav dans la Cha'harit de semaine : les jours de 'Hol haMoed de
  // Souccot, avant le Hallel, et pendant pour les na'anou'im. Pas le Chabbat,
  // où on ne porte pas les quatre espèces. Pas les jours de Yom Tov non plus,
  // bien qu'on les y prenne : ce sidour n'est pas l'office de Yom Tov, qui n'y
  // dit pas le Hallel, et les brahot n'y viendraient qu'orphelines. Ces
  // jours-là, c'est la page du livre Moadim qui les porte.
  if (occ.has("sukkot") && holHamoed && hd.getDay() !== 6) occ.add("loulav");
  // Le quantième de Souccot, du 15 au 21 Tichri : la lecture de la Torah de
  // 'Hol haMoed y prend les korbanot du jour (Bamidbar 29), comme celle de
  // 'Hanouka prend le nassi du jour. Il se compte sur la date, en Terre
  // d'Israël comme en diaspora : c'est la répartition des montées qui change
  // (voir ci-dessous), pas le jour.
  if (occ.has("sukkot") && hd.getMonth() === months.TISHREI) {
    const jour = hd.getDate() - 14;
    if (jour >= 1 && jour <= 7) occ.add(`souccot-${jour}`);
    // Le Chabbat de Souccot : on n'y fait pas le tour de la téva, et le livre
    // des Hochanot ouvre ce jour-là celles que le sidour imprime pour Tunis
    // plutôt que celles du quantième.
    if (hd.getDay() === 6) occ.add("chabbat-souccot");
  }
  // Terre d'Israël ou diaspora, selon le lieu des horaires. À 'Hol haMoed de
  // Souccot, la diaspora lit deux jours de korbanot, par doute sur la date ;
  // la Terre d'Israël lit celui du jour quatre fois. Deux clés plutôt qu'une
  // et sa négation : `when` n'en porte qu'une simple (voir
  // docs/compatibilite-textes.md).
  occ.add(il ? "eretz-israel" : "houts-laarets");
  if (occ.has("rosh-chodesh") || hanukkah || holHamoed) {
    occ.add("hallel");
    const entier = hanukkah || (holHamoed && festival("Sukkot"));
    occ.add(entier ? "hallel-complet" : "hallel-abrege");
    // Le Hallel abrégé (Roch Hodech, 'Hol haMoed de Pessah), hors d'Israël :
    // on a pris l'habitude de le bénir quand même, au début et à la fin, là
    // où l'usage d'Erets Israël le dit sans bénédiction. Le 'hazan seul dit
    // les bénédictions, l'assemblée répond amen. Une clé nouvelle pour du
    // contenu nouveau : les versions publiées n'en affichent rien, comme
    // avant.
    if (!entier && !il) occ.add("hallel-brakha-houts-laarets");
  }
  if (occ.has("shabbat") || occ.has("moed")) occ.add("shabbat-or-moed");
  // Les dix jours de pénitence : de Roch Hachana à Yom Kippour, 1 au 10 Tichri.
  // Ils déplient les encadrés des Sli'hot, qui restent lisibles le reste de
  // l'année (voir TextBlock.fold), et posent dans la 'Amida ce qui change ces
  // jours-là (Hamélekh hakadoch, Zokhrénou…).
  if (hd.getMonth() === months.TISHREI && hd.getDate() <= 10) occ.add("teshuva");
  // Hochana Rabba, 21 Tichri : le dernier jour de 'Hol haMoed Souccot, qui
  // reprend à Hodou le verset des dix jours de techouva.
  if (hd.getMonth() === months.TISHREI && hd.getDate() === 21) occ.add("hoshana-rabba");
  // La veille de Kippour, 9 Tichri : sa Min'ha n'est pas une Min'ha de
  // semaine. Le vidouy entre dans la 'Amida, après Sim chalom (on se confesse
  // avant le repas, de peur qu'un accident n'empêche ensuite de le faire), et
  // deux psaumes prennent la place du Lamnatséa'h. Le reste du jour ne change
  // pas : il est dans les dix jours de techouva, et sans tahanoun.
  if (hd.getMonth() === months.TISHREI && hd.getDate() === 9) occ.add("erev-kippour");
  // La sortie de Chabbat ou de Yom Tov : Ata 'honantanou entre dans la 'Amida
  // d'Arvit, la havdala de la prière. C'est le jour hébraïque qui commence à
  // la chkia qui le porte (voir tefilaHebrewDay) : la veille était Chabbat ou
  // Yom Tov, et ce soir ne l'est plus (sinon on ne prie pas l'office de
  // semaine, et le second jour de fête de diaspora n'a rien à séparer). Un
  // Yom Tov qui tombe un vendredi ne se sépare pas non plus : on entre dans
  // Chabbat, plus saint que lui, et il n'y a pas de havdala.
  const veille = hd.prev();
  const veilleKodech =
    veille.getDay() === 6 ||
    (getHolidaysOnDate(veille, il) ?? []).some(
      (ev) => (ev.getFlags() & flags.CHAG) !== 0 && (ev.getFlags() & flags.EREV) === 0,
    );
  if (veilleKodech && !has(flags.CHAG) && hd.getDay() !== 6) {
    occ.add("motsae");
    // La sortie d'un Yom Tov qui ne tombe pas un dimanche hébraïque. Les
    // fichiers disent la sortie de Chabbat sous « jour-0 », la clé que toutes
    // les versions publiées connaissent ; celle-ci nomme le reste, et elle
    // seule, pour qu'aucune version n'affiche les deux (voir
    // docs/compatibilite-textes.md).
    if (hd.getDay() !== 0) occ.add("motsae-yom-tov");
  }

  // --- Sidour de semaine ---------------------------------------------------
  // L'été et l'hiver de la Amida : la mention de la pluie (22 Tichri au
  // 14 Nissan) et sa demande (7 'Hechvan en Israël, début décembre en
  // diaspora). Deux paires de clés exclusives : chaque variante du texte
  // porte la sienne, seule celle du jour s'affiche.
  occ.add(isWinterMention(hd) ? "hiver" : "ete");
  occ.add(isRainRequest(hd, il) ? "barekh-alenou" : "barkhenou");
  // Le tahanoun, par office : il tombe à Roch Hodech, aux fêtes, tout
  // Nissan… et l'après-midi seulement la veille d'un jour où il tombe.
  // Rien le Chabbat : le sidour de semaine ne s'y lit pas.
  if (hd.getDay() !== 6) {
    const said = saidTachanun(hd, il);
    // Les jours sans tahanoun ne sautent pas le passage : à sa place se dit
    // « Yehi chem », et le demi-Kaddich suit dans les deux cas. Deux clés
    // exclusives, comme ete/hiver : le texte porte les deux, seule celle du
    // jour s'affiche.
    occ.add(said.shacharit ? "tahanoun" : "sans-tahanoun");
    occ.add(said.mincha ? "tahanoun-minha" : "sans-tahanoun-minha");
  }
  // La lecture de la Torah des lundis et jeudis ordinaires : le début de la
  // paracha de la semaine. Les jours à lecture propre (Roch Hodech, 'Hanouka,
  // Pourim, jeûnes publics, 'Hol haMoed, et les Yom Tov : Roch Hachana,
  // Kippour, Pessah, Chavou'ot, Souccot, Chemini Atseret) lisent leur
  // passage, pas celui-là.
  // Les jeûnes de coutume (BeHaB, Yom Kippour Katan) gardent la lecture
  // ordinaire : hebcal les marque pourtant comme jeûnes, on les écarte.
  // Un jeûne que dit toute l'assemblée. hebcal marque de la même façon des
  // jours qui n'en sont pas :
  // - les jeûnes de coutume, BeHaB et Yom Kippour Katan ;
  // - Ta'anit Bekhorot, la veille de Pessah, qui n'oblige que les
  //   premiers-nés (celui qui le tient trouve à Min'ha le passage
  //   d'acceptation d'un jeûne privé, qui se dit tous les jours) ;
  // - la veille de Tich'a beAv, où le jeûne ne commence qu'à la nuit ;
  // - Kippour, dont l'office n'est pas celui de ce sidour.
  const publicFast = events.some(
    (ev) =>
      (ev.getFlags() & (flags.MAJOR_FAST | flags.MINOR_FAST)) !== 0 &&
      (ev.getFlags() & flags.EREV) === 0 &&
      !/^(Ta'anit BeHaB|Yom Kippur Katan|Ta'anit Bechorot|Yom Kippur)/.test(ev.getDesc()),
  );
  // Un jeûne public : Birkat kohanim se dit alors aussi à Min'ha, ce qui
  // n'arrive aucun autre jour de l'année ; 'Anénou entre dans la 'Amida, et le
  // psaume 102 se dit à Min'ha.
  if (publicFast) occ.add("taanit");
  // Tich'a beAv : Na'hem entre dans la 'Amida de Min'ha, et sa conclusion
  // prend la place de « boné Yerouchalayim ». Paire exclusive, comme
  // tahanoun / sans-tahanoun : le fichier porte les deux conclusions, une
  // seule s'affiche.
  // Le jour même, non sa veille : hebcal donne le même basename aux deux, et
  // Na'hem ne se dit qu'à Min'ha du 9 Av.
  const tishaBeav = events.some(
    (ev) => ev.basename() === "Tish'a B'Av" && (ev.getFlags() & flags.EREV) === 0,
  );
  occ.add(tishaBeav ? "tisha-beav" : "sans-tisha-beav");
  // Les quatre jeûnes que le sidour accompagne de leurs sli'hot : Guedalia,
  // 10 Tévet, Esther, 17 Tamouz. Le matin, elles prennent la place du
  // tahanoun ordinaire (vidouy, nefilat apayim, et les supplications du
  // lundi et du jeudi, qu'elles contiennent). Tich'a beAv reste à part : il
  // a ses kinot, non ces sli'hot, et n'a pas de tahanoun du tout.
  const selihotTsom = publicFast && !tishaBeav;
  if (selihotTsom) occ.add("selihot-tsom");
  // Le tahanoun ordinaire, celui de tous les jours : le tahanoun se dit et
  // aucune sli'ha ne le remplace. Les supplications longues du lundi et du
  // jeudi l'accompagnent : elles tombent avec lui.
  if (occ.has("tahanoun") && !selihotTsom) {
    occ.add("tahanoun-ordinaire");
    if (hd.getDay() === 1 || hd.getDay() === 4) occ.add("tahanoun-lundi-jeudi");
  }

  // Les psaumes qui s'ajoutent au chir chel yom certains jours de l'année.
  // Ils ne prennent pas la place de celui du jour : l'usage séfarade dit les
  // deux, le psaume du jour d'abord, celui de la date ensuite (Yalkut Yossef).
  // Le psaume du jour, lui, garde sa clé `jour-N`, posée plus bas.
  // Les jeûnes se reportent au lendemain quand ils tombent un Chabbat : c'est
  // le jeûne lui-même qui décide, pas la date, d'où `publicFast` plutôt qu'un
  // quantième.
  const mois = hd.getMonth();
  const jeuneDe = (m: number) => publicFast && mois === m;
  if (hanukkah) occ.add("chir-hanouka");
  if (purim || jeuneDe(months.ADAR_I) || jeuneDe(months.ADAR_II)) occ.add("chir-pourim");
  // Le jeûne de Guedalia et le 10 Tévet. Kippour, jeûne de Tichri lui aussi,
  // est déjà hors de `publicFast` : il a son propre office.
  if (jeuneDe(months.TISHREI) || jeuneDe(months.TEVET)) occ.add("chir-tsom-tichri");
  if (jeuneDe(months.TAMUZ)) occ.add("chir-tsom-tamouz");
  // Le jeûne du jour, nommé : chacun des quatre a ses propres sli'hot, sa
  // propre nefilat apayim, et le jeûne de Guedalia sa haftara à Min'ha.
  if (selihotTsom) {
    if (mois === months.TISHREI) occ.add("tsom-guedalia");
    if (mois === months.TEVET) occ.add("tsom-tevet");
    if (mois === months.ADAR_I || mois === months.ADAR_II) occ.add("tsom-esther");
    if (mois === months.TAMUZ) occ.add("tsom-tamouz");
  }
  // La Min'ha d'un jeûne change quand le soir qui vient est Pourim ou
  // Chabbat : le jeûne d'Esther tenu la veille de Pourim (le 13 Adar, quand
  // il n'est pas avancé au jeudi), et le 10 Tévet tombé un vendredi. Ces
  // deux Min'ha n'ont pas de tahanoun, disent « Yehi Adonaï » plutôt que
  // « El erekh apayim » avant la Torah, et changent de psaumes. Les autres
  // Min'ha de ces quatre jeûnes sont « entières » : la supplique « Chema'
  // koli », le psaume 20 en rangeant le séfer, le psaume 102 après le
  // Kaddich. Tich'a beAv reste hors de cette clé : sa Min'ha ne dit que le
  // psaume 102, qui la nomme à part.
  const tsomEstherVeille = occ.has("tsom-esther") && hd.getDate() === 13;
  const tsomVendredi = publicFast && hd.getDay() === 5;
  if (tsomEstherVeille) occ.add("tsom-esther-veille");
  if (tsomVendredi) occ.add("tsom-vendredi");
  if (selihotTsom && !tsomEstherVeille && !tsomVendredi) occ.add("tsom-minha");
  if (mois === months.TISHREI && hd.getDate() === 11) occ.add("chir-lendemain-kippour");
  const ownReading =
    occ.has("rosh-chodesh") ||
    occ.has("nissim") ||
    publicFast ||
    has(flags.CHOL_HAMOED) ||
    has(flags.CHAG);
  if ((hd.getDay() === 1 || hd.getDay() === 4) && !ownReading) occ.add("torah-semaine");
  // Un séfer Torah est sorti à Cha'harit : lundi et jeudi, Chabbat, et les
  // jours à lecture propre. C'est la clé de ce qui accompagne son retour
  // (Yehalelou), quel que soit le passage lu.
  if (hd.getDay() === 1 || hd.getDay() === 4 || hd.getDay() === 6 || ownReading)
    occ.add("sefer-torah");
  // Le birkat hamazon dit מגדול les jours où l'on dit Moussaf (Chabbat, Roch
  // Hodech, fêtes et 'Hol haMoed) et à Pourim (pour sa séouda), מגדיל les
  // autres jours. Paire exclusive, comme ete/hiver : le texte porte les deux,
  // seule celle du jour s'affiche.
  occ.add(occ.has("shabbat-or-moed") || purim ? "migdol" : "magdil");
  // Le jour de la semaine (0 = dimanche) : la sortie de Chabbat à Arvit, la
  // veille de Chabbat à Min'ha.
  occ.add(`jour-${hd.getDay()}`);
  // Le Lamnatséa'h de Min'ha (psaume 67), entre le Kaddich Titkabal et
  // 'Alénou : tous les jours de semaine, sauf la veille de Chabbat où le
  // psaume 93 le remplace (bloc jour-5 du fichier). À 'Hol haMoed, le psaume
  // de la fête prend sa place (« ובחול המועד סוכות ופסח יש נוהגים לומר את
  // מזמור החג במקום למנצח ») : une clé à lui, que les versions publiées ne
  // connaissent pas. Elles gardent le Lamnatséa'h, que leur propre code pose
  // encore ; rien ne s'y dit deux fois (voir docs/compatibilite-textes.md).
  // La veille de Chabbat, il n'y a pas de Lamnatséa'h à remplacer : le
  // psaume 93 reste seul.
  if (hd.getDay() !== 5 && hd.getDay() !== 6) {
    occ.add(holHamoed ? "chir-moed-minha" : "lamnatseah-minha");
  }
  // Le compte du 'Omer, quarante-neuf soirs, de la deuxième nuit de Pessah au
  // 5 Sivan. Il se compte le soir : c'est donc le jour hébraïque d'Arvit,
  // celui de la nuit qui vient, qui donne le bon numéro (voir
  // tefilaHebrewDay).
  // hebcal compte lui aussi depuis le 16 Nissan, premier jour du 'Omer.
  const omer = omerDay(hd);
  if (omer !== null) {
    // Deux clés : la saison, pour la bénédiction et ce qui l'entoure, et le
    // rang du jour, pour le seul compte qui se dit ce soir-là.
    occ.add("omer");
    occ.add(`omer-${omer}`);
  }
  // Lédavid (psaume 27) : du 1er Eloul à Chemini 'Atséret (22 Tichri), selon
  // l'usage séfarade ; il se dit encore ce jour-là.
  if (hd.getMonth() === months.ELUL || (hd.getMonth() === months.TISHREI && hd.getDate() <= 22))
    occ.add("ledavid");
  return occ;
}

/**
 * Les psaumes d'un jour hébraïque donné. C'est la forme que suit le lecteur
 * (voir useTehilimDay), qui tient compte de la chkia : après le coucher du
 * soleil, le jour hébraïque, et donc les psaumes, sont déjà ceux du lendemain.
 */
export function getTehilimOfHebrewDay(hd: HDate): TehilimCycle {
  const day = hd.getDate();
  const ranges: [number, number][] = [TEHILIM_MONTHLY[day - 1]];
  // Mois de 29 jours : le 29 couvre aussi la part du 30.
  if (day === 29 && hd.daysInMonth() === 29) ranges.push(TEHILIM_MONTHLY[29]);
  return toCycle(day, ranges);
}

/** Les psaumes du jour du mois hébraïque, au jour civil de `date`. */
export function getTehilimOfDay(date: Date = new Date()): TehilimCycle {
  return getTehilimOfHebrewDay(new HDate(date));
}

/**
 * Cycle hebdomadaire des Tehilim : le livre en une semaine, du dimanche
 * (1 à 29) au Chabbat (120 à 150), selon la division d'usage.
 */
export const TEHILIM_WEEKLY: [number, number][] = [
  [1, 29],
  [30, 50],
  [51, 72],
  [73, 89],
  [90, 106],
  [107, 119],
  [120, 150],
];

/** Les psaumes du jour de la semaine (0 dimanche à 6 Chabbat) ; `day` vaut le jour de la semaine, de 1 à 7. */
export function getTehilimOfWeekday(weekday: number): TehilimCycle {
  const index = ((weekday % 7) + 7) % 7;
  return toCycle(index + 1, [TEHILIM_WEEKLY[index]]);
}

/** How the library can cut the book of Tehilim besides its five books. */
export type TehilimDivision = "month" | "week";

/**
 * Every day of a Tehilim cycle with its psalms, in order: the thirty days of
 * the month (the 29th without the 30th's share, which it takes only in a
 * month of 29 days), or the seven days of the week, Sunday first. The
 * library lists the book by these days.
 */
export function tehilimDivisionDays(division: TehilimDivision): TehilimCycle[] {
  const ranges = division === "month" ? TEHILIM_MONTHLY : TEHILIM_WEEKLY;
  return ranges.map((range, i) => toCycle(i + 1, [range]));
}

/**
 * Les psaumes d'un jour civil (pris à midi) pour un cycle de Tehilim de Mon
 * parcours : ceux du jour du mois hébraïque, ou ceux du jour de la semaine.
 */
export function tehilimOfCycle(cycle: "tehilim-month" | "tehilim-week", date: Date): TehilimCycle {
  return cycle === "tehilim-week"
    ? getTehilimOfWeekday(date.getDay())
    : getTehilimOfHebrewDay(new HDate(date));
}

/**
 * Le titre d'une paracha tel que l'affichent l'encart du Tanakh, la page du
 * chnei mikra et la lecture du jour : les noms de ses entrées (deux pour une
 * paracha double), séparés d'un point médian.
 */
export function parashaTitle(parasha: WeeklyParasha | null): string {
  return (parasha?.entries ?? []).map((e) => appendHebrewNumeral(e.name)).join(" · ");
}
