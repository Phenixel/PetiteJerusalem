import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, ref, type App, type Ref } from "vue";
import { createI18n } from "vue-i18n";
import fr from "../locales/fr";

const { haptic } = vi.hoisted(() => ({ haptic: vi.fn() }));
vi.mock("../services/haptics", () => ({ haptic }));

import Psalm119NameField from "../views/Tehilim/Psalm119NameField.vue";

/**
 * The letters drawn under the name field of psalm 119 are a keyboard: each
 * key answers the finger with one light beat, as the phone's keyboard does
 * (docs/design.md, "A keyboard of our own beats on each key").
 */

let app: App | null = null;
beforeEach(() => haptic.mockClear());
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
});

function mountField(name: Ref<string>): HTMLElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  app = createApp({
    render: () =>
      h(Psalm119NameField, {
        suffix: "נשמה",
        modelValue: name.value,
        "onUpdate:modelValue": (next: string) => (name.value = next),
      }),
  });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.mount(host);
  return host;
}

const key = (host: HTMLElement, label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent?.trim() === label,
  )!;

describe("Psalm119NameField, the keyboard of the name", () => {
  it("beats once on each letter it writes", async () => {
    const name = ref("");
    const host = mountField(name);
    key(host, "מ").click();
    await nextTick();
    key(host, "ש").click();
    await nextTick();
    expect(name.value).toBe("מש");
    expect(haptic).toHaveBeenCalledTimes(2);
    expect(haptic).toHaveBeenNthCalledWith(1, "tick");
    expect(haptic).toHaveBeenNthCalledWith(2, "tick");
  });

  it("beats on the erase key too, and not when the phone's keyboard types", async () => {
    const name = ref("משה");
    const host = mountField(name);
    key(host, fr.tehilimIntentions.nameField.erase).click();
    await nextTick();
    expect(name.value).toBe("מש");
    expect(haptic).toHaveBeenCalledTimes(1);
    expect(haptic).toHaveBeenCalledWith("tick");

    const input = host.querySelector<HTMLInputElement>("#psalm119-name")!;
    input.value = "משה";
    input.dispatchEvent(new Event("input"));
    await nextTick();
    expect(name.value).toBe("משה");
    expect(haptic).toHaveBeenCalledTimes(1);
  });
});
