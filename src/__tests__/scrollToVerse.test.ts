import { afterEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { scrollToVerse } from "../composables/scrollAnchor";

// A bookmark opens on the line that was marked. A verse is brought to the
// middle of the screen; a passage taller than the screen (a topic of the Pélé
// Yoets) opens on its first line, its middle being far into the text.

function verse(top: number, height: number) {
  const el = document.createElement("p");
  el.getBoundingClientRect = () => ({ top, height }) as DOMRect;
  el.scrollIntoView = vi.fn();
  return el;
}

describe("bringing a verse to the screen", () => {
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  afterEach(() => scrollTo.mockClear());

  it("centers a verse that fits", () => {
    const el = verse(2000, 120);
    scrollToVerse(() => el, 1, ref(null))();
    expect(el.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("opens a passage taller than the screen on its first line", () => {
    const el = verse(2000, window.innerHeight * 2);
    scrollToVerse(() => el, 1, ref(null))();
    expect(el.scrollIntoView).not.toHaveBeenCalled();
    expect(scrollTo).toHaveBeenCalledWith({ top: 1910, behavior: "smooth" });
  });
});
