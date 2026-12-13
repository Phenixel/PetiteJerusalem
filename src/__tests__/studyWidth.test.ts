import { afterEach, describe, it, expect, beforeEach, vi } from "vitest";
import { createApp, h, type App } from "vue";
import PanelResizer from "../components/PanelResizer.vue";
import {
  clampStudyWidth,
  DESK_MIN,
  STUDY_MIN,
  TEXT_ROOM,
  useDeskWidth,
  useStudyWidth,
} from "../composables/useStudyWidth";

/**
 * La colonne des commentaires se règle en tirant son bord (CommentaryPanel.vue) :
 * la largeur choisie reste dans ce que l'écran permet, se garde sur
 * l'appareil, et se rend à main.css d'un double appui.
 */
describe("la largeur de la colonne des commentaires", () => {
  beforeEach(() => {
    localStorage.clear();
    useStudyWidth().reset();
  });

  it("ne descend pas sous 17 rem et laisse toujours 20 rem au texte", () => {
    expect(clampStudyWidth(100, 1280)).toBe(STUDY_MIN);
    expect(clampStudyWidth(2000, 1280)).toBe(1280 - TEXT_ROOM);
    expect(clampStudyWidth(500.4, 1280)).toBe(500);
    // Un écran trop étroit pour les deux bornes garde la colonne lisible.
    expect(clampStudyWidth(400, 600)).toBe(STUDY_MIN);
  });

  it("écrit la largeur choisie sur la racine et la garde sur l'appareil", () => {
    const width = useStudyWidth();
    width.preview(400);
    width.commit();
    expect(document.documentElement.style.getPropertyValue("--study-width")).toBe("400px");
    expect(localStorage.getItem("pj-study-width")).toBe("400");
  });

  it("rend la main à main.css quand on la rétablit", async () => {
    const width = useStudyWidth();
    width.preview(400);
    width.commit();
    width.reset();
    await Promise.resolve();
    expect(document.documentElement.style.getPropertyValue("--study-width")).toBe("");
    expect(localStorage.getItem("pj-study-width")).toBeNull();
  });
});

describe("the width of the study desk's volet", () => {
  it("is kept apart from the column's, and never narrower than its tabs", () => {
    localStorage.clear();
    const desk = useDeskWidth();
    desk.preview(100);
    desk.commit();
    const style = document.documentElement.style;
    expect(style.getPropertyValue("--desk-width-chosen")).toBe(`${DESK_MIN}px`);
    expect(localStorage.getItem("pj-desk-width")).toBe(String(DESK_MIN));
    expect(localStorage.getItem("pj-study-width")).toBeNull();
    desk.reset();
    expect(style.getPropertyValue("--desk-width-chosen")).toBe("");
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
