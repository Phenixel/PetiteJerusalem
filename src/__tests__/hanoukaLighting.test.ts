import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick } from "vue";
import { createI18n } from "vue-i18n";

vi.mock("../services/analyticsService", () => ({
  analyticsService: { capture: vi.fn() },
}));

import fr from "../locales/fr";
import LiturgyText from "../views/TextReading/LiturgyText.vue";
import { parseTefilaBlocks } from "../services/textService";

/**
 * The 'Hanouka lighting text (public/texts/tefila/nerot-hanouka.json), as
 * the owner asked on December 7, 2026: the psalm said seven times (Yochev
 * besseter) comes last, after Maoz tsour, and is written once, with a
 * "read it 7 times" button that shows the six other copies.
 */
const file = JSON.parse(
  readFileSync(resolve(__dirname, "../../public/texts/tefila/nerot-hanouka.json"), "utf8"),
) as {
  blocks: { label?: string; lines: { he: string; repeat?: number; repeatFolded?: boolean }[] }[];
};

describe("the 'Hanouka lighting text", () => {
  it("says Hanerot halalou as the siddour Patah Eliyahou prints it (page 316)", () => {
    const strip = (s: string) => s.replace(/[֑-ׇ]/g, "");
    const line = file.blocks
      .flatMap((block) => block.lines)
      .find((l) => strip(l.he).startsWith("הנרות הללו"));
    expect(line).toBeDefined();
    const text = strip(line!.he);
    expect(text).toContain("הנרות הללו אנו מדליקין");
    for (const word of ["הפרקן", "הגבורות", "הנחמות", "בימים ההם בזמן הזה", "קדש הם"]) {
      expect(text).toContain(word);
    }
    expect(text).toMatch(/על נסיך ועל ישועותיך ועל נפלאותיך:$/);
  });

  it("ends with the psalm said seven times, after Maoz tsour", () => {
    const labels = file.blocks.map((block) => block.label);
    const last = file.blocks.at(-1)!;
    expect(labels.slice(-2)).toEqual(["Maoz tsour", "Vihi noam"]);
    const psalm = last.lines.find((line) => line.repeat);
    expect(psalm).toMatchObject({ repeat: 7, repeatFolded: true });
    // The cantillation marks put aside, the psalm opens on « Yochev besseter ».
    expect(psalm!.he.replace(/[\u0591-\u05af]/g, "")).toContain("יֹשֵׁב בְּסֵתֶר");
  });
});

describe("a passage folded to one copy", () => {
  const BLOCKS = parseTefilaBlocks([
    { lines: [{ he: "יֹשֵׁב בְּסֵתֶר עֶלְיוֹן", repeat: 7, repeatFolded: true }] },
  ]);

  beforeEach(() => {
    document.body.innerHTML = "";
  });

  function mount() {
    const i18n = createI18n({ legacy: false, locale: "fr", messages: { fr } });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const app = createApp({
      render: () =>
        h(LiturgyText, {
          blocks: BLOCKS,
          showPhonetic: false,
          occasions: new Set<string>(),
          recentChanges: new Set<string>(),
        }),
    });
    app.use(i18n).mount(host);
    return host;
  }

  it("keeps the flag only on a repeated line", () => {
    expect(BLOCKS[0]?.paragraphs?.[0]).toMatchObject({ repeat: 7, repeatFolded: true });
    const single = parseTefilaBlocks([{ lines: [{ he: "אָמֵן", repeatFolded: true }] }]);
    expect(single[0]?.paragraphs?.[0]?.repeatFolded).toBeUndefined();
  });

  it("writes it once, and shows the six others on a tap", async () => {
    const host = mount();
    const copies = () => host.querySelectorAll(".reading-para").length;
    const button = host.querySelector<HTMLButtonElement>(".reading-repeats")!;
    expect(copies()).toBe(1);
    expect(button.textContent).toContain("À lire 7 fois");
    expect(button.textContent).toContain("afficher les 6 autres");
    expect(button.getAttribute("aria-expanded")).toBe("false");

    button.click();
    await nextTick();
    expect(copies()).toBe(7);
    expect(host.querySelectorAll(".reading-echo")).toHaveLength(6);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.textContent).toContain("masquer les répétitions");

    button.click();
    await nextTick();
    expect(copies()).toBe(1);
  });
});
