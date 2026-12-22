/**
 * The names of people stay on the screen: those of one's own dates (often
 * someone departed), of a chain, of those it is read for. The session replay
 * masks the text marked `data-ph-mask`, but no attribute; and a tap sends the
 * text and the label of what was touched, unless it says `ph-sensitive`.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const NAMES: Record<string, RegExp> = {
  "views/Zmanim/OccasionsModal.vue": /\boccasion\.name\b/,
  "views/Zmanim/CalendarPage.vue": /\boccasion\.name\b/,
  "views/TextReading/SessionReservationCard.vue": /\bsessionName\b|\bstatus\??\.text\b/,
  "views/TextReading/PrayerNamesLine.vue": /\bformatPrayerName\(/,
};

function template(file: string): Document {
  const source = readFileSync(resolve(__dirname, "..", file), "utf8");
  const html = source.slice(source.indexOf("<template>") + 10, source.lastIndexOf("</template>"));
  // Vue's nested templates and self-closing tags, in plain HTML.
  const plain = html
    .replace(/<(\/?)template/g, "<$1div")
    .replace(/<([\w-]+)((?:\s+[^\s=>"]+(?:="[^"]*")?)*)\s*\/>/g, "<$1$2></$1>");
  return new DOMParser().parseFromString(plain, "text/html");
}

describe("the names of people", () => {
  it.each(Object.entries(NAMES))("are masked in %s", (file, name) => {
    const elements = [...template(file).body.querySelectorAll("*")];
    const written = elements.filter((el) =>
      [...el.childNodes].some((node) => node.nodeType === 3 && name.test(node.textContent ?? "")),
    );
    expect(written.length).toBeGreaterThan(0);
    expect(written.filter((el) => !el.closest("[data-ph-mask]"))).toEqual([]);
    const touched = written.filter((el) => el.closest("button, a, router-link"));
    expect(touched.filter((el) => !el.closest(".ph-sensitive"))).toEqual([]);
    const labelled = elements.filter((el) =>
      ["aria-label", "title", "alt"].some((attribute) =>
        name.test(el.getAttribute(`:${attribute}`) ?? ""),
      ),
    );
    expect(labelled).toEqual([]);
  });
});
