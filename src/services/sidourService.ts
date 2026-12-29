import type { HDate } from "@hebcal/core";
import { catalogTexts } from "./catalog";
import type { TextStudyJsonEntry } from "../models/models";
import { corpusOf, slugOf, latinName, hubPath } from "../content/etudeTexts";
import { activeOccasions, type WeeklyParasha } from "./dailyCycles";
import type { Rubric, TextBlock, TextContent, TextParagraph } from "./textService";
import torahWeekdayJson from "../datas/torahWeekday.json";
import { dawnOf, nightEndOf } from "./nightBounds";
import {
  computeZmanim,
  hebrewDateFor,
  hebrewDayOf,
  isIsraelPlace,
  isWalledCityPlace,
  placeDayAfter,
  type ZmanKey,
  type ZmanimPlace,
} from "./zmanimService";

/**
 * Le sidour de semaine : ce qui relie ses trois offices entre eux et au reste
 * de l'application. Les textes eux-mêmes vivent dans
 * public/texts/tefila/{chaharit,minha,arvit}.json (voir
 * scripts/build-sidour.mjs) ; ici vivent la lecture de la Torah de la semaine
 * (elle change chaque semaine, le fichier ne peut pas la porter),
 * l'enchaînement de Min'ha vers Arvit, et la plage horaire de l'office en
 * cours (le raccourci de l'accueil).
 */

export type TefilaKey = "chaharit" | "minha" | "arvit";

/** L'office du sidour que porte une entrée du catalogue, null sinon. */
export function tefilaOf(entry: TextStudyJsonEntry | null): TefilaKey | null {
  if (!entry || corpusOf(entry) !== "sidour") return null;
  const slug = slugOf(entry);
  return slug === "chaharit" || slug === "minha" || slug === "arvit" ? slug : null;
}

/**
 * L'office qui suit, quand l'enchaînement est naturel : à la fin de Min'ha,
 * Arvit (on les prie souvent l'une après l'autre, autour de la chkia). Pas de
 * lien entre Cha'harit et le reste : la journée les sépare.
 */
const NEXT_TEFILA: Partial<Record<TefilaKey, TefilaKey>> = { minha: "arvit" };

export function nextTefilaEntry(entry: TextStudyJsonEntry | null): TextStudyJsonEntry | null {
  const tefila = tefilaOf(entry);
  const next = tefila ? NEXT_TEFILA[tefila] : undefined;
  if (!next) return null;
  return catalogTexts.find((e) => corpusOf(e) === "sidour" && slugOf(e) === next) ?? null;
}

/**
 * Le jour hébraïque dont un texte de tefila affiche les occasions (tahanoun,
 * psaume du jour, Yaalé véyavo…), LA règle qui départage date civile et date
 * hébraïque dans le lecteur.
 *
 * Cha'harit et Min'ha sont des offices de la journée : leurs occasions sont
 * celles de la journée civile, sans bascule à la chkia. Le jeudi soir, Min'ha
 * reste celle du jeudi (avec ses supplications et son psaume) ; celle du
 * vendredi ne s'affiche qu'à partir de minuit.
 *
 * Ce qui n'est pas un office du sidour (brahot, Sli'hot…) suit le jour
 * hébraïque qui commence à la chkia : Retsé au birkat hamazon du vendredi
 * soir, mais pas à celui du vendredi midi.
 *
 * Arvit est l'office d'une nuit, et pas toujours de celle qui court : ouverte
 * dans la journée, avant la chkia, c'est l'Arvit du soir qui vient que l'on
 * prépare ou que l'on prie tôt, pas celle de la nuit passée. Elle prend donc
 * le jour hébraïque du lendemain dès l'aube : le lundi à 19 h, pas d'Ata
 * 'honantanou pour une sortie de fête qui était la veille, et le compte du
 * 'Omer est celui de ce soir. Avant l'aube, c'est encore la nuit en cours,
 * dont l'Arvit se dit jusque-là (la règle de la nuit : services/nightBounds).
 * Test : src/__tests__/sidourWindow.test.ts, « Arvit ouverte dans la
 * journée ».
 */
export function tefilaHebrewDay(
  place: ZmanimPlace,
  tefila: TefilaKey | null,
  now: Date = new Date(),
): HDate {
  if (tefila === "chaharit" || tefila === "minha") return hebrewDayOf(place, now);
  if (tefila !== "arvit") return hebrewDateFor(place, now, now);
  const dawn = dawnOf(place, now);
  // Sans aube ni lever du soleil (les nuits blanches du Grand Nord), la
  // bascule à la chkia, faute de mieux.
  if (!dawn) return hebrewDateFor(place, now, now);
  const today = hebrewDayOf(place, now);
  return now.getTime() >= dawn.getTime() ? today.next() : today;
}

/** The occasions of a Hebrew day where one is: Israel or not, a walled city or not. */
export function occasionsOf(place: ZmanimPlace, hd: HDate): Set<string> {
  return activeOccasions(hd, isIsraelPlace(place), isWalledCityPlace(place));
}

// ---- Lecture de la Torah de la semaine (lundi et jeudi) -------------------

/** Le nom hébreu d'une entrée : « ברכות (Berakhot) » → « ברכות ». */
const hebrewName = (entry: TextStudyJsonEntry): string =>
  entry.name.replace(/\s*\([^)]*\)\s*$/, "").trim();

/** Les trois montées de la semaine, dans l'ordre où on les appelle. */
const ALIYOT_SEMAINE: Rubric[] = [
  { fr: "Cohen", en: "Kohen", he: "כהן" },
  { fr: "Lévi", en: "Levi", he: "לוי" },
  { fr: "Israël", en: "Yisrael", he: "ישראל" },
];

/**
 * Découpage de la lecture du lundi et du jeudi, paracha par paracha : le
 * nombre de versets de chacune de ses trois montées (voir
 * scripts/generate-torah-weekday.mjs, qui le tient de @hebcal/leyning).
 * Indexé par le nom hebcal de la paracha, celui que porte WeeklyParasha.names.
 */
const TORAH_SEMAINE = torahWeekdayJson as Record<string, { n: number; from: string; to: string }[]>;

/**
 * Fills the `torahWeekly` marker of Cha'harit with the week's Torah reading:
 * on Monday and Thursday morning, the beginning of the coming Chabbat's
 * parasha is read in three aliyot (Cohen, Levi, Yisrael). That beginning is
 * not the first aliyah of Chabbat: it stops where its own division stops it,
 * and the three weekday aliyot have their own limits inside it.
 *
 * The verses follow each other from the first one of the parasha, so the
 * division reads as numbers of verses. Without a known division (a parasha
 * missing from the table), the first aliyah of Chabbat stands in.
 *
 * The reading is one block with no heading of its own: the "Lecture de la
 * Torah" block above it is its title, and each aliyah opens on a rubric
 * ("Cohen :"), as on a fast day. The owner asked for it in December 2026:
 * one heading for the reading, the aliyot as plain text, the same way on
 * every day it is read, rather than one entry per aliyah in the reading menu.
 *
 * Pure function: returns a new TextContent, offsets and section lines
 * recomputed (bookmarks and transliteration reason by line index). Without a
 * marker, or with no aliyah to read, the content comes back unchanged.
 */
export function injectWeeklyTorah(
  content: TextContent,
  parasha: WeeklyParasha,
  parashaContent: TextContent,
): TextContent {
  const section = content.sections[0];
  const markerIndex = section?.blocks?.findIndex((b) => b.torahWeekly) ?? -1;
  if (!section?.blocks || markerIndex < 0) return content;

  const parashaEntry = parasha.entries[0];
  const parashaSection = parashaContent.sections[0];
  const verses = parashaSection?.he ?? [];
  const decoupage = TORAH_SEMAINE[parasha.names[0] ?? ""];
  // Lengths of the three aliyot, kept within what the parasha file really
  // carries; without a table, the first aliyah of Chabbat stands in.
  const longueurs = decoupage
    ? decoupage.map((aliyah) => aliyah.n)
    : [parashaSection?.blocks?.[0]?.lines.length ?? Math.min(verses.length, 20)];
  if (!parashaEntry || verses.length === 0) return content;

  const name = latinName(parashaEntry);
  const nameHe = hebrewName(parashaEntry);
  const marker = section.blocks[markerIndex];
  const lines: string[] = [];
  const paragraphs: TextParagraph[] = [];
  let lu = 0;
  longueurs.forEach((longueur, i) => {
    const slice = verses.slice(lu, lu + longueur);
    lu += longueur;
    if (slice.length === 0) return;
    const montee = decoupage ? ALIYOT_SEMAINE[i] : null;
    // The parasha's name opens the first rubric only: the others name the
    // one called up, as on a fast day.
    const rubric: Rubric = montee
      ? i === 0
        ? {
            fr: `Parachat ${name}. ${montee.fr}\u00a0:`,
            en: `Parashat ${name}. ${montee.en}:`,
            he: `פרשת ${nameHe}. ${montee.he}:`,
          }
        : { fr: `${montee.fr}\u00a0:`, en: `${montee.en}:`, he: `${montee.he}:` }
      : {
          fr: `Parachat ${name}, 1re montée\u00a0:`,
          en: `Parashat ${name}, first aliyah:`,
          he: `פרשת ${nameHe}, עליית ראשון:`,
        };
    slice.forEach((text, j) => {
      lines.push(text);
      paragraphs.push(
        j === 0
          ? { rubric, runs: [{ kind: "he", text }] }
          : { runs: [{ kind: "he", text }], tight: true },
      );
    });
  });
  if (lines.length === 0) return content;

  const reading: TextBlock = {
    label: "",
    lines,
    offset: 0, // recomputed below
    paragraphs,
  };
  if (marker.when) reading.when = marker.when;
  if (marker.unless) reading.unless = marker.unless;
  if (marker.plain) reading.plain = true;

  const blocks = [...section.blocks];
  blocks.splice(markerIndex, 1, reading);
  let offset = 0;
  const rebuilt = blocks.map((b) => {
    const copy: TextBlock = { ...b, offset };
    offset += b.lines.length;
    return copy;
  });
  const newSection = { ...section, blocks: rebuilt, he: rebuilt.flatMap((b) => b.lines) };
  return { ...content, sections: [newSection, ...content.sections.slice(1)] };
}

// ---- La plage horaire de l'office en cours --------------------------------

export interface TefilaWindow {
  tefila: TefilaKey;
  start: Date;
  end: Date;
}

/**
 * Bornes de chaque office, en clés d'horaires (voir computeZmanim) :
 * Cha'harit de misheyakir à 'hatsot, Min'ha de min'ha guedola à la chkia,
 * Arvit de la sortie des étoiles à l'aube (`dawn`, voir services/nightBounds) :
 * tout le temps où l'on peut encore la dire, pour la proposer jusque-là ; la
 * préférence pour avant 'hatsot de la nuit est dite dans le lecteur.
 */
const TEFILA_BOUNDS: [TefilaKey, ZmanKey, ZmanKey | "dawn"][] = [
  ["chaharit", "misheyakir", "chatzot"],
  ["minha", "minchaGedola", "sunset"],
  ["arvit", "tzeit", "dawn"],
];

/** Les plages des trois offices d'un jour civil (Mon parcours dit « jusqu'à », « à partir de »). */
export function tefilaWindowsOfDay(place: ZmanimPlace, day: Date): TefilaWindow[] {
  const times = new Map(computeZmanim(place, day).map((z) => [z.key, z.date]));
  const windows: TefilaWindow[] = [];
  for (const [tefila, startKey, endKey] of TEFILA_BOUNDS) {
    const start = times.get(startKey);
    const end = endKey === "dawn" ? nightEndOf(place, day) : times.get(endKey);
    if (start && end && start.getTime() < end.getTime()) windows.push({ tefila, start, end });
  }
  return windows;
}

/**
 * L'office dont c'est la plage horaire, ou null entre deux. Après minuit,
 * l'Arvit de la nuit en cours se lit sur les horaires de la veille : elle
 * s'est ouverte la veille au soir et court jusqu'à l'aube.
 */
export function currentTefilaWindow(
  place: ZmanimPlace,
  now: Date = new Date(),
): TefilaWindow | null {
  const t = now.getTime();
  const inWindow = (w: TefilaWindow) => t >= w.start.getTime() && t < w.end.getTime();
  const today = tefilaWindowsOfDay(place, now).find(inWindow);
  if (today) return today;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  return (
    tefilaWindowsOfDay(place, yesterday)
      .filter((w) => w.tefila === "arvit")
      .find(inWindow) ?? null
  );
}

/**
 * L'office dont la plage s'ouvre ensuite, quand on est entre deux : de
 * 'hatsot à min'ha guedola, de la chkia à la sortie des étoiles, et de
 * l'aube à misheyakir. La page du Sidour l'annonce plutôt que de
 * ne rien proposer.
 */
export function nextTefilaWindow(place: ZmanimPlace, now: Date = new Date()): TefilaWindow | null {
  const t = now.getTime();
  for (const offset of [0, 1]) {
    const next = tefilaWindowsOfDay(place, placeDayAfter(place, now, offset)).find(
      (w) => w.start.getTime() > t,
    );
    if (next) return next;
  }
  return null;
}

/** Le chemin de lecture d'un office ("/bibliotheque/sidour/minha"). */
export function tefilaPath(tefila: TefilaKey): string | null {
  const entry = catalogTexts.find((e) => corpusOf(e) === "sidour" && slugOf(e) === tefila);
  return entry ? hubPath(entry) : null;
}
