import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App, type Component } from "vue";
import { createI18n } from "vue-i18n";
import { HDate, months } from "@hebcal/core";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fr from "../locales/fr";
import type { Session } from "../models/models";
import { closeTopOverlay } from "../composables/useOverlayStack";
import AppModal from "../components/AppModal.vue";
import BottomSheet from "../components/parcours/BottomSheet.vue";
import EditSessionModal from "../components/EditSessionModal.vue";
import GuestIdentityModal from "../components/GuestIdentityModal.vue";
import ReportSessionModal from "../components/ReportSessionModal.vue";
import ShareModal from "../components/ShareModal.vue";
import OccasionsModal from "../views/Zmanim/OccasionsModal.vue";
import ZmanReminderModal from "../views/Zmanim/ZmanReminderModal.vue";
import ZmanimOpinionModal from "../views/Zmanim/ZmanimOpinionModal.vue";

/**
 * One window base, one way to close (docs/design.md, "A window closes the
 * same way everywhere").
 *
 * Nine windows were made by hand, each with its own veil: none closed on
 * Escape, none held the page still behind, and the cross came in three
 * sizes. They now stand on AppModal, which draws the heading and the cross
 * itself. This file holds the rule from both ends: the sources (no hand-made
 * veil, no cross redrawn) and the windows as they behave once mounted.
 */

vi.mock("../services/analyticsService", () => ({
  analyticsService: { capture: vi.fn(), captureException: vi.fn() },
}));

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function vueFiles(dir: string, found: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) vueFiles(full, found);
    else if (entry.name.endsWith(".vue")) found.push(full);
  }
  return found;
}

const sources = vueFiles(SRC).map((file) => ({
  file: path.relative(SRC, file),
  text: fs.readFileSync(file, "utf8"),
}));

const template = (text: string) => text.slice(text.indexOf("<template"));

describe("the sources: one base, one cross", () => {
  it("no window makes its own veil", () => {
    // `overlay-class="modal-overlay ..."` hands the class to AppModal; an
    // element that carries it in its own `class` is a hand-made window.
    const handMade = sources
      .filter(({ text }) => /(^|[\s:])class="[^"]*\b(modal|sheet)-overlay\b/m.test(template(text)))
      .map(({ file }) => file);
    expect(handMade).toEqual([]);
  });

  it("every *Modal.vue stands on AppModal and leaves the cross to it", () => {
    const windows = sources.filter(
      ({ file }) => /Modal\.vue$/.test(file) && !/AppModal/.test(file),
    );
    expect(windows.length).toBeGreaterThanOrEqual(12);
    for (const { file, text } of windows) {
      expect(text, `${file} is not on AppModal`).toContain("<AppModal");
      expect(template(text), `${file} redraws the cross`).not.toMatch(/name="x"/);
      expect(text, `${file} registers Android's back button twice`).not.toContain("useOverlay(");
    }
  });

  it("the windows that still draw their own cross are known, and the list only shrinks", () => {
    // Windows and sheets outside the first pass. Moving one onto the `title`
    // or `cross` of AppModal takes it off this list; nothing may be added.
    // What is left has a dress of its own: the commentary panel stands on
    // the reading sheet (components/BottomSheet.vue), which draws no cross;
    // the klaf is a photo from edge to edge and the tefillin mirror a camera
    // view, with their cross laid over the picture.
    const pending = new Set([
      "components/CommentaryPanel.vue",
      "components/KlafViewer.vue",
      "components/TefilinMirror.vue",
    ]);
    const drawers = sources
      .filter(({ file }) => !/AppModal\.vue$|parcours\/BottomSheet\.vue$/.test(file))
      .filter(
        ({ text }) => /<(AppModal|BottomSheet)\b/.test(text) && /name="x"/.test(template(text)),
      )
      .map(({ file }) => file.split(path.sep).join("/"));
    expect(drawers.filter((file) => !pending.has(file))).toEqual([]);
  });

  it("the cross is drawn at one size, by the base alone: the sheet asks it for its own", () => {
    const textOf = (file: string): string =>
      sources.find((source) => source.file.split(path.sep).join("/") === file)!.text;
    const crosses = template(textOf("components/AppModal.vue")).match(/<AppIcon name="x"[^>]*>/g);
    expect(crosses?.length).toBeGreaterThan(0);
    for (const cross of crosses ?? []) expect(cross).toContain(':size="18"');
    const sheet = template(textOf("components/parcours/BottomSheet.vue"));
    expect(sheet).not.toContain('name="x"');
    expect(sheet).toMatch(/<AppModal[^>]*\scross\s/);
  });
});

// ---------------------------------------------------------------------------

let app: App | null = null;
let host: HTMLElement | null = null;

function mount(component: Component, props: Record<string, unknown>, slot?: () => unknown): void {
  host = document.createElement("div");
  document.body.appendChild(host);
  app = createApp({ render: () => h(component, props, slot ? { default: slot } : undefined) });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.mount(host);
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const cross = () =>
  document.querySelector<HTMLButtonElement>('[role="dialog"] button.icon-btn[aria-label="Fermer"]');
const veil = () => dialog()!.parentElement as HTMLElement;
const escape = () =>
  veil().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  app?.unmount();
  host?.remove();
  app = null;
  host = null;
  document.body.innerHTML = "";
});

const session = {
  id: "s1",
  name: "Tehilim pour la refoua",
  description: "",
  type: "Tehilim",
  personId: "createur",
  dateLimit: new Date(2027, 0, 1),
  guestEmailRequired: false,
} as unknown as Session;

const today = new HDate(1, months.TISHREI, 5787);

/** The windows that were hand-made, each with what it needs to open. */
const WINDOWS: { name: string; component: Component; props: Record<string, unknown> }[] = [
  {
    name: "EditSessionModal",
    component: EditSessionModal,
    props: { session, save: async () => true },
  },
  { name: "ReportSessionModal", component: ReportSessionModal, props: { session } },
  {
    name: "ShareModal",
    component: ShareModal,
    props: { sessionName: "Tehilim", shareUrl: "https://petite-jerusalem.fr/s/1" },
  },
  { name: "GuestIdentityModal", component: GuestIdentityModal, props: { count: 2 } },
  {
    name: "ZmanReminderModal",
    component: ZmanReminderModal,
    props: { name: "Chkia", time: "17:02", placeLabel: "Paris", minutes: null, defaultMinutes: 10 },
  },
  { name: "ZmanimOpinionModal", component: ZmanimOpinionModal, props: {} },
  { name: "OccasionsModal", component: OccasionsModal, props: { today } },
];

describe.each(WINDOWS)("$name, once on the common base", ({ component, props }) => {
  async function open() {
    const closed = vi.fn();
    mount(component, { ...props, show: true, "onUpdate:show": closed });
    await nextTick();
    await nextTick();
    return closed;
  }

  it("is a dialog in <body>, named, with the one cross", async () => {
    await open();
    const window = dialog()!;
    expect(window).not.toBeNull();
    expect(host!.contains(window)).toBe(false);
    expect(window.classList.contains("modal-panel")).toBe(true);
    expect(window.getAttribute("aria-modal")).toBe("true");
    const labelledby = window.getAttribute("aria-labelledby");
    const name = labelledby
      ? document.getElementById(labelledby)?.textContent?.trim()
      : window.getAttribute("aria-label");
    expect(name).toBeTruthy();

    const button = cross()!;
    expect(button).not.toBeNull();
    expect(button.classList.contains("modal-cross")).toBe(true);
    expect(button.querySelector("svg")!.getAttribute("width")).toBe("18px");
    expect(window.querySelectorAll('button[aria-label="Fermer"]').length).toBe(1);
  });

  it("closes on the cross", async () => {
    const closed = await open();
    cross()!.click();
    expect(closed).toHaveBeenCalledWith(false);
  });

  it("closes on the veil, not on a touch inside the window", async () => {
    const closed = await open();
    dialog()!.click();
    expect(closed).not.toHaveBeenCalled();
    veil().click();
    expect(closed).toHaveBeenCalledWith(false);
  });

  it("closes on Escape", async () => {
    const closed = await open();
    escape();
    expect(closed).toHaveBeenCalledWith(false);
  });

  it("closes on Android's back button, before the page navigates", async () => {
    const closed = await open();
    expect(closeTopOverlay()).toBe(true);
    expect(closed).toHaveBeenCalledWith(false);
  });

  it("holds the page still while it is open", async () => {
    await open();
    expect(document.documentElement.style.overflow || document.body.style.overflow).toBe("hidden");
  });
});

describe("a window that is busy does not close", () => {
  it("the guest's last step, while the reservation is being confirmed", async () => {
    const closed = vi.fn();
    mount(GuestIdentityModal, { show: true, loading: true, "onUpdate:show": closed });
    await nextTick();
    const button = document.querySelector<HTMLButtonElement>("button.modal-cross")!;
    expect(button.disabled).toBe(true);
    escape();
    veil().click();
    expect(closed).not.toHaveBeenCalled();
  });

  it("the session's settings, while they are being saved", async () => {
    const closed = vi.fn();
    let finish: (saved: boolean) => void = () => {};
    const save = () => new Promise<boolean>((resolve) => (finish = resolve));
    mount(EditSessionModal, { show: true, session, save, "onUpdate:show": closed });
    await nextTick();
    dialog()!
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { cancelable: true }));
    await nextTick();
    expect(cross()!.disabled).toBe(true);
    escape();
    veil().click();
    expect(closed).not.toHaveBeenCalled();
    finish(true);
    await nextTick();
    await nextTick();
    expect(closed).toHaveBeenCalledWith(false);
  });
});

describe("a window with a step inside", () => {
  it("Escape leaves the form of a date first, then the window", async () => {
    const closed = vi.fn();
    mount(OccasionsModal, { show: true, today, "onUpdate:show": closed });
    await nextTick();
    const add = [...dialog()!.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === fr.occasions.add,
    )!;
    add.click();
    await nextTick();
    expect(dialog()!.querySelector("#occasion-name")).not.toBeNull();

    escape();
    await nextTick();
    expect(closed).not.toHaveBeenCalled();
    expect(dialog()!.querySelector("#occasion-name")).toBeNull();

    escape();
    expect(closed).toHaveBeenCalledWith(false);
  });
});

describe("yes or no inside a window is the switch", () => {
  it("requiring the guests' email", async () => {
    mount(EditSessionModal, { show: true, session, save: async () => true });
    await nextTick();
    const boxes = dialog()!.querySelectorAll('input[type="checkbox"]');
    expect(boxes.length).toBe(1);
    expect(boxes[0].closest(".switch")).not.toBeNull();
  });

  it("blocking the creator of a session", async () => {
    mount(ReportSessionModal, { show: true, session });
    await nextTick();
    const boxes = dialog()!.querySelectorAll('input[type="checkbox"]');
    expect(boxes.length).toBe(1);
    expect(boxes[0].closest(".switch")).not.toBeNull();
    // The reasons stay a choice of one among several: radios.
    expect(dialog()!.querySelectorAll('input[type="radio"]').length).toBeGreaterThan(1);
  });

  it("no *Modal.vue keeps a bare checkbox", () => {
    const bare = sources
      .filter(({ file }) => /Modal\.vue$/.test(file))
      .filter(({ text }) => /type="checkbox"/.test(template(text)))
      .map(({ file }) => file);
    expect(bare).toEqual([]);
  });
});

describe("Escape from anywhere", () => {
  it("closes the window even when the keyboard is no longer inside it", async () => {
    const close = vi.fn();
    mount(AppModal, { open: true, label: "Mes dates", onClose: close }, () => h("p", "liste"));
    await nextTick();
    (document.activeElement as HTMLElement | null)?.blur();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("goes to the window on top alone, when one opened over another", async () => {
    const under = vi.fn();
    const over = vi.fn();
    host = document.createElement("div");
    document.body.appendChild(host);
    app = createApp({
      render: () => [
        h(AppModal, { open: true, label: "Dessous", onClose: under }, () => h("p", "a")),
        h(AppModal, { open: true, label: "Dessus", onClose: over }, () => h("p", "b")),
      ],
    });
    app.mount(host);
    await nextTick();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(over).toHaveBeenCalledTimes(1);
    expect(under).not.toHaveBeenCalled();
  });
});

describe("the base draws the heading and the cross", () => {
  it("`title` names the window and puts the cross at the end of its line", async () => {
    const close = vi.fn();
    mount(AppModal, { open: true, title: "Partager", onClose: close }, () => h("p", "contenu"));
    await nextTick();
    const window = dialog()!;
    const heading = window.querySelector("h3")!;
    expect(heading.textContent?.trim()).toBe("Partager");
    expect(window.getAttribute("aria-labelledby")).toBe(heading.id);
    const header = heading.parentElement!;
    expect(header.classList.contains("modal-header")).toBe(true);
    expect(header.lastElementChild).toBe(cross());
    cross()!.click();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("`cross` alone sits in the corner, after the content for the keyboard", async () => {
    mount(AppModal, { open: true, label: "Invitation", cross: true }, () =>
      h("button", { type: "button" }, "Plus tard"),
    );
    await nextTick();
    const window = dialog()!;
    expect(window.classList.contains("modal-panel-cross")).toBe(true);
    expect(cross()!.classList.contains("modal-cross-corner")).toBe(true);
    expect(window.lastElementChild).toBe(cross());
    expect(document.activeElement?.textContent).toBe("Plus tard");
  });

  it("a question that waits for an answer has no cross", async () => {
    mount(AppModal, { open: true, role: "alertdialog", label: "Supprimer ?" }, () =>
      h("button", { type: "button" }, "Annuler"),
    );
    await nextTick();
    expect(document.querySelector('[role="alertdialog"] .modal-cross')).toBeNull();
  });
});

describe("a parcours sheet shows a way out", () => {
  it("the cross of the windows, after the content, which closes", async () => {
    const close = vi.fn();
    mount(BottomSheet, { open: true, label: "Jour", onClose: close }, () =>
      h("button", { type: "button" }, "Fait"),
    );
    await nextTick();
    const button = cross()!;
    // The modal's own cross, not a copy of it.
    expect(button.classList.contains("modal-cross-corner")).toBe(true);
    expect(button.querySelector("svg")!.getAttribute("width")).toBe("18px");
    expect(document.activeElement?.textContent).toBe("Fait");
    button.click();
    expect(close).toHaveBeenCalledTimes(1);
    escape();
    expect(close).toHaveBeenCalledTimes(2);
  });
});
