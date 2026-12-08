import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App } from "vue";
import { createI18n } from "vue-i18n";
import fr from "../locales/fr";
import type { ProgramObjective } from "../services/parcours/model";

/**
 * « Ce qui est lu » (ProgramUnitsSheet.vue): the units of a program, text by
 * text, to tick or untick, and the last change undone. The rules of the
 * position itself are in parcoursProgress.test.ts.
 */

vi.mock("../services/authService", () => ({
  authService: { onAuthChanged: () => () => {} },
}));
vi.mock("../services/analyticsService", () => ({
  analyticsService: { capture: vi.fn() },
}));

// Wednesday 14 October 2026, noon in Paris.
const NOW = new Date("2026-10-14T10:00:00Z");
const TODAY = "2026-10-14";

type Store = ReturnType<typeof import("../composables/useParcours").useParcours>;
let app: App | null = null;

async function mountSheet(): Promise<{ store: Store; program: ProgramObjective }> {
  const { createProgram } = await import("../services/parcours/create");
  const { writeDeviceState } = await import("../services/parcours/deviceStore");
  const { emptyParcours } = await import("../services/parcours/model");
  const program = createProgram(
    {
      corpus: "michna",
      parts: ["seder:moed"],
      rhythm: "daily",
      end: "2027-09-25",
      moment: "evening",
    },
    TODAY,
    0,
  );
  const data = emptyParcours();
  data.objectives[program.id] = program;
  writeDeviceState({ data, owner: null, dirty: { objectives: [], days: [] } });

  const { useParcours } = await import("../composables/useParcours");
  const { default: Sheet } = await import("../components/parcours/ProgramUnitsSheet.vue");
  let store: Store | null = null;
  const i18n = createI18n({ legacy: false, locale: "fr", messages: { fr } });
  const host = document.createElement("div");
  document.body.appendChild(host);
  app = createApp({
    setup() {
      store = useParcours();
      return () => h(Sheet, { open: true, program });
    },
  });
  app.use(i18n).mount(host);
  await nextTick();
  return { store: store!, program };
}

const position = (store: Store, program: ProgramObjective) =>
  store.context.value.plans.get(program.id)!.positionAt(TODAY);
const cells = () => [...document.body.querySelectorAll<HTMLButtonElement>(".unit-cell")];
const checks = () => [...document.body.querySelectorAll<HTMLButtonElement>(".text-check")];

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.resetModules();
  localStorage.clear();
});
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("« Ce qui est lu »", () => {
  it("lists the texts, the one where one is unfolded, its units named as cited", async () => {
    await mountSheet();
    expect(document.body.textContent).toContain(fr.parcours.progress.title);
    // Moed opens on Shabbat, the only text unfolded.
    expect(document.body.textContent).toContain("Shabbat");
    expect(cells()[0].textContent?.trim()).toBe("1:1");
    expect(cells().every((cell) => cell.getAttribute("aria-pressed") === "false")).toBe(true);
  });

  it("ticks up to a unit, unticks back before it, and undoes the last change", async () => {
    const { store, program } = await mountSheet();
    cells()[4].click();
    await nextTick();
    expect(position(store, program)).toBe(5);
    expect(cells().filter((cell) => cell.getAttribute("aria-pressed") === "true")).toHaveLength(5);
    expect(document.body.textContent).toContain("Vous en êtes à Shabbat 1:6");

    cells()[2].click();
    await nextTick();
    expect(position(store, program)).toBe(2);

    const undo = [...document.body.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === fr.parcours.progress.undo,
    )!;
    undo.click();
    await nextTick();
    expect(position(store, program)).toBe(5);
  });

  it("ticks a whole text in one go, and unticks it the same way", async () => {
    const { store, program } = await mountSheet();
    const shabbat = cells().length;
    checks()[0].click();
    await nextTick();
    expect(position(store, program)).toBe(shabbat);
    expect(checks()[0].getAttribute("aria-pressed")).toBe("true");
    checks()[0].click();
    await nextTick();
    expect(position(store, program)).toBe(0);
  });
});
