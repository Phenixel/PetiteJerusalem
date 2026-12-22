import { effectScope, nextTick, shallowRef, type EffectScope } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useHeldLine } from "../views/TextReading/useHeldLine";
import type { OpenText } from "../views/TextReading/openText";
import type { ReaderScroll } from "../views/TextReading/useReaderScroll";

/**
 * The translation comes in after the Hebrew, or is asked for in the middle of
 * a chapter: the passages above the screen grow, and the reader stays on
 * their line.
 */
const lineAt = (top: number, height: number) =>
  ({
    dataset: { line: "40" },
    getBoundingClientRect: () => ({ top, height, bottom: top + height }),
  }) as unknown as HTMLElement;

describe("the line read, while the translation comes in or leaves", () => {
  const trLines = shallowRef<readonly string[]>([]);
  const section = shallowRef<object | null>(null);
  const goToLine = vi.fn();
  const scrollBy = vi.fn();
  const verseAt = vi.fn();
  let arrival: number | null = null;
  let scope: EffectScope;

  beforeEach(() => {
    arrival = null;
    trLines.value = [];
    section.value = { index: 1 };
    for (const mock of [goToLine, scrollBy, verseAt]) mock.mockReset();
    verseAt.mockReturnValue(lineAt(5060, 40));
    vi.stubGlobal("scrollY", 9000);
    vi.stubGlobal("scrollBy", scrollBy);
    scope = effectScope();
    scope.run(() =>
      useHeldLine({ section } as unknown as OpenText, {
        trLines,
        goToLine,
        scroll: {
          arrivalLine: () => arrival,
          firstVisibleVerse: () => lineAt(60, 40),
          verseAt,
          markProgrammaticScroll: () => {},
        } as unknown as ReaderScroll,
      }),
    );
  });
  afterEach(() => {
    scope.stop();
    vi.unstubAllGlobals();
  });

  it("puts the line back where it was", async () => {
    trLines.value = ["translated"];
    await nextTick();
    expect(verseAt).toHaveBeenCalledWith(40);
    // Under the header when it would have hidden most of it.
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith(0, 5060 - 68);
  });

  it("goes again to the line of an arrival", async () => {
    arrival = 224;
    trLines.value = ["translated"];
    await nextTick();
    expect(goToLine).toHaveBeenCalledExactlyOnceWith(224);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("leaves the first screen alone: its commands are being pressed", async () => {
    vi.stubGlobal("scrollY", 200);
    trLines.value = ["translated"];
    await nextTick();
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("does not hold a line of the chapter one has just left", async () => {
    section.value = { index: 2 };
    trLines.value = ["translated"];
    await nextTick();
    expect(scrollBy).not.toHaveBeenCalled();
    expect(goToLine).not.toHaveBeenCalled();
  });
});
