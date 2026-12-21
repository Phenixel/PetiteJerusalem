// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  dayKey,
  dueReminder,
  instantOf,
  nextDue,
  nextMoment,
  readSettings,
  type ReminderSettings,
} from "../../functions/src/reminderSchedule";

/**
 * When the reading reminders leave (functions/src/reminderSchedule.ts): the
 * server writes down the next moment of each profile and waits for it, so a
 * wrong moment is a reminder a reader gets at the wrong time, or never.
 */

const at = (iso: string) => Date.parse(iso);
const iso = (instant: number | null) => (instant === null ? null : new Date(instant).toISOString());

const JERUSALEM = { latitude: 31.8, longitude: 35.2, tzid: "Asia/Jerusalem" };
const TROMSO = { latitude: 69.6, longitude: 19, tzid: "Europe/Oslo" };

function daily(hour: number, minute: number, timeZone: string): ReminderSettings {
  return { daily: { hour, minute }, sunset: null, timeZone };
}

/** Every moment from `from` to `to`, as the function would go through them. */
function moments(settings: ReminderSettings, from: string, to: string): string[] {
  const found: string[] = [];
  let after = at(from);
  for (;;) {
    after = nextDue(settings, after);
    if (after > at(to)) return found;
    if (dueReminder(settings, after - 1, after)) found.push(new Date(after).toISOString());
  }
}

describe("the settings of a profile", () => {
  it("reads the profiles of every published version", () => {
    // Before the reminder before chkia: a time, no switch, no place.
    expect(readSettings({ pushReminderEnabled: true, pushReminderHour: 20 })).toEqual({
      daily: { hour: 20, minute: 0 },
      sunset: null,
      timeZone: "Europe/Paris",
    });
    expect(readSettings({ pushReminderEnabled: true })?.daily).toEqual({ hour: 18, minute: 0 });
    // Since: both switches, and the place, or only the time zone.
    expect(
      readSettings({
        pushReminderEnabled: true,
        pushReminderDailyEnabled: false,
        pushSunsetReminderEnabled: true,
        pushReminderPlace: JERUSALEM,
      }),
    ).toEqual({ daily: null, sunset: JERUSALEM, timeZone: "Asia/Jerusalem" });
    expect(
      readSettings({ pushReminderEnabled: true, pushReminderPlace: { tzid: "America/New_York" } })
        ?.timeZone,
    ).toBe("America/New_York");
  });

  it("is nothing when the reminders are off", () => {
    expect(readSettings({})).toBeNull();
    expect(readSettings({ pushReminderEnabled: false, pushReminderHour: 20 })).toBeNull();
    expect(readSettings({ pushReminderEnabled: true, pushReminderDailyEnabled: false })).toBeNull();
  });

  it("falls back on 18:00 for a time that is not one", () => {
    const settings = readSettings({
      pushReminderEnabled: true,
      pushReminderHour: 99,
      pushReminderMinute: "5",
    });
    expect(settings?.daily).toEqual({ hour: 18, minute: 0 });
  });
});

describe("the fixed time", () => {
  it("is read on the reader's clock", () => {
    const after = at("2026-12-22T12:00:00Z");
    expect(iso(nextMoment(daily(20, 0, "Europe/Paris"), "daily", after))).toBe(
      "2026-12-22T19:00:00.000Z",
    );
    expect(iso(nextMoment(daily(20, 0, "Asia/Jerusalem"), "daily", after))).toBe(
      "2026-12-22T18:00:00.000Z",
    );
    expect(iso(nextMoment(daily(20, 0, "America/New_York"), "daily", after))).toBe(
      "2026-12-23T01:00:00.000Z",
    );
    expect(iso(nextMoment(daily(8, 0, "Pacific/Auckland"), "daily", after))).toBe(
      "2026-12-22T19:00:00.000Z",
    );
  });

  it("falls on the five-minute step it is in, and moves on once dealt with", () => {
    const settings = daily(20, 17, "Europe/Paris");
    const first = nextMoment(settings, "daily", at("2026-12-22T12:00:00Z"))!;
    expect(iso(first)).toBe("2026-12-22T19:15:00.000Z");
    expect(iso(nextMoment(settings, "daily", first))).toBe("2026-12-23T19:15:00.000Z");
  });

  it("leaves once a day when the clocks change, both ways", () => {
    // Paris jumps from 02:00 to 03:00 on 28 March 2027: 02:30 does not exist.
    expect(
      moments(daily(2, 30, "Europe/Paris"), "2027-03-26T12:00:00Z", "2027-03-29T12:00:00Z"),
    ).toEqual(["2027-03-27T01:30:00.000Z", "2027-03-28T01:30:00.000Z", "2027-03-29T00:30:00.000Z"]);
    // And shows 02:30 twice on 31 October 2027.
    expect(
      moments(daily(2, 30, "Europe/Paris"), "2027-10-29T12:00:00Z", "2027-11-01T12:00:00Z"),
    ).toEqual(["2027-10-30T00:30:00.000Z", "2027-10-31T00:30:00.000Z", "2027-11-01T01:30:00.000Z"]);
    // The hour of the evening does not move: it is the same time on the clock.
    expect(
      moments(daily(20, 0, "America/New_York"), "2027-03-13T12:00:00Z", "2027-03-15T12:00:00Z"),
    ).toEqual(["2027-03-14T01:00:00.000Z", "2027-03-15T00:00:00.000Z"]);
  });

  it("leaves exactly once a day through the clock changes of odd zones", () => {
    // Spring and autumn, when the clocks of both hemispheres change.
    const seasons = [
      ["2027-03-10T12:00:00Z", "2027-04-10T12:00:00Z"],
      ["2027-09-01T12:00:00Z", "2027-11-10T12:00:00Z"],
    ];
    for (const timeZone of [
      "Asia/Jerusalem",
      "Australia/Lord_Howe", // half an hour of summer time
      "Asia/Kathmandu", // UTC+5:45
      "America/Santiago", // changes at midnight
    ]) {
      for (const [hour, minute] of [
        [0, 0],
        [2, 30],
        [23, 55],
      ]) {
        for (const [from, to] of seasons) {
          const settings = daily(hour, minute, timeZone);
          const days = moments(settings, from, to).map((moment) => dayKey(at(moment), timeZone));
          const expected = (at(to) - at(from)) / (24 * 60 * 60_000);
          expect({ timeZone, hour, days: days.length, distinct: new Set(days).size }).toEqual({
            timeZone,
            hour,
            days: expected,
            distinct: expected,
          });
        }
      }
    }
  });

  it("finds an ordinary instant whatever the zone's offset", () => {
    expect(iso(instantOf(2026, 12, 22, 0, 0, "Asia/Kathmandu"))).toBe("2026-12-21T18:15:00.000Z");
  });
});

describe("the reminder before chkia", () => {
  const settings: ReminderSettings = { daily: null, sunset: JERUSALEM, timeZone: JERUSALEM.tzid };

  it("follows the sunset of the day, at the place", () => {
    // Chkia in Jerusalem on 22 December 2026: 16:39; twenty minutes before.
    expect(iso(nextMoment(settings, "sunset", at("2026-12-22T06:00:00Z")))).toBe(
      "2026-12-22T14:15:00.000Z",
    );
    expect(moments(settings, "2027-01-01T06:00:00Z", "2027-12-31T20:00:00Z")).toHaveLength(365);
  });

  it("keeps the reader's day when it is already tomorrow in Paris", () => {
    const newYork = { latitude: 40.7, longitude: -74, tzid: "America/New_York" };
    const evening = { daily: null, sunset: newYork, timeZone: newYork.tzid };
    // 00:30 on 5 August in Paris: the chkia of the 4th has not come in New York.
    expect(iso(nextMoment(evening, "sunset", at("2026-08-04T22:30:00Z")))).toMatch(
      /^2026-08-04T23:\d5/,
    );
  });

  it("waits for the sun where it does not set, then comes back", () => {
    const north: ReminderSettings = { daily: null, sunset: TROMSO, timeZone: TROMSO.tzid };
    const night = at("2026-12-22T12:00:00Z");
    expect(nextMoment(north, "sunset", night)).toBeNull();
    expect(nextDue(north, night) - night).toBe(24 * 60 * 60_000);
    expect(moments(north, "2026-12-22T12:00:00Z", "2027-02-01T12:00:00Z").length).toBeGreaterThan(
      5,
    );
    // The fixed time does not wait for it.
    const both = { ...north, daily: { hour: 18, minute: 0 } };
    expect(iso(nextDue(both, night))).toBe("2026-12-22T17:00:00.000Z");
  });
});

describe("what leaves now", () => {
  const evening = daily(20, 0, "Europe/Paris");
  const eight = at("2026-12-22T19:00:00Z");

  it("leaves once: not again after it was dealt with", () => {
    expect(dueReminder(evening, eight - 1, eight)).toEqual({ kind: "daily", moment: eight });
    expect(dueReminder(evening, eight, eight + 5 * 60_000)).toBeNull();
    expect(dueReminder(evening, eight - 1, eight - 1)).toBeNull();
  });

  it("is caught up after a short outage, not hours later", () => {
    expect(dueReminder(evening, 0, eight + 60 * 60_000)?.kind).toBe("daily");
    expect(dueReminder(evening, 0, eight + 61 * 60_000)).toBeNull();
    const sunset: ReminderSettings = { daily: null, sunset: JERUSALEM, timeZone: JERUSALEM.tzid };
    const before = nextMoment(sunset, "sunset", at("2026-12-22T06:00:00Z"))!;
    expect(dueReminder(sunset, 0, before + 15 * 60_000)?.kind).toBe("sunset");
    expect(dueReminder(sunset, 0, before + 16 * 60_000)).toBeNull();
  });

  it("is a single one, before chkia, when both fall together", () => {
    const together = { ...daily(16, 15, JERUSALEM.tzid), sunset: JERUSALEM };
    const now = at("2026-12-22T14:15:00Z");
    expect(dueReminder(together, now - 1, now)?.kind).toBe("sunset");
  });
});
