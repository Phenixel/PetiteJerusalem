import { afterEach, expect, it } from "vitest";
import { createApp, h, nextTick, ref, type App } from "vue";
import { createI18n } from "vue-i18n";
import fr from "../locales/fr";
import DayPicker from "../components/DayPicker.vue";

/** One Escape closes one thing: the list of years, then the window. */
let app: App | null = null;
afterEach(() => {
  app?.unmount();
  document.body.replaceChildren();
});

it("Escape on the years goes back to the days", async () => {
  let closed = 0;
  const open = ref(false);
  const host = document.createElement("div");
  document.body.append(host);
  app = createApp({
    render: () =>
      h(DayPicker, { open: open.value, modelValue: "2026-12-22", onClose: () => void closed++ }),
  });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.mount(host);
  open.value = true;
  await nextTick();
  const month = document.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
  const escape = async () => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    await nextTick();
  };
  HTMLElement.prototype.scrollIntoView ??= () => {};
  month.click();
  await nextTick();
  document.querySelector<HTMLElement>("[data-current]")!.focus();
  await escape();
  expect(month.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(month);
  expect(closed).toBe(0);
  await escape();
  expect(closed).toBe(1);
});
