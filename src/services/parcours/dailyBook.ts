import textStudiesJson from "../../datas/textStudies.json";
import type { TextStudiesJson, TextStudyJsonEntry } from "../../models/models";
import { texteOf } from "../chiourTexte";
import { tehilimOfCycle } from "../dailyCycles";
import { localDayFrom } from "../dateService";
import { isTehilimCycle } from "./model";
import type { CycleObjective, DayKey, Objective, TehilimCycleId, TextObjective } from "./model";
import type { Task } from "./schedule";

/**
 * The daily book: everything read again every day, in a single volume, a
 * single card and a single page (`/bibliotheque/lecture-du-jour`).
 *
 * It holds the daily texts (a psalm, a page one loves) and the psalms already
 * divided up (the Tehilim of the day of the month, of the day of the week).
 * Their psalms change every day, so the cycles stay objectives of their own
 * (the installed versions, the widgets and the evening reminder read the
 * month's one as `daily-tehilim`), but they are read here with the texts,
 * each psalm marked on its own, in sections: the texts one chose first, then
 * the psalms of each cycle, under its name. Mixed in the order of the book,
 * nothing said which psalms the day gave and which one had taken.
 *
 * A psalm both taken as a text and given by a cycle that day is two readings,
 * one in each section, each marked on its own: some read it twice. Once one
 * is read, the other says so (`doneElsewhere`, useDailyBook), and it is the
 * reader who marks it or reads it again. The last psalm of a cycle marked marks the
 * cycle's task; the psalms marked stay on the device for the day (what
 * Mon parcours keeps and syncs is the task, done or not).
 */

export type TehilimCycleObjective = CycleObjective & { cycle: TehilimCycleId };

export type DailyObjective = TextObjective | TehilimCycleObjective;

/** Is this objective read in the daily book? */
export const inDailyBook = (objective: Objective | undefined): objective is DailyObjective =>
  objective !== undefined &&
  (objective.kind === "text" || (objective.kind === "cycle" && isTehilimCycle(objective.cycle)));

/** One text of the day's reading, and the tasks it fulfills. */
export interface DailyReading {
  /** Stable over the day, one per reading: the daily text's task, or the psalm of the cycles. */
  key: string;
  entry: TextStudyJsonEntry;
  /** The daily text this reading is, for a text one chose. */
  textTask: Task | null;
  /** The Tehilim cycles that give it today, for a psalm of the day. */
  cycleTasks: Task[];
  /**
   * The section it is read in: `texts` for a text one chose, or the first
   * cycle that gives the psalm (the month's before the week's).
   */
  section: DailySectionId;
  /** The other section that reads it too, for a psalm both chosen and given by the day. */
  twin: DailySectionId | null;
}

/** A section of the daily book: a Tehilim cycle, or the texts one chose. */
export type DailySectionId = TehilimCycleId | "texts";

/** The Tehilim cycles in the order of the page: the month's psalms, then the week's. */
const CYCLE_ORDER: readonly TehilimCycleId[] = ["tehilim-month", "tehilim-week"];

/** The readings of one section, one after the other. */
export interface DailySection<R extends DailyReading = DailyReading> {
  id: DailySectionId;
  readings: R[];
}

/** The order of the catalog: Tehilim 1, 4, 8, then Michna, Talmud, Tanakh. */
const catalogRank = new Map<number, number>(
  (textStudiesJson as TextStudiesJson).textStudies.map((entry, i) => [Number(entry.id), i]),
);

export const rankOf = (textId: number): number => catalogRank.get(textId) ?? Infinity;

/** The psalms a Tehilim cycle gives on a day (noon, so that no time zone shifts it). */
export function cycleEntries(cycle: TehilimCycleId, day: DayKey): TextStudyJsonEntry[] {
  const date = localDayFrom(day) ?? new Date();
  date.setHours(12);
  return tehilimOfCycle(cycle, date).entries;
}

/** The texts of an objective of the daily book, on a day. */
export function dailyEntries(objective: DailyObjective, day: DayKey): TextStudyJsonEntry[] {
  if (objective.kind === "cycle") return cycleEntries(objective.cycle, day);
  const entry = texteOf(objective.textId);
  return entry ? [entry] : [];
}

const isPsalm = (entry: TextStudyJsonEntry): boolean => String(entry.type) === "Tehilim";

const byCatalog = (a: DailyReading, b: DailyReading): number =>
  rankOf(Number(a.entry.id)) - rankOf(Number(b.entry.id));

/**
 * The day's readings, from the day's tasks, in the order of the catalog: the
 * texts one chose, and the psalms of the cycles (a psalm the month and the
 * week both give is read once, for both). The page lays them out in sections
 * (dailySections).
 */
export function dailyReadings(
  tasks: readonly Task[],
  objectives: Record<string, Objective>,
  day: DayKey,
): DailyReading[] {
  const texts = new Map<string, DailyReading>();
  const psalms = new Map<string, DailyReading>();
  for (const task of tasks) {
    const objective = objectives[task.objectiveId];
    if (!inDailyBook(objective)) continue;
    for (const entry of dailyEntries(objective, day)) {
      const id = String(entry.id);
      if (objective.kind === "text") {
        texts.set(id, {
          key: task.id,
          entry,
          textTask: task,
          cycleTasks: [],
          section: "texts",
          twin: null,
        });
        continue;
      }
      const held = psalms.get(id);
      const sections = held ? [held.section, objective.cycle] : [objective.cycle];
      psalms.set(id, {
        key: `psalm:${id}`,
        entry,
        textTask: null,
        cycleTasks: [...(held?.cycleTasks ?? []), task],
        section: CYCLE_ORDER.find((cycle) => sections.includes(cycle)) ?? objective.cycle,
        twin: null,
      });
    }
  }
  return [
    ...[...texts].map(([id, text]) => ({ ...text, twin: psalms.get(id)?.section ?? null })),
    ...[...psalms].map(([id, psalm]) => ({ ...psalm, twin: texts.get(id)?.section ?? null })),
  ].sort(byCatalog);
}

/**
 * The day's readings in their sections: the texts one chose, then the psalms
 * of each Tehilim cycle, each in the order of the catalog.
 *
 * Among one's texts the psalms stay together, and close the section when the
 * psalms of a cycle follow: every psalm of the page is then in a row, for the
 * Yehi ratson said once before and after them.
 */
export function dailySections<R extends DailyReading>(readings: readonly R[]): DailySection<R>[] {
  const psalmsLast = readings.some((reading) => reading.cycleTasks.length > 0);
  const inOrder = [...readings].sort(byCatalog);
  const texts = inOrder.filter((reading) => reading.section === "texts");
  const psalms = texts.filter((reading) => isPsalm(reading.entry));
  const others = texts.filter((reading) => !isPsalm(reading.entry));
  const sections: DailySection<R>[] = [
    { id: "texts", readings: psalmsLast ? [...others, ...psalms] : [...psalms, ...others] },
    ...CYCLE_ORDER.map((id) => ({
      id,
      readings: inOrder.filter((reading) => reading.section === id),
    })),
  ];
  return sections.filter((section) => section.readings.length > 0);
}

/**
 * The psalms of a cycle counted as read today (catalog ids): every one once
 * its task is done. Every one ticked while the task is not done means the
 * task was unmarked elsewhere (the home card): none then.
 */
export function psalmsRead(
  ticked: readonly number[],
  all: readonly number[],
  taskDone: boolean,
): number[] {
  if (taskDone) return [...all];
  const kept = ticked.filter((psalm) => all.includes(psalm));
  return all.length > 0 && all.every((psalm) => kept.includes(psalm)) ? [] : kept;
}

/** The psalms ticked after marking one read (or not), and whether the cycle's task is then done. */
export function markPsalm(
  ticked: readonly number[],
  psalm: number,
  all: readonly number[],
  taskDone: boolean,
  read: boolean,
): { read: number[]; taskDone: boolean } {
  const base = psalmsRead(ticked, all, taskDone);
  const next = read
    ? base.includes(psalm)
      ? base
      : [...base, psalm]
    : base.filter((one) => one !== psalm);
  return { read: next, taskDone: all.length > 0 && all.every((one) => next.includes(one)) };
}
