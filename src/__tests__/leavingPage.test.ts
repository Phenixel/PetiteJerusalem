import { describe, expect, it } from "vitest";
import { freezeLeavingPage } from "../router/leavingPage";

describe("freezeLeavingPage", () => {
  it("makes the page being left take no tap and no focus", () => {
    const page = document.createElement("main");
    freezeLeavingPage(page);
    expect(page.inert).toBe(true);
    expect(page.style.pointerEvents).toBe("none");
  });

  it("leaves a non-element root alone", () => {
    const comment = document.createComment("v-if");
    expect(() => freezeLeavingPage(comment as unknown as Element)).not.toThrow();
  });
});
