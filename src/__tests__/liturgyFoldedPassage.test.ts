import { describe, expect, it } from "vitest";
import { createApp, h, nextTick } from "vue";
import { createI18n } from "vue-i18n";
import fr from "../locales/fr";
import LiturgyText from "../views/TextReading/LiturgyText.vue";
import { parseTefilaBlocks } from "../services/textService";

/**
 * What only some add to the 'Amida (the tikkun habrit yehi ratson, the
 * prayers for livelihood, Rav's prayer) was written in the flow, in gray:
 * for those who don't say it, the 'Amida broke off in the middle (owner's
 * request of December 15, 2026). The file marks it `folded`: the rubric
 * stays in the flow and opens it, the Hebrew stays folded until then.
 */
const R = (fr: string) => ({ fr, en: fr, he: fr });

function mount(lines: unknown[]) {
  const i18n = createI18n({ legacy: false, locale: "fr", messages: { fr } });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const app = createApp({
    render: () =>
      h(LiturgyText, {
        blocks: parseTefilaBlocks([{ lines }]),
        showPhonetic: false,
        occasions: new Set<string>(),
        recentChanges: new Set<string>(),
      }),
  });
  app.use(i18n);
  app.mount(host);
  /** The paragraphs a reader sees, by their Hebrew. */
  const shown = () =>
    [...host.querySelectorAll<HTMLElement>(".reading-para")]
      .filter((el) => !el.closest<HTMLElement>("[style*='display: none']"))
      .map((el) => el.textContent!.trim());
  return { host, shown, close: () => (app.unmount(), host.remove()) };
}

const AMIDA = [
  "וְקַבְּצֵנוּ יַחַד",
  { rubric: R("Certains ajoutent ici :"), he: "יְהִי רָצוֹן", muted: true, folded: true },
  { he: "בָּרוּךְ אַתָּה", tight: true },
];

describe("a passage that only some say", () => {
  it("is folded under its rubric, and the prayer reads straight on", () => {
    const { host, shown, close } = mount(AMIDA);
    const fold = host.querySelector<HTMLButtonElement>("button.reading-fold")!;
    expect(fold.textContent!.trim()).toBe("Certains ajoutent ici :");
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect(shown()).toEqual(["וְקַבְּצֵנוּ יַחַד", "בָּרוּךְ אַתָּה"]);
    close();
  });

  it("opens from its rubric, and folds again", async () => {
    const { host, shown, close } = mount(AMIDA);
    const fold = host.querySelector<HTMLButtonElement>("button.reading-fold")!;
    fold.click();
    await nextTick();
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    expect(shown()).toEqual(["וְקַבְּצֵנוּ יַחַד", "יְהִי רָצוֹן", "בָּרוּךְ אַתָּה"]);
    fold.click();
    await nextTick();
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    close();
  });

  it("keeps its line, so the anchors of the paragraphs after it don't move", () => {
    const { host, close } = mount(AMIDA);
    const lines = [...host.querySelectorAll<HTMLElement>("[data-line]")].map((el) =>
      el.getAttribute("data-line"),
    );
    expect(lines).toEqual(["0", "1", "2"]);
    close();
  });

  it("does not fold without a rubric to say what is hidden", () => {
    const [block] = parseTefilaBlocks([{ lines: [{ he: "יְהִי רָצוֹן", folded: true }] }]);
    expect(block.paragraphs![0].folded).toBeUndefined();
  });
});
