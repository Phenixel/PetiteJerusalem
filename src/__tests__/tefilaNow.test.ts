// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PLACE,
  placeDayAfter,
  type ZmanKey,
  type ZmanimPlace,
} from "../services/zmanimService";
import { timesOf } from "../services/tefilaZman";
import { tefilaPartState, tefilaPartsNow, type TefilaPart } from "../services/tefilaNow";

/**
 * The card « La tefila maintenant » of the times page (TefilaNowCard.vue):
 * which parts of the prayer it shows at each hour, and where each one
 * stands. The instants are taken between the landmarks of the day in Paris
 * (the default place) rather than written in minutes, so the test follows
 * the times when the opinion or the engine moves them.
 */

/** Wednesday 30 December 2026, a winter day in Paris. */
const DAY = new Date("2026-12-30T12:00:00+01:00");
const times = timesOf(DEFAULT_PLACE, DAY);
const zman = (key: ZmanKey): Date => {
  const date = times.get(key);
  if (!date) throw new Error(`no ${key} on the test day`);
  return date;
};
/** The middle of two landmarks. */
const between = (a: ZmanKey, b: ZmanKey): Date =>
  new Date((zman(a).getTime() + zman(b).getTime()) / 2);

const parts = (now: Date, place: ZmanimPlace = DEFAULT_PLACE) =>
  tefilaPartsNow(place, now).map((w) => w.part);

const stateOf = (part: TefilaPart, now: Date) => {
  const window = tefilaPartsNow(DEFAULT_PLACE, now).find((w) => w.part === part);
  if (!window) throw new Error(`${part} not shown`);
  return tefilaPartState(window, now);
};

const CHAHARIT: TefilaPart[] = ["birkotHachahar", "psoukeDezimra", "shema", "amida"];

describe("la tefila maintenant", () => {
  it("before dawn: Arvit of the night, then the coming Cha'harit, part by part", () => {
    const now = between("chatzotNightDawn", "alotHaShachar");
    expect(parts(now)).toEqual(["arvit", ...CHAHARIT]);
    // Arvit is still said until dawn, past 'hatsot of the night.
    expect(stateOf("arvit", now)).toEqual({
      kind: "open",
      level: "late",
      until: zman("alotHaShachar"),
      note: "afterHatsotLayla",
      noteAt: zman("chatzotNightDawn"),
    });
    expect(stateOf("birkotHachahar", now)).toEqual({
      kind: "open",
      level: "ideal",
      until: zman("sunset"),
    });
    expect(stateOf("psoukeDezimra", now)).toEqual({ kind: "before", at: zman("alotHaShachar") });
    expect(stateOf("shema", now)).toEqual({ kind: "before", at: zman("misheyakir") });
    // The 'Amida opens at misheyakir, and says it is better from sunrise.
    expect(stateOf("amida", now)).toEqual({
      kind: "before",
      at: zman("misheyakir"),
      note: "beforeNetz",
      noteAt: zman("sunrise"),
    });
  });

  it("between misheyakir and sunrise: the Chema, and the 'Amida only by default", () => {
    const now = between("misheyakir", "sunrise");
    expect(parts(now)).toEqual(CHAHARIT);
    expect(stateOf("shema", now)).toEqual({
      kind: "open",
      level: "ideal",
      until: zman("sofZmanShma"),
    });
    expect(stateOf("amida", now)).toMatchObject({
      kind: "open",
      level: "late",
      until: zman("sunrise"),
      note: "beforeNetz",
    });
  });

  it("after sunrise: the 'Amida in its time, until the end of the fourth hour", () => {
    const now = new Date(zman("sunrise").getTime() + 60_000);
    expect(stateOf("amida", now)).toEqual({
      kind: "open",
      level: "ideal",
      until: zman("sofZmanTfilla"),
    });
  });

  it("past the end of the Chema: read with its blessings until the end of the 'Amida's time", () => {
    const now = between("sofZmanShma", "sofZmanTfilla");
    expect(stateOf("shema", now)).toEqual({
      kind: "open",
      level: "late",
      until: zman("sofZmanTfilla"),
      note: "shemaLate",
      noteAt: zman("sofZmanShma"),
    });
  });

  it("notes the Maguen Avraham's end once it has passed", () => {
    const now = new Date(zman("sofZmanShmaMGA").getTime() + 60_000);
    expect(now.getTime()).toBeLessThan(zman("sofZmanShma").getTime());
    expect(stateOf("shema", now)).toMatchObject({
      kind: "open",
      level: "ideal",
      note: "mgaPassed",
      noteAt: zman("sofZmanShmaMGA"),
    });
  });

  it("past the 'Amida's time: until 'hatsot by default; the Chema is past", () => {
    const now = between("sofZmanTfilla", "chatzot");
    expect(stateOf("amida", now)).toEqual({
      kind: "open",
      level: "late",
      until: zman("chatzot"),
      note: "afterTefila",
      noteAt: zman("sofZmanTfilla"),
    });
    expect(stateOf("psoukeDezimra", now)).toMatchObject({ kind: "open", level: "late" });
    expect(stateOf("shema", now)).toEqual({ kind: "after", since: zman("sofZmanTfilla") });
  });

  it("from 'hatsot: Min'ha alone, open from min'ha guedola until the chkia", () => {
    const early = between("chatzot", "minchaGedola");
    expect(parts(early)).toEqual(["minha"]);
    expect(stateOf("minha", early)).toEqual({ kind: "before", at: zman("minchaGedola") });

    const afternoon = between("minchaKetana", "plagHaMincha");
    expect(stateOf("minha", afternoon)).toEqual({
      kind: "open",
      level: "ideal",
      until: zman("sunset"),
    });
  });

  it("between the chkia and the stars: Min'ha past, Arvit to come", () => {
    const now = between("sunset", "tzeit");
    expect(parts(now)).toEqual(["minha", "arvit"]);
    expect(stateOf("minha", now)).toEqual({ kind: "after", since: zman("sunset") });
    expect(stateOf("arvit", now)).toEqual({ kind: "before", at: zman("tzeit") });
  });

  it("in the evening: Arvit alone, by preference before 'hatsot of the night", () => {
    const now = between("tzeit", "chatzotNight");
    expect(parts(now)).toEqual(["arvit"]);
    expect(stateOf("arvit", now)).toEqual({
      kind: "open",
      level: "ideal",
      until: zman("chatzotNight"),
    });
  });

  it("after 'hatsot of the night, before civil midnight, the coming morning opens", () => {
    // In Jerusalem in winter, 'hatsot of the night falls before midnight:
    // Birkot haCha'har of the next morning are already said.
    const jerusalem: ZmanimPlace = {
      source: "city",
      latitude: 31.769,
      longitude: 35.2163,
      tzid: "Asia/Jerusalem",
      city: "Jérusalem",
    };
    const evening = timesOf(jerusalem, DAY);
    const hatsot = evening.get("chatzotNight")!;
    const next = timesOf(jerusalem, placeDayAfter(jerusalem, DAY, 1));
    const now = new Date(hatsot.getTime() + 60_000);
    expect(
      new Intl.DateTimeFormat("en", { timeZone: jerusalem.tzid, day: "numeric" }).format(now),
    ).toBe("30");
    const shown = tefilaPartsNow(jerusalem, now);
    expect(shown.map((w) => w.part)).toEqual(["arvit", ...CHAHARIT]);
    const birkot = shown.find((w) => w.part === "birkotHachahar")!;
    expect(tefilaPartState(birkot, now)).toEqual({
      kind: "open",
      level: "ideal",
      until: next.get("sunset"),
    });
  });

  it("shows nothing it cannot compute, without failing (polar night)", () => {
    const tromso: ZmanimPlace = {
      source: "city",
      latitude: 69.6492,
      longitude: 18.9553,
      tzid: "Europe/Oslo",
      city: "Tromsø",
    };
    expect(() => tefilaPartsNow(tromso, DAY)).not.toThrow();
  });
});
