import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RouteLocationNormalized } from "vue-router";

/** The book is asked for beside the code of its page (router/warmText.ts), and once. */
const { fetchTextResponse } = vi.hoisted(() => ({ fetchTextResponse: vi.fn() }));
vi.mock("../services/offlineTextStore", () => ({ fetchTextResponse }));

const to = (params: Record<string, string>) => ({ params }) as unknown as RouteLocationNormalized;

describe("the book of a page about to open", () => {
  beforeEach(() => {
    vi.resetModules();
    fetchTextResponse.mockReset();
    fetchTextResponse.mockImplementation(async () => new Response(JSON.stringify({ he: [] })));
  });

  it("is asked for once, with the chapters of the Talmud, for the page as well", async () => {
    const { warmTextOf } = await import("../router/warmText");
    const { entryByCorpusSlug } = await import("../content/etudeTexts");
    const { loadText } = await import("../services/textService");
    warmTextOf(to({ corpus: "talmud", slug: "berakhot" }));
    await loadText(entryByCorpusSlug("talmud", "berakhot")!);
    expect(fetchTextResponse.mock.calls.map(([path]) => path).sort()).toEqual([
      "/texts/talmud-chapters.json",
      "/texts/talmud/berakhot.json",
    ]);
  });

  it("says nothing of a failure nor of an unknown text: the page does", async () => {
    fetchTextResponse.mockRejectedValue(new TypeError("Failed to fetch"));
    const { warmTextOf } = await import("../router/warmText");
    warmTextOf(to({ corpus: "talmud", slug: "berakhot" }));
    warmTextOf(to({ corpus: "talmud", slug: "nothing-of-the-kind" }));
    await new Promise((resolve) => setTimeout(resolve));
    expect(fetchTextResponse).toHaveBeenCalledTimes(2);
  });
});
