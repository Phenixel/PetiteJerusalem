// @vitest-environment node
import { describe, expect, it } from "vitest";
import { globSync, readFileSync } from "node:fs";

/**
 * Before 16.4, Safari does not know the lookbehind (`(?<=`, `(?<!`) and
 * refuses the whole module that holds one: on the website, the page that
 * imports it stays blank. No build step rewrites it, no other browser shows it.
 */
const LOOKBEHIND = /\(\?<[=!]/;

/** Rewritten in the pull request on the shared chains (#489): remove it then. */
const KNOWN = ["src/services/moderationService.ts"];

describe("the patterns sent to the browser", () => {
  it("hold no lookbehind", () => {
    const found = globSync("src/**/*.{ts,vue}")
      .filter((file) => !file.includes("__tests__") && !KNOWN.includes(file))
      .filter((file) =>
        readFileSync(file, "utf8")
          .split("\n")
          .some((line) => LOOKBEHIND.test(line) && !/^\s*(\/\/|\*)/.test(line)),
      );
    expect(found).toEqual([]);
  });
});
