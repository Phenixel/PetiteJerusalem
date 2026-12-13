import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createApp, h, nextTick, ref, type App, type Component } from "vue";
import { createI18n } from "vue-i18n";
import fr from "../locales/fr";
import CheckMark from "../components/CheckMark.vue";
import RollingNumber from "../components/RollingNumber.vue";
import ToastContainer from "../components/ToastContainer.vue";
import BusyIcon from "../components/icons/BusyIcon.vue";
import { useToast } from "../composables/useToast";

/**
 * The small controls that move when they are touched (docs/design.md, « A
 * small control says what just happened »): what they show, and that
 * nothing moves on a state that was already there when the page opened.
 */

let app: App | null = null;
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

function mount(render: () => ReturnType<typeof h>): HTMLElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  app = createApp({ render });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.mount(host);
  return host;
}

const source = (path: string): string => readFileSync(path, "utf8");

describe("CheckMark", () => {
  it("does not move on a row that opens already ticked", () => {
    const host = mount(() => h(CheckMark, { checked: true }));
    const mark = host.querySelector(".check-mark")!;
    expect(mark.classList.contains("is-checked")).toBe(true);
    expect(mark.classList.contains("is-fresh")).toBe(false);
    expect(mark.querySelector("path")).not.toBeNull();
  });

  it("draws its check when it is ticked on screen, and not when it is unticked", async () => {
    const checked = ref(false);
    const host = mount(() => h(CheckMark, { checked: checked.value }));
    const mark = host.querySelector(".check-mark")!;
    expect(mark.querySelector("path")).toBeNull();
    checked.value = true;
    await nextTick();
    expect(mark.classList.contains("is-fresh")).toBe(true);
    checked.value = false;
    await nextTick();
    expect(mark.classList.contains("is-fresh")).toBe(false);
    expect(mark.classList.contains("is-checked")).toBe(false);
  });
});

describe("RollingNumber", () => {
  const digits = (host: HTMLElement) =>
    [...host.querySelectorAll(".rolling-column")].map((column) => column.textContent);

  it("gives screen readers the plain number, and hides the rolling digits from them", () => {
    const host = mount(() => h(RollingNumber, { value: 38 }));
    expect(host.querySelector(".sr-only")!.textContent).toBe("38");
    expect(host.querySelector(".rolling-digits")!.getAttribute("aria-hidden")).toBe("true");
    expect(digits(host)).toEqual(["3", "8"]);
  });

  it("keeps its digits left to right in a right-to-left page", () => {
    // The columns are flex items: without this, Hebrew would read 12 as 21.
    const css = source("src/components/RollingNumber.vue");
    const rule = css.slice(css.lastIndexOf(".rolling-digits {"));
    expect(rule.slice(0, rule.indexOf("}"))).toContain("direction: ltr;");
  });

  it("rolls up when the number grows and down when it shrinks", async () => {
    const value = ref(38);
    const host = mount(() => h(RollingNumber, { value: value.value }));
    const roll = host.querySelector(".rolling-digits")!;
    value.value = 50;
    await nextTick();
    expect(roll.classList.contains("is-up")).toBe(true);
    value.value = 49;
    await nextTick();
    expect(roll.classList.contains("is-down")).toBe(true);
  });

  it("keeps the units in their column when the number gains a digit", async () => {
    const value = ref(9);
    const host = mount(() => h(RollingNumber, { value: value.value }));
    const units = host.querySelector(".rolling-column")!;
    value.value = 10;
    await nextTick();
    const columns = host.querySelectorAll(".rolling-column");
    expect(columns).toHaveLength(2);
    // The column that held the 9 is now the last one: it was kept, not rebuilt.
    expect(columns[1]).toBe(units);
  });
});

describe("BusyIcon", () => {
  it("holds no place in a button that is not working and has no icon", async () => {
    const busy = ref(false);
    const host = mount(() => h(BusyIcon as Component, { busy: busy.value }));
    expect(host.querySelector(".busy-icon")).toBeNull();
    busy.value = true;
    await nextTick();
    expect(host.querySelector(".busy-icon svg.animate-spin")).not.toBeNull();
  });

  it("shows the button's own icon while it is not working", () => {
    const host = mount(() => h(BusyIcon as Component, { busy: false, idle: "message" }));
    expect(host.querySelector(".busy-icon svg")).not.toBeNull();
    expect(host.querySelector("svg.animate-spin")).toBeNull();
  });

  it("does not wait on the spinner's endless turn to remove the icon that leaves", () => {
    expect(source("src/components/icons/SwapIcon.vue")).toContain(
      '<Transition name="swap-icon" type="transition">',
    );
  });
});

describe("the stack of messages", () => {
  it("puts the last message in front and steps the others back", async () => {
    vi.useFakeTimers();
    const { success, toasts, dismiss } = useToast();
    [...toasts.value].forEach((toast) => dismiss(toast.id));
    const host = mount(() => h(ToastContainer));
    success("Un");
    success("Deux");
    success("Trois");
    success("Quatre");
    await nextTick();
    const items = [...host.querySelectorAll<HTMLElement>(".toast-item")];
    expect(items.map((item) => item.textContent?.trim())).toEqual([
      "Un",
      "Deux",
      "Trois",
      "Quatre",
    ]);
    expect(items.map((item) => item.style.getPropertyValue("--y"))).toEqual([
      "-30px",
      "-20px",
      "-10px",
      "0px",
    ]);
    // Past the third, a message hides until those in front leave.
    expect(items.map((item) => item.classList.contains("is-hidden"))).toEqual([
      true,
      false,
      false,
      false,
    ]);
    // The cross stays: the swipe is never the only way.
    expect(items[3]!.querySelector("button")).not.toBeNull();
    [...toasts.value].forEach((toast) => dismiss(toast.id));
  });
});

describe("the loading placeholder", () => {
  const css = source("src/assets/main.css").replace(/\s+/g, " ");

  it("waits 160 ms, then fades in, then breathes", () => {
    expect(css).toContain(
      "animation: skeleton-in 250ms var(--ease-enter) 160ms backwards, skeleton-pulse 2s cubic-bezier(0.4, 0, 0.6, 1) 410ms infinite;",
    );
  });

  it("is simply there with reduced motion or on a small machine", () => {
    expect(css).toContain(":root.perf-lite .skeleton { animation: none; }");
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{ \.skeleton \{ animation: none; \} \}/,
    );
  });
});
