import { describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref } from "vue";

/**
 * Ce qui flotte au bas de l'écran (la pastille du défilement automatique, les
 * toasts) passe au-dessus d'un bottom sheet ouvert au lieu de disparaître
 * dessous, et le suit quand on le tire (useBottomChromeHeight).
 */

vi.mock("../config/platform", () => ({ isNativeApp: false, appPlatform: "web" }));
vi.mock("../composables/audioPlayerState", async () => {
  const { ref } = await import("vue");
  return { useMiniPlayerVisible: () => ref(false) };
});

import {
  bottomSheetSlot,
  useBottomChromeHeight,
  useCoverBar,
} from "../composables/useBottomChrome";

describe("le bas de l'écran", () => {
  it("monte au-dessus d'un volet ouvert, et redescend quand il se ferme", () => {
    const scope = effectScope();
    scope.run(() => {
      const bottom = useBottomChromeHeight("1rem");
      expect(bottom.value).toBe("calc(1rem + env(safe-area-inset-bottom, 0px))");
      const volet = bottomSheetSlot();
      volet(212.4);
      expect(bottom.value).toBe("calc(1rem + 212px)");
      // Tiré plus haut : la pastille suit.
      volet(420);
      expect(bottom.value).toBe("calc(1rem + 420px)");
      volet(null);
      expect(bottom.value).toBe("calc(1rem + env(safe-area-inset-bottom, 0px))");
    });
    scope.stop();
  });

  it("stands above the pinned bar of a page that covers the screen", async () => {
    const scope = effectScope();
    const bar = ref<HTMLElement | null>(null);
    const bottom = scope.run(() => {
      useCoverBar(bar);
      return useBottomChromeHeight("1rem");
    })!;
    const before = bottom.value;
    const element = document.createElement("footer");
    Object.defineProperty(element, "offsetHeight", { value: 84 });
    bar.value = element;
    await nextTick();
    expect(bottom.value).toBe("calc(0.5rem + 84px)");
    bar.value = null; // The page of the consent has no bar.
    await nextTick();
    expect(bottom.value).toBe(before);
    bar.value = element;
    await nextTick();
    scope.stop(); // The introduction is over.
    expect(useBottomChromeHeight("1rem").value).toBe(before);
  });
});
