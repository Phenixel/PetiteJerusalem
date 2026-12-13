// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { createApp, h, nextTick, ref, type App } from "vue";
import { createI18n } from "vue-i18n";
import CheckRing from "../components/CheckRing.vue";
import ReadSlider from "../components/ReadSlider.vue";
import { MARK_SWIPE_THRESHOLD, swipeCue } from "../composables/useSwipe";
import SwipeRow from "../components/SwipeRow.vue";
import fr from "../locales/fr";

/**
 * The two ways a reading is marked (docs/design.md): the cursor at the end
 * of a text (ReadSlider), the swiped row in a list (SwipeRow). Both are a
 * checkbox for a screen reader and a keyboard, both go to the right to mark
 * and back to the left to undo.
 */

let app: App | null = null;
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
});

/**
 * Mounted, then a few milliseconds later: Vue drops an event that reaches a
 * second listener in the very millisecond that listener was attached, and
 * both controls have two on a click (the swipe's, then their own).
 */
async function mount(render: () => ReturnType<typeof h>): Promise<HTMLElement> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const i18n = createI18n({ legacy: false, locale: "fr", messages: { fr } });
  app = createApp({ render });
  app.use(i18n).mount(host);
  await new Promise((resolve) => setTimeout(resolve, 5));
  return host;
}

/** A finger dragged along x from one point to another, then lifted. */
async function swipe(el: Element, from: number, to: number): Promise<void> {
  const at = (type: string, x: number) =>
    el.dispatchEvent(
      new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 20 }) as PointerEvent,
    );
  at("pointerdown", from);
  const steps = 6;
  for (let i = 1; i <= steps; i++) at("pointermove", from + ((to - from) * i) / steps);
  at("pointerup", to);
  await nextTick();
}

describe("SwipeRow, the row of a list that is marked done", () => {
  async function row(start: boolean, props: Record<string, unknown> = {}) {
    const done = ref(start);
    const seen: boolean[] = [];
    const host = await mount(() =>
      h(
        SwipeRow,
        {
          done: done.value,
          label: "Rishon lue",
          ...props,
          onToggle: (next: boolean) => {
            seen.push(next);
            done.value = next;
          },
        },
        () => h("span", "Rishon"),
      ),
    );
    return { host, seen, lane: host.querySelector<HTMLElement>(".swipe-row")! };
  }

  it("shows where it stands with a ring that is a checkbox, and ticks when touched", async () => {
    const { host, seen } = await row(false);
    const ring = host.querySelector<HTMLElement>('[role="checkbox"]')!;
    expect(ring.getAttribute("aria-label")).toBe("Rishon lue");
    expect(ring.getAttribute("aria-checked")).toBe("false");
    ring.click();
    await nextTick();
    expect(seen).toEqual([true]);
    expect(ring.getAttribute("aria-checked")).toBe("true");
    ring.click();
    await nextTick();
    expect(seen).toEqual([true, false]);
  });

  it("is marked by a swipe to the right, and not by a swipe to the left", async () => {
    const { lane, seen } = await row(false);
    await swipe(lane, 200, 40);
    expect(seen).toEqual([]);
    await swipe(lane, 40, 240);
    expect(seen).toEqual([true]);
  });

  it("goes back by a swipe to the left, and not by a second swipe to the right", async () => {
    const { lane, seen } = await row(true);
    await swipe(lane, 40, 240);
    expect(seen).toEqual([]);
    await swipe(lane, 240, 40);
    expect(seen).toEqual([false]);
  });

  it("does nothing on a drag of a few pixels", async () => {
    const { lane, seen } = await row(false);
    await swipe(lane, 40, 52);
    expect(seen).toEqual([]);
  });

  it("is ticked by a touch anywhere only when the row does nothing else", async () => {
    const plain = await row(false);
    plain.host.querySelector<HTMLElement>(".swipe-row-body")!.click();
    await nextTick();
    expect(plain.seen).toEqual([]);

    const whole = await row(false, { tapToToggle: true });
    whole.host.querySelector<HTMLElement>(".swipe-row-body")!.click();
    await nextTick();
    expect(whole.seen).toEqual([true]);
  });

  it("does not move when disabled", async () => {
    const { host, lane, seen } = await row(false, { disabled: true });
    await swipe(lane, 40, 240);
    host.querySelector<HTMLElement>('[role="checkbox"]')!.click();
    await nextTick();
    expect(seen).toEqual([]);
  });

  it("leaves the ring to the row that draws its own", async () => {
    const done = ref(false);
    const host = await mount(() =>
      h(
        SwipeRow,
        {
          done: done.value,
          label: "Lu",
          ownRing: true,
          onToggle: (v: boolean) => (done.value = v),
        },
        {
          default: () =>
            h(CheckRing, {
              class: "mine",
              checked: done.value,
              label: "Lu",
              onToggle: (v: boolean) => (done.value = v),
            }),
        },
      ),
    );
    expect(host.querySelector(".swipe-row-ring")).toBeNull();
    host.querySelector<HTMLElement>(".mine")!.click();
    await nextTick();
    expect(done.value).toBe(true);
  });
});

describe("SwipeCue, the pill that says what letting go will do", () => {
  const source = (path: string): string => readFileSync(path, "utf8");

  it("is absent before the pull, grows with it and is armed at the threshold", () => {
    expect(swipeCue(0)).toBeNull();
    expect(swipeCue(MARK_SWIPE_THRESHOLD / 2)).toEqual({ strength: 0.5, armed: false });
    expect(swipeCue(MARK_SWIPE_THRESHOLD * 2)).toEqual({ strength: 1, armed: true });
  });

  it("is drawn once, for the rows and for the Sidour", () => {
    for (const user of [
      "src/components/SwipeRow.vue",
      "src/components/sidour/SidourLine.vue",
      "src/views/SidourPage.vue",
    ]) {
      expect(source(user)).toContain("<SwipeCue");
      // The check of the pill is not redrawn by hand.
      expect(source(user)).not.toContain("M5 12.5l4.5 4.5L19 7.5");
    }
  });

  it("keeps its sides physical: the swipe goes to the right in Hebrew too", () => {
    // Mirrored, the pill of the Sidour was drawn past the right edge of the screen.
    expect(source("src/components/SwipeCue.vue")).not.toContain('[dir="rtl"]');
  });
});

describe("ReadSlider, the cursor at the end of a text", () => {
  it("is a checkbox named after what it marks, and does not move when disabled", async () => {
    const seen: boolean[] = [];
    const host = await mount(() =>
      h(ReadSlider, {
        done: false,
        name: "Marquer comme lu",
        disabled: true,
        onToggle: (next: boolean) => seen.push(next),
      }),
    );
    const slider = host.querySelector<HTMLElement>('[role="checkbox"]')!;
    expect(slider.getAttribute("aria-label")).toBe("Marquer comme lu");
    expect(slider.getAttribute("aria-disabled")).toBe("true");
    slider.click();
    await nextTick();
    expect(seen).toEqual([]);
  });

  it("says a second word once done, when it is given one", async () => {
    const host = await mount(() =>
      h(ReadSlider, { done: true, name: "Chapitre 3", doneText: "Lu" }),
    );
    expect(host.textContent).toContain("Chapitre 3");
    expect(host.textContent).toContain("Lu");
  });
});
