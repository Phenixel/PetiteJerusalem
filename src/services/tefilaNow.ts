import { placeDayAfter, type ZmanKey, type ZmanimPlace } from "./zmanimService";
import type { TefilaKey } from "./sidourService";
import { timesOf, zmanPlan } from "./tefilaZman";

/**
 * What of the tefila can be said now, part by part: the card of the times
 * page (TefilaNowCard.vue), asked for by a user in December 2026 (« savoir
 * d'un seul coup d'oeil quelle prière réciter selon le moment de la
 * journée »).
 *
 * Each part is a list of segments, in the order of the day. A segment is
 * `ideal` (the time the part is meant for) or `late` (still allowed, but
 * outside its preferred time, with a note that says why). The rules are the
 * ones the reader already states for each moment (textReading.zman, see
 * tefilaZman.ts), cut finer:
 *
 *  - Birkot ha-cha'har: from 'hatsot of the night before, for the whole day
 *    (until the chkia).
 *  - Psouké dezimra: from dawn, with the 'Amida they lead to: until the end
 *    of its time, then until 'hatsot, late.
 *  - The Chema and its blessings: from misheyakir until the end of the
 *    Chema (Vilna Gaon); after it, the Chema is still read with its
 *    blessings until the end of the 'Amida's time (Choul'han 'Aroukh,
 *    Ora'h 'Haïm 58:6), late. The Maguen Avraham's end is noted once past.
 *  - The 'Amida of Cha'harit: by preference from sunrise (netz) until the
 *    end of its time (Vilna Gaon); from misheyakir before sunrise, and
 *    until 'hatsot after its time, late (Ora'h 'Haïm 89:1). The Maguen
 *    Avraham's end is noted once past.
 *  - Min'ha: from min'ha guedola until the chkia.
 *  - Arvit: from the stars, by preference before 'hatsot of the night, then
 *    until dawn, late (the reader's plan, tefilaZman.arvitPlan).
 *
 * Which parts are shown follows the hour: Cha'harit's from 'hatsot of the
 * night until 'hatsot of the day, Min'ha from 'hatsot until the stars, Arvit
 * from the chkia until dawn. Two services can be shown at once (after
 * midnight, Arvit of the night and the coming Cha'harit).
 */

export type TefilaPart = "birkotHachahar" | "psoukeDezimra" | "shema" | "amida" | "minha" | "arvit";

/** Why a segment is late, named in zmanim.tefilaNow.notes. */
export type TefilaPartNote = "beforeNetz" | "afterTefila" | "shemaLate" | "afterHatsotLayla";

export interface TefilaPartSegment {
  start: Date;
  end: Date;
  level: "ideal" | "late";
  /** Why it is late, and the time the note names. */
  note?: TefilaPartNote;
  noteAt?: Date;
  /** The Maguen Avraham's end, earlier than `end`, noted once past. */
  mgaEnd?: Date;
}

export interface TefilaPartWindow {
  part: TefilaPart;
  tefila: TefilaKey;
  segments: TefilaPartSegment[];
}

export type TefilaPartState =
  | { kind: "before"; at: Date; note?: TefilaPartNote; noteAt?: Date }
  | {
      kind: "open";
      level: "ideal" | "late";
      until: Date;
      note?: TefilaPartNote | "mgaPassed";
      noteAt?: Date;
    }
  | { kind: "after"; since: Date };

/** A segment, where both of its times exist and it is not empty. */
function segment(
  start: Date | undefined | null,
  end: Date | undefined | null,
  level: "ideal" | "late",
  extra: Omit<TefilaPartSegment, "start" | "end" | "level"> = {},
): TefilaPartSegment[] {
  if (!start || !end || start.getTime() >= end.getTime()) return [];
  return [{ start, end, level, ...extra }];
}

const part = (
  name: TefilaPart,
  tefila: TefilaKey,
  segments: TefilaPartSegment[],
): TefilaPartWindow[] => (segments.length > 0 ? [{ part: name, tefila, segments }] : []);

/** A service on show: when it shows, and its parts. */
interface Shown {
  from: Date;
  until: Date;
  parts: TefilaPartWindow[];
}

/**
 * Cha'harit's parts for the morning that comes: today's before the chkia,
 * tomorrow's after it.
 */
function chaharit(place: ZmanimPlace, now: Date): Shown | null {
  const sunsetToday = timesOf(place, now).get("sunset");
  const morning =
    sunsetToday && now.getTime() >= sunsetToday.getTime() ? placeDayAfter(place, now, 1) : now;
  const m = timesOf(place, morning);
  const at = (key: ZmanKey) => m.get(key);
  // 'Hatsot of the night before this morning: the evening's list carries it.
  const hatsotLayla = timesOf(place, placeDayAfter(place, morning, -1)).get("chatzotNight");
  const from = hatsotLayla ?? at("alotHaShachar") ?? at("misheyakir") ?? at("sunrise");
  const until = at("chatzot");
  if (!from || !until) return null;

  const afterTefila = segment(at("sofZmanTfilla"), at("chatzot"), "late", {
    note: "afterTefila",
    noteAt: at("sofZmanTfilla"),
  });
  const parts = [
    ...part("birkotHachahar", "chaharit", segment(from, at("sunset"), "ideal")),
    ...part("psoukeDezimra", "chaharit", [
      ...segment(at("alotHaShachar"), at("sofZmanTfilla"), "ideal"),
      ...afterTefila,
    ]),
    ...part("shema", "chaharit", [
      ...segment(at("misheyakir"), at("sofZmanShma"), "ideal", {
        mgaEnd: at("sofZmanShmaMGA"),
      }),
      ...segment(at("sofZmanShma"), at("sofZmanTfilla"), "late", {
        note: "shemaLate",
        noteAt: at("sofZmanShma"),
      }),
    ]),
    ...part("amida", "chaharit", [
      ...segment(at("misheyakir"), at("sunrise"), "late", {
        note: "beforeNetz",
        noteAt: at("sunrise"),
      }),
      ...segment(at("sunrise"), at("sofZmanTfilla"), "ideal", {
        mgaEnd: at("sofZmanTfillaMGA"),
      }),
      ...afterTefila,
    ]),
  ];
  return { from, until, parts };
}

/** Min'ha of today, shown from 'hatsot until the stars. */
function minha(place: ZmanimPlace, now: Date): Shown | null {
  const t = timesOf(place, now);
  const from = t.get("chatzot");
  const until = t.get("tzeit") ?? t.get("sunset");
  if (!from || !until) return null;
  const parts = part("minha", "minha", segment(t.get("minchaGedola"), t.get("sunset"), "ideal"));
  return { from, until, parts };
}

/** Arvit of the night in progress or coming, shown from the chkia until dawn. */
function arvit(place: ZmanimPlace, now: Date): Shown | null {
  const plan = zmanPlan("arvit", place, now);
  if (!plan) return null;
  const segments = plan.preferred
    ? [
        ...segment(plan.start, plan.preferred, "ideal"),
        ...segment(plan.preferred, plan.end, "late", {
          note: "afterHatsotLayla",
          noteAt: plan.preferred,
        }),
      ]
    : segment(plan.start, plan.end, "ideal");
  return { from: plan.cycle.sunset, until: plan.end, parts: part("arvit", "arvit", segments) };
}

/**
 * The parts to show at `now`, at `place`, in the order of the day; empty
 * where no service is on show (or the sun gives no time).
 */
export function tefilaPartsNow(place: ZmanimPlace, now: Date = new Date()): TefilaPartWindow[] {
  const t = now.getTime();
  return [arvit(place, now), chaharit(place, now), minha(place, now)]
    .filter((shown): shown is Shown => shown !== null)
    .filter((shown) => shown.from.getTime() <= t && t < shown.until.getTime())
    .sort((a, b) => a.from.getTime() - b.from.getTime())
    .flatMap((shown) => shown.parts);
}

/** Where a part stands at `now`: not open yet, open (and how), or past. */
export function tefilaPartState(window: TefilaPartWindow, now: Date): TefilaPartState {
  const t = now.getTime();
  const first = window.segments[0];
  const last = window.segments[window.segments.length - 1];
  if (t < first.start.getTime()) {
    return first.level === "late"
      ? { kind: "before", at: first.start, note: first.note, noteAt: first.noteAt }
      : { kind: "before", at: first.start };
  }
  const current = window.segments.find((s) => t >= s.start.getTime() && t < s.end.getTime());
  if (!current) return { kind: "after", since: last.end };
  const state: TefilaPartState = { kind: "open", level: current.level, until: current.end };
  if (current.note) return { ...state, note: current.note, noteAt: current.noteAt };
  if (current.mgaEnd && t >= current.mgaEnd.getTime()) {
    return { ...state, note: "mgaPassed", noteAt: current.mgaEnd };
  }
  return state;
}
