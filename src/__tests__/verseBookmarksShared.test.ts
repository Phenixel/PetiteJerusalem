import { beforeEach, describe, expect, it } from "vitest";
import { effectScope } from "vue";
import { useVerseBookmarks } from "../composables/useVerseBookmarks";

/**
 * The daily book shows a psalm twice when it is both chosen and given by the
 * day: two readers of the same text are on the page, and share its bookmark.
 */

const reader = (textId: string) =>
  useVerseBookmarks<string>({
    scope: "daily",
    textId,
    entry: null,
    keyOf: (section, line) => `${section ?? 0}#${line}`,
    pathFor: () => "/bibliotheque/tehilim/tehilim-20",
    labelFor: () => "Tehilim 20",
  });

describe("two readers of the same text on a page", () => {
  beforeEach(() => localStorage.clear());

  it("show the same bookmark, set in one and removed in the other", () => {
    const scope = effectScope();
    scope.run(() => {
      const chosen = reader("122");
      const given = reader("122");
      const other = reader("125");

      expect(chosen.toggleBookmark(null, 3)).toBe(true);
      expect(given.isBookmarked(null, 3)).toBe(true);
      expect(other.bookmarks.value).toEqual([]);

      expect(given.toggleBookmark(null, 3)).toBe(false);
      expect(chosen.bookmarks.value).toEqual([]);
    });
    scope.stop();
  });
});
