import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { hoverForMouse, hoverIsOnTarget } from "../../scripts/lib/hoverForMouse.mjs";
import { SHEET_EASING } from "../components/chiourim/sheetMotion";

/**
 * The foundations of motion (docs/design.md, "Three speeds, and a shorter way
 * out" and "A hover is the mouse's"): the tokens exist and agree with the
 * sheets, and a `:hover` written in a component never stays lit on a phone.
 * And two rules of the whole app: one focus ring for the keyboard, and no
 * transition on `all`.
 */

const mainCss = readFileSync("src/assets/main.css", "utf8");

function token(name: string): string {
  const match = mainCss.match(new RegExp(`^\\s*${name}:\\s*([^;]+);`, "m"));
  if (!match) throw new Error(`${name} is missing from main.css`);
  return match[1].trim();
}

function ms(name: string): number {
  return Number(token(name).replace("ms", ""));
}

/** One spelling for the spaces, so the tests compare rules and not layout. */
function flat(css: string): string {
  return css
    .replace(/\s*([{}])\s*/g, " $1 ")
    .replace(/\s+/g, " ")
    .trim();
}

async function run(css: string): Promise<string> {
  const result = await postcss([hoverForMouse()]).process(css, { from: undefined });
  return flat(result.css);
}

describe("motion tokens", () => {
  it("keeps the sheet curve equal to the one the sheets move with", () => {
    expect(token("--ease-sheet")).toBe(SHEET_EASING);
  });

  it("orders the three speeds, and makes each way out shorter than its way in", () => {
    expect(ms("--motion-fast")).toBeLessThan(ms("--motion-mid"));
    expect(ms("--motion-mid")).toBeLessThan(ms("--motion-slow"));
    for (const speed of ["fast", "mid", "slow"]) {
      expect(ms(`--motion-exit-${speed}`)).toBeLessThan(ms(`--motion-${speed}`));
    }
  });
});

describe("a hover is the mouse's", () => {
  it("keeps the hover for pointers that hover, and gives the finger a press", async () => {
    expect(await run(".row:hover { color: red }")).toBe(
      flat(
        "@media (hover: hover) { .row:hover { color: red } } " +
          "@media (hover: none) { .row:active { color: red } }",
      ),
    );
  });

  it("carries what follows the hover on the same element", async () => {
    expect(await run(".btn:hover:not(:disabled)::after { color: red }")).toContain(
      flat("@media (hover: none) { .btn:active:not(:disabled)::after { color: red } }"),
    );
  });

  it("gives no press to a hover that styles another element", async () => {
    expect(await run(".card:hover .title { color: red }")).toBe(
      flat("@media (hover: hover) { .card:hover .title { color: red } }"),
    );
  });

  it("leaves the other selectors of the rule where they were", async () => {
    expect(await run(".a:hover, .a:focus-visible { color: red }")).toBe(
      flat(
        ".a:focus-visible { color: red } " +
          "@media (hover: hover) { .a:hover { color: red } } " +
          "@media (hover: none) { .a:active { color: red } }",
      ),
    );
  });

  it("does not touch a rule someone already decided for", async () => {
    const inside = "@media (hover: hover) { .a:hover { color: red } }";
    expect(await run(inside)).toBe(flat(inside));
    const fine = "@media (hover: hover) and (pointer: fine) { .a:hover { color: red } }";
    expect(await run(fine)).toBe(flat(fine));
    // The form Tailwind gives its `hover:` utilities.
    const nested = ".x { &:hover { @media (hover: hover) { color: red } } }";
    expect(await run(nested)).toBe(flat(nested));
    const opposite = ".a:not(:hover) { color: red }";
    expect(await run(opposite)).toBe(flat(opposite));
  });

  it("tells a hover on the styled element from a hover on an ancestor", () => {
    expect(hoverIsOnTarget(".a:hover")).toBe(true);
    expect(hoverIsOnTarget(".a[data-v-1]:hover:not(.b, .c)")).toBe(true);
    expect(hoverIsOnTarget(".a:hover > .b")).toBe(false);
    expect(hoverIsOnTarget(".a:hover .b")).toBe(false);
  });
});

/** Every component and style sheet of the app. */
const sources = (readdirSync("src", { recursive: true }) as string[])
  .filter((file) => /\.(vue|css)$/.test(file) && !file.includes("__tests__"))
  .map((file) => ({ file, text: readFileSync(join("src", file), "utf8") }));

describe("one focus ring for the keyboard", () => {
  it("is drawn once for every control, at zero specificity", () => {
    // Found by position, not by a pattern: the selector list nests brackets.
    const head = mainCss.indexOf(":where(");
    const tail = mainCss.indexOf("}", mainCss.indexOf("):focus-visible", head));
    const rule = head === -1 ? "" : mainCss.slice(head, tail + 1);
    expect(rule).toContain("outline: 2px solid var(--color-primary)");
    expect(rule).toContain("outline-offset: 2px");
    for (const control of ["button", "a,", '[role="checkbox"]', 'input[type="range"]']) {
      expect(rule).toContain(control);
    }
  });

  it("is redrawn nowhere in another color or as a shadow", () => {
    const offenders = sources
      .filter(({ text }) => {
        const rings = text.match(/:focus-visible[^{]*\{[^}]*\}/g) ?? [];
        return (
          /focus-visible:ring-/.test(text) ||
          rings.some(
            (ring) =>
              /outline:\s*\d/.test(ring) &&
              !/outline:\s*2px solid var\(--color-primary\)/.test(ring) &&
              // The player's seek bar sits on its own dark surface.
              !/outline:\s*2px solid currentColor/.test(ring),
          )
        );
      })
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });
});

describe("only what moves is animated", () => {
  it("names the properties instead of `all`", () => {
    const offenders = sources
      .filter(({ text }) => /\btransition-all\b|transition(-property)?:\s*all\b/.test(text))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });
});
