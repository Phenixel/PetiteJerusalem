// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Three states, three inks (docs/design.md): danger, success, warning. Each
 * reads on what it is set on, its own 10 % tint included, in light and dark.
 * They used to be Tailwind's raw palette, chosen again in every file, and
 * `text-green-600` on its tint was at 2.8 to 1.
 */
const css = readFileSync("src/assets/main.css", "utf8");
const block = (start: string) =>
  css.slice(css.indexOf(start), css.indexOf("\n}", css.indexOf(start)));
const token = (from: string, name: string) =>
  new RegExp(`--color-${name}: (#[0-9a-f]{6});`).exec(from)?.[1] ?? "";

type Rgb = number[];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const luminance = (color: Rgb) =>
  color
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const tint = (ink: Rgb, ground: Rgb) => ink.map((c, i) => c * 0.1 + ground[i] * 0.9);
function contrast(a: Rgb, b: Rgb): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );

describe("the colors of the states", () => {
  it.each([
    ["light", "@theme {"],
    ["dark", ":root.dark {"],
  ])("read on the page and on their tint, in %s", (_mode, start) => {
    const from = block(start);
    for (const state of ["danger", "success", "warning"]) {
      const ink = rgb(token(from, state));
      for (const ground of ["page", "surface"]) {
        const under = rgb(token(from, ground));
        expect(contrast(ink, under), `${state} on ${ground}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(ink, tint(ink, under)), `${state} tint, ${ground}`).toBeGreaterThanOrEqual(
          4.5,
        );
      }
    }
  });

  it.each(["home", "holiday", "announcements", "onboarding", "parcours", "readingTable"])(
    "components/%s takes them from the tokens",
    (dir) => {
      const raw =
        /\b(?:bg|text|border|ring|accent|decoration)-(?:red|amber|green|orange|yellow)-\d{2,3}/;
      const found = files(join("src/components", dir)).filter((file) =>
        raw.test(readFileSync(file, "utf8")),
      );
      expect(found).toEqual([]);
    },
  );
});
