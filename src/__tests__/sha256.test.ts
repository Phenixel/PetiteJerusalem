// @vitest-environment node
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../services/sha256";

describe("sha256Hex", () => {
  it("answers as Node does, whatever the length", () => {
    // Around the 64 byte blocks, where the padding changes.
    for (let length = 0; length <= 200; length++) {
      const text = Array.from({ length }, (_, i) => String.fromCharCode(32 + ((i * 7) % 90)));
      const expected = createHash("sha256").update(text.join("")).digest("hex");
      expect(sha256Hex(text.join(""))).toBe(expected);
    }
  });

  it("refuses what it would get wrong", () => {
    expect(() => sha256Hex("é")).toThrow(RangeError);
  });
});
