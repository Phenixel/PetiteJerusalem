import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { installBrowser, mountReader, squeeze, unmountReader } from "./mountReader";
import { useConfirmHost } from "../composables/useConfirm";
import { DEFAULT_PLACE, getSunset } from "../services/zmanimService";

/**
 * The question in the reader: Birkat Hamazon opened on a Saturday evening
 * (November 7, 2026, in Paris, an ordinary Chabbat).
 */
const SUNSET = getSunset(DEFAULT_PLACE, new Date(Date.UTC(2026, 10, 7, 12)))!.getTime();
const MINUTE = 60_000;
const BIRKAT = "/bibliotheque/brahot/birkat-hamazon";
const RETSE = "Retsé véhahalitsénou";

const { request, answer, dismiss } = useConfirmHost();

/** The clock and its ticks are ours; the loop of the test goes on. */
function setClock(at: number): void {
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: at });
}

async function reply(before: boolean): Promise<void> {
  answer(before);
  await nextTick();
  await nextTick();
}

const options = Intl.DateTimeFormat.prototype.resolvedOptions;
let deviceZone = "Europe/Paris";
/** The time zone of the phone, whatever that of the machine (CI runs in UTC). */
function livesIn(timeZone: string): void {
  deviceZone = timeZone;
}

beforeEach(() => {
  installBrowser();
  livesIn("Europe/Paris");
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(function (
    this: Intl.DateTimeFormat,
  ) {
    return { ...options.call(this), timeZone: deviceZone };
  });
});
afterEach(() => {
  vi.mocked(Intl.DateTimeFormat.prototype.resolvedOptions).mockRestore();
  answer(false);
  unmountReader();
  vi.useRealTimers();
});

describe("Birkat Hamazon opened after Chabbat is over", () => {
  it("asks, with the hour of the sunset, and « before » brings Retsé back", async () => {
    setClock(SUNSET + 40 * MINUTE);
    const reader = await mountReader(BIRKAT);
    expect(squeeze(request.value?.title)).toMatch(/^Avez-vous commencé à manger avant 17:\d\d \?$/);
    expect(reader.text()).not.toContain(RETSE);

    await reply(true);
    expect(reader.text()).toContain(RETSE);
    expect(reader.text()).toMatch(/Repas commencé avant 17:\d\d/);
  });

  it("« after » leaves the evening's text, and the answer can be changed", async () => {
    setClock(SUNSET + 40 * MINUTE);
    const reader = await mountReader(BIRKAT);
    await reply(false);
    expect(reader.text()).not.toContain(RETSE);
    expect(reader.text()).toMatch(/Repas commencé après 17:\d\d/);

    await reader.click(reader.button("Modifier"));
    expect(request.value).not.toBeNull();
    await reply(true);
    expect(reader.text()).toContain(RETSE);
  });

  it("closed without an answer, the window keeps the one already given", async () => {
    setClock(SUNSET + 40 * MINUTE);
    const reader = await mountReader(BIRKAT);
    dismiss();
    await reader.settle();
    expect(reader.text()).toMatch(/Repas commencé après 17:\d\d/);

    for (const before of [true, false]) {
      await reader.click(reader.button("Modifier"));
      await reply(before);
      await reader.click(reader.button("Modifier"));
      dismiss();
      await reader.settle();
      expect(reader.text().includes(RETSE)).toBe(before);
    }
  });

  it("asks again at the next opening: another meal may have followed", async () => {
    setClock(SUNSET + 40 * MINUTE);
    const reader = await mountReader(BIRKAT);
    await reply(true);
    await reader.go("/bibliotheque/brahot/brakha-aharona");
    expect(reader.text()).not.toContain("Repas commencé");
    await reader.go(BIRKAT);
    expect(request.value).not.toBeNull();
    expect(reader.text()).not.toContain(RETSE);
  });

  // Without a place, the hours are those of Paris: elsewhere, the question
  // named a sunset that was not theirs.
  it("asks nothing with the hour of Paris on a phone that lives at another", async () => {
    setClock(SUNSET + 40 * MINUTE);
    livesIn("America/New_York");
    await mountReader(BIRKAT);
    expect(request.value).toBeNull();
    unmountReader();
    // Brussels has the hour of Paris.
    livesIn("Europe/Brussels");
    await mountReader(BIRKAT);
    expect(request.value).not.toBeNull();
  });

  it("asks nothing for another text, nor by day", async () => {
    setClock(SUNSET + 40 * MINUTE);
    await mountReader("/bibliotheque/brahot/brakha-aharona");
    expect(request.value).toBeNull();
    unmountReader();
    setClock(SUNSET - 40 * MINUTE);
    const reader = await mountReader(BIRKAT);
    expect(request.value).toBeNull();
    expect(reader.text()).toContain(RETSE);
    expect(reader.text()).not.toContain("Repas commencé");
  });
});

describe("Birkat Hamazon open while the sun sets", () => {
  it("does not interrupt whoever is reading, and keeps their text", async () => {
    setClock(SUNSET - MINUTE);
    const reader = await mountReader(BIRKAT);
    // Tick by tick, as on a page being read.
    for (let tick = 0; tick < 6; tick++) {
      vi.advanceTimersByTime(MINUTE / 2);
      await nextTick();
    }
    await reader.settle();
    expect(request.value).toBeNull();
    expect(reader.text()).toContain(RETSE);
    expect(reader.text()).toMatch(/Repas commencé avant/);
  });

  it("asks when the page wakes up later: another meal may have begun", async () => {
    setClock(SUNSET - 60 * MINUTE);
    const reader = await mountReader(BIRKAT);
    vi.setSystemTime(SUNSET + 60 * MINUTE);
    vi.advanceTimersByTime(MINUTE / 2);
    await reader.settle();
    expect(request.value).not.toBeNull();
  });
});
