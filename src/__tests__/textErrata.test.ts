import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { TEXT_ERRATA } from "../../scripts/lib/text-errata.mjs";

/**
 * The misprints of our sources (scripts/lib/text-errata.mjs): a download of the
 * texts brings them back, and nothing on screen would tell.
 */
describe("the misprints of the sources", () => {
  for (const { file, from, to } of TEXT_ERRATA)
    it(`are corrected in ${file}`, () => {
      const text = readFileSync(resolve(__dirname, "../../public/texts", file), "utf8");
      expect(text.split(to)).toHaveLength(2);
      expect(text).not.toContain(from);
    });
});
