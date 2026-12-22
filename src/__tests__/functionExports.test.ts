// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Only what `functions/src/index.ts` exports is deployed. A trigger defined in
 * its file and forgotten there compiles, passes its own tests, and never runs.
 */

const SRC = join(__dirname, "../../functions/src");
const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".ts"))
  .map((file) => ({ file, code: readFileSync(join(SRC, file), "utf8") }));

/** The builders a file imports: `onCall`, `onDocumentWritten`, `onSchedule`... */
function buildersOf(code: string): string[] {
  const imports = code.matchAll(/import\s*\{([^}]*)\}\s*from\s*"firebase-functions(?:\/[^"]*)?"/g);
  return [...imports]
    .flatMap(([, names]) => names.split(","))
    .map(
      (name) =>
        name
          .trim()
          .split(/\s+as\s+/)
          .at(-1)!,
    )
    .filter((name) => /^on[A-Z]/.test(name));
}

/** The functions a file defines, exported from it or not. */
function definedIn(code: string): string[] {
  const builders = buildersOf(code);
  if (builders.length === 0) return [];
  const calls = new RegExp(`\\bconst\\s+(\\w+)\\s*=\\s*(?:${builders.join("|")})\\s*[<(]`, "g");
  return [...code.matchAll(calls)].map(([, name]) => name);
}

const index = sources.find(({ file }) => file === "index.ts")!.code;
const exported = new Set([
  ...[...index.matchAll(/^export\s*\{([^}]*)\}\s*from/gm)].flatMap(([, names]) =>
    names.split(",").map((name) => name.trim()),
  ),
  ...[...index.matchAll(/^export\s+const\s+(\w+)/gm)].map(([, name]) => name),
]);

describe("the functions to deploy", () => {
  it("are all exported by functions/src/index.ts", () => {
    const defined = sources.flatMap(({ file, code }) =>
      definedIn(code).map((name) => ({ file, name })),
    );
    // Read from the sources: a new way of writing one would empty the list.
    expect(defined.map(({ name }) => name)).toEqual(
      expect.arrayContaining(["submitFeedback", "onSessionReported", "mcp", "socialPreview"]),
    );
    expect(defined.filter(({ name }) => !exported.has(name))).toEqual([]);
  });

  it("are each defined in the one way this test reads", () => {
    const calls = sources.flatMap(({ file, code }) => {
      const builders = buildersOf(code);
      if (builders.length === 0) return [];
      const used = code.match(new RegExp(`\\b(?:${builders.join("|")})\\s*[<(]`, "g")) ?? [];
      return used.length === definedIn(code).length ? [] : [file];
    });
    expect(calls).toEqual([]);
  });
});
