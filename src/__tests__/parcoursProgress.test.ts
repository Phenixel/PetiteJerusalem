import { describe, expect, it } from "vitest";
import {
  programProgress,
  restoreProgramProgress,
  setProgramPosition,
  setTaskDone,
} from "../services/parcours/actions";
import { addDays, weekdayOf } from "../services/parcours/days";
import type { DayLog, ParcoursData, ProgramObjective } from "../services/parcours/model";
import { programPlan } from "../services/parcours/plan";
import { tasksForDay, scheduleContext } from "../services/parcours/schedule";

/**
 * « Ce qui est lu » (ProgramUnitsSheet.vue, actions.setProgramPosition): the
 * list of a program's units, to tick or untick. The owner noticed that a
 * portion swiped right by mistake could not be undone (December 2026).
 *
 * What is held here: a program is read in order, so a tick moves its
 * position; forward it is declared read without a day (as « Déjà fait »),
 * backward the most recent days give back first, so today's swipe is the
 * first undone; and an undo puts everything back as it was.
 */

const chabbat = (day: string) => weekdayOf(day) === 6;
// Sunday 11 October 2026.
const START = "2026-10-11";
const NOW = 1_000;

function program(overrides: Partial<ProgramObjective> = {}): ProgramObjective {
  return {
    id: "moed",
    kind: "program",
    corpus: "michna",
    parts: ["seder:moed"],
    texts: [],
    total: 10,
    rhythm: "daily",
    since: START,
    end: addDays(START, 9),
    base: { day: START, position: 0 },
    moment: "evening",
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function parcours(units: Record<string, number>, credit?: number): ParcoursData {
  const days: Record<string, DayLog> = {};
  for (const [day, n] of Object.entries(units)) days[day] = { done: [], units: { moed: n }, at: 1 };
  const p = program(credit ? { credit } : {});
  return { v: 1, objectives: { moed: p }, days };
}

const position = (data: ParcoursData, day = addDays(START, 5)): number =>
  programPlan(data.objectives.moed as ProgramObjective, data.days, chabbat).positionAt(day);

describe("ticking what is read, unit by unit", () => {
  it("ticks forward without a day, as « Déjà fait »", () => {
    const before = parcours({ [START]: 1, [addDays(START, 1)]: 1 });
    const after = setProgramPosition(before, "moed", 6, NOW);
    expect(position(after)).toBe(6);
    expect((after.objectives.moed as ProgramObjective).credit).toBe(4);
    // The days are untouched: nothing lights a stone that was not read that day.
    expect(after.days).toEqual(before.days);
  });

  it("unticks from the most recent day first, then the credit", () => {
    const before = parcours({ [START]: 2, [addDays(START, 1)]: 3 }, 2);
    expect(position(before)).toBe(7);
    const back = setProgramPosition(before, "moed", 3, NOW);
    expect(position(back)).toBe(3);
    // The last day gave its 3, the first 1 of its 2; the credit stays.
    expect(back.days[addDays(START, 1)].units).toEqual({});
    expect(back.days[START].units).toEqual({ moed: 1 });
    expect((back.objectives.moed as ProgramObjective).credit).toBe(2);
    // Back to nothing: the credit goes too, with no empty field left.
    const none = setProgramPosition(before, "moed", 0, NOW);
    expect(position(none)).toBe(0);
    expect("credit" in none.objectives.moed).toBe(false);
  });

  it("undoes a portion swiped by mistake today", () => {
    const today = addDays(START, 2);
    const yesterday = parcours({ [START]: 1, [addDays(START, 1)]: 1 });
    const data = { ...yesterday, objectives: { moed: program() } };
    const ctx = scheduleContext(data, chabbat, () => 7);
    const [task] = tasksForDay(data, today, ctx);
    const swiped = setTaskDone(data, task, today, true, NOW);
    expect(position(swiped, today)).toBe(3);
    const undone = setProgramPosition(swiped, "moed", 2, NOW + 1);
    expect(position(undone, today)).toBe(2);
    expect(undone.days[today].units?.moed).toBeUndefined();
    // Today's portion is to read again, from where it was.
    const plan = programPlan(undone.objectives.moed as ProgramObjective, undone.days, chabbat);
    expect(plan.state(today)).toMatchObject({ from: 2, done: 0, complete: false });
  });

  it("stays put on a tick that changes nothing, and stops at the end", () => {
    const data = parcours({ [START]: 4 });
    expect(setProgramPosition(data, "moed", 4, NOW)).toBe(data);
    expect(position(setProgramPosition(data, "moed", 99, NOW))).toBe(10);
    // Read past the end: ticking the last unit again changes nothing.
    const over = parcours({ [START]: 12 });
    expect(setProgramPosition(over, "moed", 10, NOW)).toBe(over);
  });

  it("puts everything back as it was on undo", () => {
    const before = parcours({ [START]: 2, [addDays(START, 1)]: 3 }, 1);
    const saved = programProgress(before, "moed");
    const changed = setProgramPosition(before, "moed", 1, NOW);
    const restored = restoreProgramProgress(changed, "moed", saved, NOW + 1);
    expect(programProgress(restored, "moed")).toEqual(saved);
    expect(position(restored)).toBe(6);
    // Forward then back, too.
    const ahead = setProgramPosition(before, "moed", 9, NOW);
    expect(programProgress(restoreProgramProgress(ahead, "moed", saved, NOW), "moed")).toEqual(
      saved,
    );
  });

  it("dates what it writes, so that the change wins on another device", () => {
    const back = setProgramPosition(parcours({ [START]: 3 }, 2), "moed", 1, NOW);
    expect(back.days[START].at).toBe(NOW);
    expect(back.objectives.moed.updatedAt).toBe(NOW);
  });
});
