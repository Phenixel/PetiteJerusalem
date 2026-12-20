import { beforeEach, describe, expect, it } from "vitest";
import { bookmarkShelf, spineTitle } from "../services/bookmarkShelf";

// The books of the bookmarks page (services/bookmarkShelf.ts): those of the
// library, the latest first, each with the address of the very verse that
// was marked.

interface Saved {
  textId: string;
  section: number | null;
  line: number;
  at: number;
  scope?: "daily";
}

function save(...bookmarks: Saved[]): void {
  localStorage.setItem(
    "pj-bookmarks",
    JSON.stringify(
      bookmarks.map((bookmark) => ({
        ...bookmark,
        id: `${bookmark.scope ? "daily:" : ""}${bookmark.textId}#${bookmark.section ?? 0}#${bookmark.line}`,
        // An address an earlier version may have saved: never followed.
        path: "/old-address",
        label: "label",
      })),
    ),
  );
}

describe("the shelf of the bookmarks", () => {
  beforeEach(() => localStorage.clear());

  it("is empty without a bookmark", () => {
    expect(bookmarkShelf()).toEqual([]);
  });

  it("puts the latest bookmark first, whatever the book", () => {
    save(
      { textId: "78", section: 2, line: 3, at: 100 },
      { textId: "125", section: null, line: 3, at: 300 },
      { textId: "2", section: 7, line: 45, at: 200 },
    );
    expect(bookmarkShelf().map((book) => String(book.entry.id))).toEqual(["125", "2", "78"]);
  });

  it("leads to the verse, at the address the catalog gives today", () => {
    save(
      { textId: "78", section: 2, line: 3, at: 2 },
      { textId: "125", section: null, line: 0, at: 1 },
    );
    const [avot, psalm] = bookmarkShelf().map((book) => book.to);
    expect(avot.path).toMatch(/^\/bibliotheque\/michna\/.+\/2$/);
    expect(avot.query).toEqual({ verset: "3" });
    expect(psalm.path).toMatch(/^\/bibliotheque\/tehilim\/[^/]+$/);
    // The first verse too: 0 is a place, not the absence of one.
    expect(psalm.query).toEqual({ verset: "0" });
  });

  it("leaves the daily reading's bookmarks on the daily page", () => {
    // Shown here, they opened in the library reader, which could neither
    // show nor remove them: bookmarks no one could take away.
    save(
      { textId: "78", section: 2, line: 3, at: 1 },
      { textId: "78", section: 2, line: 3, at: 2, scope: "daily" },
      { textId: "264", section: null, line: 77, at: 3, scope: "daily" },
    );
    expect(bookmarkShelf().map(({ id }) => id)).toEqual(["78#2#3"]);
  });

  it("leaves out a text that is no longer in the catalog", () => {
    save({ textId: "999999", section: 1, line: 0, at: 1 });
    expect(bookmarkShelf()).toEqual([]);
  });

  it("writes the spine in the reader's alphabet", () => {
    save(
      { textId: "125", section: null, line: 3, at: 2 },
      { textId: "2", section: 7, line: 1, at: 1 },
    );
    const [psalm, shabbat] = bookmarkShelf().map((book) => book.entry);
    expect(spineTitle(psalm, "fr")).toBe("Tehilim 23");
    expect(spineTitle(psalm, "he")).toMatch(/^תהילים כ.?ג$/);
    expect(spineTitle(shabbat, "he")).toBe("שבת");
    expect(spineTitle(shabbat, "fr")).not.toMatch(/[֐-׿]/);
  });
});
