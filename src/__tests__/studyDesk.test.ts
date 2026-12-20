/**
 * The study desk: on a large screen held in landscape, the text on one side
 * and one volet with its chapters, its commentaries and the table on the
 * other (docs/design.md "The study desk"). What is held here: when there is
 * a desk, what it publishes for the layout, and what the books of the table
 * do in it: a touch opens on the text's side, "Ouvrir ici" in the volet.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type App, type Component } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter, type Router } from "vue-router";

const { capture, large, rail } = vi.hoisted(() => ({
  capture: vi.fn(),
  large: { value: null as unknown as { value: boolean } },
  rail: { value: null as unknown as { value: "left" | "right" | null } },
}));
vi.mock("../services/analyticsService", () => ({ analyticsService: { capture } }));
vi.mock("../composables/useSideRail", async (original) => {
  const { ref: make } = await import("vue");
  large.value = make(true);
  rail.value = make<"left" | "right" | null>(null);
  return {
    ...(await original<typeof import("../composables/useSideRail")>()),
    largeLandscape: large.value,
    useSideRail: () => ({ sideRail: rail.value }),
  };
});

import fr from "../locales/fr";
import { i18n } from "../i18n";
import StudyChapters from "../components/studyDesk/StudyChapters.vue";
import StudyTable from "../components/studyDesk/StudyTable.vue";
import StudyVolet from "../components/studyDesk/StudyVolet.vue";
import CommentaryPanel from "../components/CommentaryPanel.vue";
import {
  placeOnTable,
  registerTableReader,
  resetReadingTableForTests,
  tableBarVisible,
  type TableText,
} from "../composables/useReadingTable";
import {
  readBeside,
  resetStudyDeskForTests,
  setDeskReading,
  setVoletOpen,
  showDeskTab,
  useStudyDesk,
} from "../composables/useStudyDesk";

const root = document.documentElement;
const locale = i18n.global.locale as unknown as { value: string };

const text = (key: string, over: Partial<TableText> = {}): TableText => ({
  key,
  path: `/bibliotheque/tanakh/${key}`,
  title: `Livre ${key}`,
  place: "verset 1",
  book: "",
  excerpt: "",
  corpus: "tanakh",
  line: 0,
  offset: 120,
  scrollY: 0,
  at: 1,
  ...over,
});

let app: App | null = null;
async function mount(component: Component, props: Record<string, unknown> = {}, router?: Router) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  app = createApp({ render: () => h(component, props) });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.use(router ?? makeRouter());
  app.mount(host);
  await nextTick();
  return document.body;
}
function makeRouter(): Router {
  return createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:rest(.*)*", component: { render: () => null } }],
  });
}

beforeEach(() => {
  localStorage.clear();
  large.value.value = true;
  rail.value.value = null;
  locale.value = "fr";
  resetReadingTableForTests();
  resetStudyDeskForTests();
  capture.mockClear();
});
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
  setDeskReading(false);
});

describe("when there is a desk", () => {
  it("takes a text to study and a large screen held in landscape", () => {
    const { onDesk, voletOpen } = useStudyDesk();
    expect(onDesk.value).toBe(false);
    setDeskReading(true);
    expect(onDesk.value).toBe(true);
    expect(voletOpen.value).toBe(true);
    large.value.value = false;
    expect(onDesk.value).toBe(false);
    expect(voletOpen.value).toBe(false);
  });

  it("gives the half of the volet on the document, where a line starts", async () => {
    setDeskReading(true);
    expect(root.dataset.studyVolet).toBe("left");
    locale.value = "he";
    await nextTick();
    expect(root.dataset.studyVolet).toBe("right");
    setVoletOpen(false);
    expect("studyVolet" in root.dataset).toBe(false);
  });

  it("stands against the tabs, on the right of an open iPhone Duo in French too", () => {
    rail.value.value = "right";
    setDeskReading(true);
    expect(useStudyDesk().deskSide.value).toBe("right");
    expect(root.dataset.studyVolet).toBe("right");
    rail.value.value = "left";
    expect(root.dataset.studyVolet).toBe("left");
  });

  it("remembers the volet folded away, and not the tab", () => {
    setDeskReading(true);
    showDeskTab("comments");
    setVoletOpen(false);
    expect(localStorage.getItem("pj-study-volet")).toBe("folded");
    setVoletOpen(true);
    expect(localStorage.getItem("pj-study-volet")).toBe("open");
  });

  it("takes the place of the bar of the table, which comes back without it", () => {
    placeOnTable(text("a"));
    expect(tableBarVisible.value).toBe(true);
    setDeskReading(true);
    expect(tableBarVisible.value).toBe(false);
    large.value.value = false;
    expect(tableBarVisible.value).toBe(true);
  });
});

describe("the volet", () => {
  it("names where back goes, has one tab on, and counts the books", async () => {
    const onBack = vi.fn();
    const onFold = vi.fn();
    const onTab = vi.fn();
    const body = await mount(StudyVolet, {
      back: "Michna",
      tabs: [
        { id: "chapters", label: "Chapitres" },
        { id: "table", label: "Table" },
      ],
      tab: "chapters",
      side: "right",
      onTable: 3,
      onBack,
      onFold,
      "onUpdate:tab": onTab,
    });
    const tabs = [...body.querySelectorAll<HTMLElement>(".segmented-option")];
    expect(tabs.map((one) => one.classList.contains("is-on"))).toEqual([true, false]);
    expect(tabs[1].textContent).toContain("3");
    tabs[1].click();
    expect(onTab).toHaveBeenCalledWith("table");
    const back = body.querySelector<HTMLElement>(".back-link")!;
    expect(back.textContent).toContain("Michna");
    back.click();
    expect(onBack).toHaveBeenCalledOnce();
    body.querySelector<HTMLElement>(`[aria-label="${fr.studyDesk.fold}"]`)!.click();
    expect(onFold).toHaveBeenCalledOnce();
    // Against the right side of the screen, it is pulled by its left edge.
    expect(body.querySelector(".study-volet")!.classList.contains("is-right")).toBe(true);
    expect(body.querySelector(".panel-resizer")!.classList.contains("on-left")).toBe(true);
  });

  it("lists the chapters, the one being read marked, and opens the one touched", async () => {
    const onPick = vi.fn();
    const body = await mount(StudyChapters, {
      items: [
        { id: "1", label: "Chapitre 1", excerpt: "א" },
        { id: "2", label: "Chapitre 2", excerpt: "ב" },
      ],
      current: "2",
      label: "Chapitres",
      onPick,
    });
    const rows = [...body.querySelectorAll<HTMLElement>(".desk-chapter")];
    expect(rows.map((row) => row.hasAttribute("aria-current"))).toEqual([false, true]);
    rows[0].click();
    expect(onPick).toHaveBeenCalledWith("1");
  });

  it("holds the commentaries without the sheet's own commands", async () => {
    const onClose = vi.fn();
    const body = await mount(CommentaryPanel, {
      embedded: true,
      place: "Chapitre 1 · michna 2",
      groups: [{ source: "bartenura", comments: [{ lead: "", text: "א" }] }],
      state: "ready",
      onClose,
    });
    const panel = body.querySelector(".commentary-panel")!;
    expect(panel.classList.contains("in-volet")).toBe(true);
    expect(panel.getAttribute("role")).toBe("region");
    expect(panel.querySelector(".icon-btn")).toBeNull();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("carries the bookmark of the passage studied, which the bubble no longer offers", async () => {
    // While the commentaries follow the reading, a touch on a verse shows its
    // commentaries and no bubble: their head carries the bookmark instead.
    const onToggleBookmark = vi.fn();
    const body = await mount(CommentaryPanel, {
      embedded: true,
      place: "Chapitre 1 · verset 2",
      groups: [{ source: "rashi", comments: [{ lead: "", text: "א" }] }],
      state: "ready",
      bookmarked: true,
      onToggleBookmark,
    });
    const button = body.querySelector<HTMLButtonElement>(".commentary-bookmark")!;
    expect(button.textContent?.trim()).toBe(fr.textReading.selection.bookmark);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.getAttribute("aria-label")).toBe(fr.textReading.bookmarkRemove);
    button.click();
    expect(onToggleBookmark).toHaveBeenCalledOnce();
    expect(capture).toHaveBeenCalledWith("passage_action", { action: "bookmark_removed" });
  });

  it("offers no bookmark where the text takes none", async () => {
    const body = await mount(CommentaryPanel, {
      embedded: true,
      place: "Amida",
      groups: [],
      state: "ready",
      bookmarked: null,
    });
    expect(body.querySelector(".commentary-bookmark")).toBeNull();
  });
});

describe("the books of the table, in the volet", () => {
  async function table() {
    placeOnTable(text("a"));
    placeOnTable(text("b"));
    const unregister = registerTableReader({ key: "a", snapshot: () => text("a") });
    const router = makeRouter();
    await router.push("/bibliotheque/tanakh/a");
    const body = await mount(StudyTable, {}, router);
    return { body, router, unregister };
  }

  it("a touch opens the book on the text's side, and leaves the volet as it is", async () => {
    const { body, router, unregister } = await table();
    body.querySelector<HTMLElement>("[data-table-key='b']")!.click();
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe("/bibliotheque/tanakh/b"));
    expect(useStudyDesk().besideKey.value).toBeNull();
    expect(capture).toHaveBeenCalledWith(
      "reading_table_text_opened",
      expect.objectContaining({ text_id: "b", from: "desk", side: "text" }),
    );
    unregister();
  });

  it("only « Ouvrir ici » opens it in the volet, the text staying where it is", async () => {
    const { body, router, unregister } = await table();
    const here = [...body.querySelectorAll<HTMLElement>("button")].filter(
      (button) => button.textContent?.trim() === fr.studyDesk.openHere,
    );
    // The book being read has none: it is already on the screen.
    expect(here).toHaveLength(1);
    here[0].click();
    await nextTick();
    expect(useStudyDesk().besideKey.value).toBe("b");
    expect(router.currentRoute.value.path).toBe("/bibliotheque/tanakh/a");
    expect(body.querySelector("[data-table-key]")).toBeNull();
    unregister();
  });

  it("the two books change sides", async () => {
    const { body, router, unregister } = await table();
    readBeside("b");
    await nextTick();
    body.querySelector<HTMLElement>(`[aria-label="${fr.studyDesk.swap}"]`)!.click();
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe("/bibliotheque/tanakh/b"));
    expect(useStudyDesk().besideKey.value).toBe("a");
    unregister();
  });

  it("the book being read is not opened again", async () => {
    const { body, unregister } = await table();
    const open = body.querySelector<HTMLElement>("[data-table-key='a']")!;
    expect(open.getAttribute("aria-current")).toBe("true");
    open.click();
    expect(capture).not.toHaveBeenCalled();
    unregister();
  });
});
