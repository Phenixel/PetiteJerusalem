import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, type Component } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import fr from "../locales/fr";
import { runToastAction, useToast } from "../composables/useToast";
import StudyPage from "../views/StudyPage.vue";
import BookmarksPage from "../views/Library/BookmarksPage.vue";

// The way to the bookmarks: a button on the library, only when there is one
// to find, then a page where each book leads to its verse.

vi.mock("../services/authService", () => ({
  authService: { onAuthChanged: () => () => {} },
}));

// The look at a verse reads the text file: Avot 2, its fourth michna.
vi.mock("../services/textService", async (original) => ({
  ...(await original<typeof import("../services/textService")>()),
  loadText: async () => ({
    title: "Avot",
    type: "Mishna",
    sections: [{ index: 2, label: "Chapitre 2", he: ["א", "ב", "ג", "רבן גמליאל אומר"] }],
  }),
  translationLangs: async () => [],
}));

const PAGE = "/bibliotheque/marque-pages";
const mounted: { unmount: () => void }[] = [];

async function mount(view: Component, path: string): Promise<HTMLElement> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:all(.*)*", component: { render: () => null } }],
  });
  await router.push(path);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const app = createApp({ render: () => h(view) });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.use(router);
  app.mount(host);
  mounted.push(app);
  await nextTick();
  return host;
}

function place(textId: string, section: number | null, line: number, at: number): object {
  const id = `${textId}#${section ?? 0}#${line}`;
  return { id, textId, section, line, path: "/x", label: "x", at };
}

describe("the bookmarks, from the library", () => {
  beforeEach(() => {
    localStorage.clear();
    // jsdom does not scroll.
    Element.prototype.scrollTo = () => {};
  });
  afterEach(() => {
    mounted.splice(0).forEach((app) => app.unmount());
    document.body.innerHTML = "";
  });

  it("offers no button as long as no bookmark was placed", async () => {
    const host = await mount(StudyPage, "/bibliotheque");
    expect(host.querySelector(`a[href="${PAGE}"]`)).toBeNull();
  });

  it("offers the button from the first bookmark on", async () => {
    localStorage.setItem("pj-bookmarks", JSON.stringify([place("78", 2, 3, 1)]));
    const host = await mount(StudyPage, "/bibliotheque");
    expect(host.querySelector(`a[href="${PAGE}"]`)?.textContent).toContain("Voir mes marque-pages");
  });

  it("shows the books, each one leading to its verse", async () => {
    localStorage.setItem(
      "pj-bookmarks",
      JSON.stringify([place("78", 2, 3, 1), place("125", null, 4, 2)]),
    );
    const host = await mount(BookmarksPage, PAGE);
    const books = [...host.querySelectorAll<HTMLAnchorElement>("a[data-book]")];
    expect(books.map((book) => book.getAttribute("href"))).toEqual([
      expect.stringMatching(/^\/bibliotheque\/tehilim\/.+\?verset=4$/),
      expect.stringMatching(/^\/bibliotheque\/michna\/.+\/2\?verset=3$/),
    ]);
    expect(books[1].getAttribute("aria-label")).toContain("michna 4");
  });

  it("says so when there is nothing to show", async () => {
    const host = await mount(BookmarksPage, PAGE);
    expect(host.querySelector("a[data-book]")).toBeNull();
    expect(host.textContent).toContain(fr.study.bookmarks.empty);
  });

  it("takes a book away from the keyboard, and « Annuler » puts it back", async () => {
    localStorage.setItem(
      "pj-bookmarks",
      JSON.stringify([place("78", 2, 3, 1), place("125", null, 4, 2)]),
    );
    const host = await mount(BookmarksPage, PAGE);
    const psalm = host.querySelector<HTMLAnchorElement>('a[data-book="125#0#4"]')!;
    psalm.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
    await nextTick();
    expect(
      [...host.querySelectorAll("a[data-book]")].map((a) => a.getAttribute("data-book")),
    ).toEqual(["78#2#3"]);
    const { toasts } = useToast();
    const message = toasts.value.at(-1)!;
    expect(message.message).toBe(fr.textReading.bookmarkRemoved);
    runToastAction(message.id);
    await nextTick();
    expect(host.querySelectorAll("a[data-book]")).toHaveLength(2);
  });

  it("opens a book a little on its verse, from its context menu", async () => {
    localStorage.setItem("pj-bookmarks", JSON.stringify([place("78", 2, 3, 1)]));
    const host = await mount(BookmarksPage, PAGE);
    host
      .querySelector("a[data-book]")!
      .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect(document.body.querySelector(".leaf-he")?.textContent).toBe("רבן גמליאל אומר"),
    );
    const leaf = document.body.querySelector(".leaf")!;
    expect(leaf.textContent).toContain(fr.study.bookmarks.openAt);
    [...leaf.querySelectorAll("button")]
      .find((button) => button.textContent?.includes(fr.study.bookmarks.remove))!
      .click();
    await nextTick();
    expect(host.querySelector("a[data-book]")).toBeNull();
  });
});
