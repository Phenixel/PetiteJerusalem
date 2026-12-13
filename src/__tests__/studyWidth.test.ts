import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it, expect, beforeEach, vi } from "vitest";
import { createApp, h, type App } from "vue";
import PanelResizer from "../components/PanelResizer.vue";
import {
  DESK_MIN,
  STUDY_MIN,
  TEXT_ROOM,
  useDeskWidth,
  useStudyWidth,
} from "../composables/useStudyWidth";

/**
 * What stands next to the text is set by pulling its edge (PanelResizer.vue):
 * the width chosen is kept on the device, within what the screen allows, and
 * handed back to main.css by two taps.
 */
const css = readFileSync(join(import.meta.dirname, "../assets/main.css"), "utf8");

describe("the width of the commentaries' column", () => {
  beforeEach(() => {
    localStorage.clear();
    useStudyWidth().reset();
  });

  it("writes the chosen width on the root and keeps it on the device", () => {
    const width = useStudyWidth();
    width.preview(400);
    width.commit();
    expect(document.documentElement.style.getPropertyValue("--study-width-chosen")).toBe("400px");
    expect(localStorage.getItem("pj-study-width")).toBe("400");
  });

  it("hands back to main.css when it is restored", async () => {
    const width = useStudyWidth();
    width.preview(400);
    width.commit();
    width.reset();
    await Promise.resolve();
    expect(document.documentElement.style.getPropertyValue("--study-width-chosen")).toBe("");
    expect(localStorage.getItem("pj-study-width")).toBeNull();
  });
});

describe("the width of the study desk's volet", () => {
  it("is kept apart from the column's", () => {
    localStorage.clear();
    const desk = useDeskWidth();
    desk.preview(400.4);
    desk.commit();
    const style = document.documentElement.style;
    expect(style.getPropertyValue("--desk-width-chosen")).toBe("400px");
    expect(localStorage.getItem("pj-desk-width")).toBe("400");
    expect(localStorage.getItem("pj-study-width")).toBeNull();
    desk.reset();
    expect(style.getPropertyValue("--desk-width-chosen")).toBe("");
  });
});

describe("the bounds, which the style sheet holds", () => {
  // The same numbers on both sides: what the handle offers, what is drawn.
  const rem = (px: number): string => `${px / 16}rem`;

  it("never takes the column under what can be read, nor the text under its room", () => {
    const rule = css.slice(css.indexOf("--study-width: max("));
    expect(rule.slice(0, rule.indexOf(";")).replace(/\s+/g, " ")).toBe(
      `--study-width: max( ${rem(STUDY_MIN)}, min( var(--study-width-chosen, clamp(17rem, calc(100vw - 52rem), 32rem)), calc(100vw - var(--edge-left) - var(--edge-right) - ${rem(TEXT_ROOM)}) ) )`,
    );
  });

  it("holds the volet the same way", () => {
    const rule = css.slice(css.indexOf("--desk-width: clamp("));
    const value = rule.slice(0, rule.indexOf(";")).replace(/\s+/g, " ");
    expect(value).toContain(`clamp( ${rem(DESK_MIN)}, var(--desk-width-chosen,`);
    expect(value).toContain(`- ${rem(TEXT_ROOM)}) )`);
  });
});

describe("the edge that is pulled (PanelResizer)", () => {
  let app: App | null = null;
  afterEach(() => {
    app?.unmount();
    app = null;
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  /** An iPhone Duo opened: 951 wide, the system's column on the right (84). */
  function mount(edge: "left" | "right", panel: { left: number; right: number }) {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(951);
    const on = { onPreview: vi.fn(), onCommit: vi.fn(), onReset: vi.fn() };
    const host = document.createElement("div");
    document.body.appendChild(host);
    host.getBoundingClientRect = () =>
      ({ ...panel, width: panel.right - panel.left }) as unknown as DOMRect;
    app = createApp({
      render: () => h(PanelResizer, { edge, min: DESK_MIN, label: "", hint: "", ...on }),
    });
    app.mount(host);
    const handle = host.querySelector<HTMLElement>(".panel-resizer")!;
    const point = (type: string, x: number) =>
      handle.dispatchEvent(
        Object.assign(new MouseEvent(type, { clientX: x, bubbles: true }), { pointerId: 1 }),
      );
    return { handle, point, on };
  }

  it("pulls the edge on the text's side, whichever side the panel stands on", () => {
    const right = mount("left", { left: 475, right: 867 });
    right.point("pointerdown", 475);
    right.point("pointermove", 435);
    expect(right.on.onPreview).toHaveBeenLastCalledWith(432);
    // Never over the 20 rem of the text: 867 less what is left to it.
    right.point("pointermove", 10);
    expect(right.on.onPreview).toHaveBeenLastCalledWith(867 - TEXT_ROOM);
    right.point("pointerup", 10);
    expect(right.on.onCommit).toHaveBeenCalledOnce();
    app?.unmount();

    const left = mount("right", { left: 72, right: 466 });
    left.point("pointerdown", 466);
    left.point("pointermove", 506);
    expect(left.on.onPreview).toHaveBeenLastCalledWith(434);
    left.point("pointerup", 506);
  });

  it("two taps restore the original width, a single one does nothing", () => {
    const { point, on } = mount("left", { left: 475, right: 867 });
    point("pointerdown", 475);
    point("pointerup", 475);
    expect(on.onReset).not.toHaveBeenCalled();
    point("pointerdown", 475);
    point("pointerup", 475);
    expect(on.onReset).toHaveBeenCalledOnce();
    expect(on.onPreview).not.toHaveBeenCalled();
    expect(on.onCommit).not.toHaveBeenCalled();
  });

  it("the arrows move the edge where they point", () => {
    const { handle, on } = mount("left", { left: 475, right: 867 });
    const press = (key: string) =>
      handle.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    press("ArrowLeft");
    expect(on.onPreview).toHaveBeenLastCalledWith(392 + 24);
    press("ArrowRight");
    expect(on.onPreview).toHaveBeenLastCalledWith(392 - 24);
  });
});
