import { placeDayAfter, type ZmanKey, type ZmanimPlace } from "./zmanimService";
import type { TefilaKey } from "./sidourService";
import { timesOf, zmanPlan } from "./tefilaZman";

/**
 * What of the tefila can be said at each hour, part by part: the dial of the
 * whole day on the times page (TefilaDay.vue, ZmanDayRing.vue), asked for by a user in December 2026 (« savoir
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
 * On the times page, a pill names the service of the moment (like the
 * reader's, see TefilaDay.vue); it opens the dial of the whole day with
 * these parts on it, and their list.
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

/**
 * Cha'harit's parts for the morning that comes: today's before the chkia,
 * tomorrow's after it.
 */
function chaharit(place: ZmanimPlace, now: Date): TefilaPartWindow[] {
  const sunsetToday = timesOf(place, now).get("sunset");
  const morning =
    sunsetToday && now.getTime() >= sunsetToday.getTime() ? placeDayAfter(place, now, 1) : now;
  const m = timesOf(place, morning);
  const at = (key: ZmanKey) => m.get(key);
  // 'Hatsot of the night before this morning: the evening's list carries it.
  const hatsotLayla = timesOf(place, placeDayAfter(place, morning, -1)).get("chatzotNight");
  const from = hatsotLayla ?? at("alotHaShachar") ?? at("misheyakir") ?? at("sunrise");

  const afterTefila = segment(at("sofZmanTfilla"), at("chatzot"), "late", {
    note: "afterTefila",
    noteAt: at("sofZmanTfilla"),
  });
  return [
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
}

/** Min'ha of today. */
function minha(place: ZmanimPlace, now: Date): TefilaPartWindow[] {
  const t = timesOf(place, now);
  return part("minha", "minha", segment(t.get("minchaGedola"), t.get("sunset"), "ideal"));
}

/** Arvit of the night in progress or coming. */
function arvit(place: ZmanimPlace, now: Date): TefilaPartWindow[] {
  const plan = zmanPlan("arvit", place, now);
  if (!plan) return [];
  const segments = plan.preferred
    ? [
        ...segment(plan.start, plan.preferred, "ideal"),
        ...segment(plan.preferred, plan.end, "late", {
          note: "afterHatsotLayla",
          noteAt: plan.preferred,
        }),
      ]
    : segment(plan.start, plan.end, "ideal");
  return part("arvit", "arvit", segments);
}

/**
 * Every part of the day around `now`, shown or not, in the order of their
 * opening: the dial of the whole day (ZmanDayRing.vue) and the list under
 * it. The morning is the coming one after the chkia, Arvit the night in
 * progress or the coming one, Min'ha today's.
 */
export function tefilaDayParts(place: ZmanimPlace, now: Date = new Date()): TefilaPartWindow[] {
  return [...arvit(place, now), ...chaharit(place, now), ...minha(place, now)].sort(
    (a, b) => a.segments[0].start.getTime() - b.segments[0].start.getTime(),
  );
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
