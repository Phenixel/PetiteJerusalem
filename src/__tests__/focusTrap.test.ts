import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, ref, type App, type Ref } from "vue";
import { useFocusTrap, type FocusTrapOptions } from "../composables/useFocusTrap";
import { readFileSync } from "node:fs";

/**
 * The keyboard stays in a window that covers the page. Four windows said
 * `aria-modal` without keeping it: the introduction, the video of what
 * changed, the required update and the study table. Tab went on through the
 * page hidden underneath.
 */
const apps: App[] = [];

function mountWindow(open: Ref<boolean>, options: FocusTrapOptions, labels = ["one", "two"]) {
  const shown = ref(labels);
  let trap!: ReturnType<typeof useFocusTrap>;
  const Window = defineComponent({
    setup() {
      const root = ref<HTMLElement | null>(null);
      trap = useFocusTrap(open, root, options);
      return () =>
        open.value
          ? h(
              "div",
              { ref: root, role: "dialog", tabindex: -1 },
              shown.value.map((label) => h("button", { key: label, id: label }, label)),
            )
          : null;
    },
  });
  const host = document.createElement("div");
  document.body.append(host);
  const app = createApp(Window);
  app.mount(host);
  apps.push(app);
  return { app, shown, keepFocus: () => trap.keepFocus(), root: () => host.querySelector("div")! };
}

const settle = async () => {
  await nextTick();
  await nextTick();
};
const focused = () => document.activeElement?.id || document.activeElement?.getAttribute("role");
function press(key: string, shiftKey = false): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
}

beforeEach(() => {
  document.body.innerHTML = '<button id="behind">behind</button>';
  document.getElementById("behind")!.focus();
});
afterEach(() => {
  apps.splice(0).forEach((app) => app.unmount());
});

describe("the keyboard in a window", () => {
  it("comes in, goes round, and goes back where it was", async () => {
    const open = ref(true);
    mountWindow(open, {});
    await settle();
    expect(focused()).toBe("one");
    expect(press("Tab").defaultPrevented).toBe(false); // the browser goes to "two"
    document.getElementById("two")!.focus();
    press("Tab");
    expect(focused()).toBe("one");
    press("Tab", true);
    expect(focused()).toBe("two");
    open.value = false;
    await settle();
    expect(focused()).toBe("behind");
  });

  it("goes back too when the window is taken away while open", async () => {
    const { app } = mountWindow(ref(true), {});
    await settle();
    apps.pop();
    app.unmount();
    expect(focused()).toBe("behind");
  });

  it("lands on the window itself when its first control is the way out", async () => {
    mountWindow(ref(true), { initial: "root" });
    await settle();
    expect(focused()).toBe("dialog");
    press("Tab");
    expect(focused()).toBe("one");
  });

  it("from the window itself, goes back to the last control", async () => {
    mountWindow(ref(true), { initial: "root" });
    await settle();
    press("Tab", true);
    expect(focused()).toBe("two");
  });

  it("is brought back when the control that had it leaves", async () => {
    const { shown, keepFocus } = mountWindow(ref(true), {});
    await settle();
    shown.value = ["three"];
    await keepFocus();
    expect(focused()).toBe("dialog");
    // And a key pressed from the page itself still belongs to the window.
    (document.activeElement as HTMLElement).blur();
    press("Tab");
    expect(focused()).toBe("three");
  });

  it("skips what is asleep", async () => {
    const { root } = mountWindow(ref(true), {});
    await settle();
    root().querySelector("#two")!.setAttribute("inert", "");
    press("Tab");
    expect(focused()).toBe("one");
  });

  it("answers Escape in the window on top alone, one window a key", async () => {
    const [below, above] = [ref(true), ref(false)];
    const closeBelow = vi.fn();
    mountWindow(below, { onEscape: closeBelow });
    await settle();
    mountWindow(above, { onEscape: () => (above.value = false) }, ["yes"]);
    above.value = true;
    await settle();
    expect(focused()).toBe("yes");
    expect(press("Escape").defaultPrevented).toBe(true);
    await settle();
    expect(closeBelow).not.toHaveBeenCalled();
    expect(focused()).toBe("one");
    press("Escape");
    expect(closeBelow).toHaveBeenCalledTimes(1);
  });

  it("leaves Escape alone in a window with no way out", async () => {
    mountWindow(ref(true), {});
    await settle();
    expect(press("Escape").defaultPrevented).toBe(false);
    expect(focused()).toBe("one");
  });
});

describe("the windows that cover the page", () => {
  it.each([
    "AppModal.vue",
    "AppUpdateRequired.vue",
    "WhatsNewVideo.vue",
    "onboarding/OnboardingFlow.vue",
    "readingTable/ReadingTableSheet.vue",
  ])("%s keeps the keyboard", (file) => {
    const source = readFileSync(`src/components/${file}`, "utf8");
    expect(source).toContain('aria-modal="true"');
    expect(source).toMatch(/useFocusTrap\(/);
    expect(source).toContain('tabindex="-1"');
  });
});
