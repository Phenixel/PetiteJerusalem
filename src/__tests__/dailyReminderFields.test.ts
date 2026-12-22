import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The daily reminder asks a profile only for the fields it needs
 * (REMINDER_FIELDS in functions/src/dailyReminder.ts), not the whole document
 * with its bookmarks and reading positions.
 *
 * The other side of a projection: a field read without being listed is
 * `undefined`, without an error, and the reminder stays silent or leaves at
 * the wrong time. This test ties the two lists: every `prefs.<field>` read, by
 * the function or by the settings it computes the due time from, is asked for.
 */

const read = (file: string) =>
  readFileSync(resolve(__dirname, `../../functions/src/${file}`), "utf8");
const source = read("dailyReminder.ts");

function projectedFields(): string[] {
  const block = /const REMINDER_FIELDS = \[([^\]]*)\]/.exec(source);
  if (!block) return [];
  return [...block[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
}

describe("the profile fields the daily reminder reads", () => {
  it("are the only ones it asks for", () => {
    expect(source).toContain(".select(...REMINDER_FIELDS)");
    expect(source).toMatch(/fieldMask: \[[^\]]*\.\.\.REMINDER_FIELDS\]/);
  });

  it("are all asked for", () => {
    const both = source + read("reminderSchedule.ts");
    const fields = new Set([...both.matchAll(/\bprefs\.(\w+)/g)].map((m) => m[1]));
    expect(fields.size).toBeGreaterThan(9);
    expect([...fields].filter((field) => !projectedFields().includes(field))).toEqual([]);
  });
});
