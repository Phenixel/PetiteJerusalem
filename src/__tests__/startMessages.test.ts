// @vitest-environment node
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import fr from "../locales/fr";
import { splitMessages, START_MESSAGES } from "../../scripts/lib/splitMessages.mjs";

/**
 * The French messages of the first load are those of the shell and of the
 * visitor's home page; the others arrive before any other page is drawn. A
 * key read from the first load without being in it would show as a bare key
 * (`parcours.hub.title`) until they come.
 *
 * So this test follows the code from src/main.ts, and from every component
 * that is loaded on demand over the home page: what they say is either in
 * START_MESSAGES, or loaded with them (`withMessages`, src/i18n.ts).
 */
const SRC = resolve(__dirname, "..");
const short = (file: string) => file.replace(`${SRC}/`, "");
const read = (file: string) => readFileSync(file, "utf8");
const scriptOf = (file: string) =>
  file.endsWith(".vue")
    ? [...read(file).matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n")
    : read(file);

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/")
    ? resolve(SRC, spec.slice(2))
    : spec.startsWith(".")
      ? resolve(dirname(from), spec)
      : null;
  if (!base) return null;
  const found = [base, `${base}.ts`, `${base}.vue`, `${base}/index.ts`].find(
    (path) => existsSync(path) && statSync(path).isFile(),
  );
  return found && /\.(ts|vue)$/.test(found) && !found.includes("/locales/") ? found : null;
}

const STATIC = /^\s*(?:import|export)\s+(?!type\b)(?:[^"'`;]*?\s+from\s+)?["']([^"']+)["']/gm;
const DYNAMIC = /(withMessages\(\s*(?:async\s*)?\(\)\s*=>\s*)?import\(\s*["']([^"']+)["']\s*\)/g;

/** Every file reached by static imports. */
function graph(...entries: string[]): Set<string> {
  const seen = new Set<string>();
  const stack = [...entries];
  while (stack.length) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, spec] of scriptOf(file).matchAll(STATIC)) {
      const next = resolveImport(file, spec);
      if (next) stack.push(next);
    }
  }
  return seen;
}

const SECTIONS = Object.keys(fr).join("|");
/** `"home.title"`, and the part of `` `home.names.${id}` `` that is written. */
const KEY = new RegExp(`["'\`]((?:${SECTIONS})(?:\\.[A-Za-z0-9_]+)+)(?=["'\`.])`, "g");

const isWritten = (path: string) =>
  path.split(".").reduce<unknown>((at, key) => (at as Record<string, unknown>)?.[key], fr) !==
  undefined;
const atStart = (path: string) =>
  START_MESSAGES.some((known: string) => path === known || path.startsWith(`${known}.`));

/** The keys `files` read that the first load does not carry. */
function missing(files: Iterable<string>): string[] {
  const found = new Set<string>();
  for (const file of files) {
    const code = read(file)
      .replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    for (const [, path] of code.matchAll(KEY)) {
      if (isWritten(path) && !atStart(path)) found.add(`${path} (${short(file)})`);
    }
  }
  return [...found].sort();
}

/** Loaded by its route (which waits for the messages), or by the app alone (which has them). */
const ELSEWHERE = new Set([
  "router/routes.ts",
  "components/studyParts.ts",
  "services/widgetService.ts",
]);

describe("the French messages of the first load", () => {
  it("cover the shell and the home page, and what loads over them", () => {
    const done = graph(resolve(SRC, "main.ts"));
    const lacking = missing(done);
    const queue = [...done];
    while (queue.length) {
      const file = queue.pop()!;
      if (ELSEWHERE.has(short(file))) continue;
      for (const [, wrapped, spec] of scriptOf(file).matchAll(DYNAMIC)) {
        const target = resolveImport(file, spec);
        if (!target || wrapped || done.has(target)) continue;
        const loaded = [...graph(target)].filter((next) => !done.has(next));
        for (const next of loaded) done.add(next);
        queue.push(...loaded);
        const here = missing(loaded);
        if (here.length)
          lacking.push(`${short(target)}, loaded by ${short(file)}: ${here.join(", ")}`);
      }
    }
    expect(
      lacking,
      "add the keys to START_MESSAGES (scripts/lib/splitMessages.mjs), or load the component with withMessages (src/i18n.ts)",
    ).toEqual([]);
  });

  it("name keys that exist, and leave out more than half of them", () => {
    expect(START_MESSAGES.filter((path: string) => !isWritten(path))).toEqual([]);
    const { start } = splitMessages(fr);
    expect(JSON.stringify(start).length).toBeLessThan(JSON.stringify(fr).length / 2);
  });

  it("and the others make every message, none twice", () => {
    const { start, rest } = splitMessages(fr);
    const leaves = (at: unknown, path = ""): string[] =>
      typeof at === "object" && at !== null
        ? Object.entries(at).flatMap(([key, value]) => leaves(value, `${path}.${key}`))
        : [path];
    expect([...leaves(start), ...leaves(rest)].sort()).toEqual(leaves(fr).sort());
  });

  it("are completed before any other page is drawn", () => {
    const router = read(resolve(SRC, "router/index.ts"));
    expect(router).toMatch(
      /beforeResolve\(async \(to\) => \{\s*if \(needsRestMessages\(to\.name\)\) await loadRestMessages\(\);/,
    );
  });
});
