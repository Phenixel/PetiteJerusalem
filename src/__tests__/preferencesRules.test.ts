import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import ts from "typescript";

/**
 * The rules cap the number of fields of a preferences document. A field added
 * to the app one release after another reaches the cap without a word: from
 * then on every write is refused, whatever the preference, and nothing says
 * so. This keeps a margin between the two, and every field typed.
 */

const rules = readFileSync("firestore.rules", "utf8");
const block = rules.slice(rules.indexOf("match /userPreferences/{userId}"));

/** The fields of the `UserPreferences` interface, read from its source. */
function preferenceFields(): string[] {
  const path = "src/services/userPreferencesService.ts";
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest);
  const fields: string[] = [];
  source.forEachChild((node) => {
    if (ts.isInterfaceDeclaration(node) && node.name.text === "UserPreferences") {
      for (const member of node.members) fields.push(member.name!.getText(source));
    }
  });
  return fields;
}

describe("the rules of the preferences", () => {
  const fields = preferenceFields();

  it("leave room for the fields to come", () => {
    const cap = Number(/request\.resource\.data\.size\(\) <= (\d+)/.exec(block)?.[1]);
    expect(fields.length).toBeGreaterThan(20);
    expect(cap - fields.length).toBeGreaterThanOrEqual(15);
  });

  it("type every field the app writes", () => {
    const body = block.slice(0, block.indexOf("allow delete"));
    expect(fields.filter((field) => !body.includes(`!('${field}' in`))).toEqual([]);
  });

  it("bound every list and every map", () => {
    const body = block.slice(0, block.indexOf("allow delete"));
    const collections = [...body.matchAll(/request\.resource\.data\.(\w+) is (?:list|map)/g)];
    expect(collections.length).toBeGreaterThan(5);
    expect(
      collections
        .map(([, field]) => field)
        .filter((field) => !body.includes(`request.resource.data.${field}.size() <=`)),
    ).toEqual([]);
  });
});
