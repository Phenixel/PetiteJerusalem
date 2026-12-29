import { beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * A downloaded book reads offline as it does online: with its commentaries
 * beside it and its translation under it. Those live in their own files
 * (src/datas/offlineCompanions.json lists them), and downloading the book
 * takes them along, in the language the reader would show.
 */

vi.mock("../config/platform", () => ({ isNativeApp: true, appPlatform: "ios" }));

const { downloaded, downloadFile, removeFile } = vi.hoisted(() => {
  const downloaded = new Set<string>();
  return {
    downloaded,
    downloadFile: vi.fn((path: string) => {
      downloaded.add(path);
      return Promise.resolve();
    }),
    removeFile: vi.fn((path: string) => {
      downloaded.delete(path);
      return Promise.resolve();
    }),
  };
});

vi.mock("../services/offlineTextStore", () => ({
  downloadManifest: { value: { files: {} } },
  ensureManifestLoaded: () => Promise.resolve(),
  isDownloaded: (path: string) => downloaded.has(path),
  isDownloadCurrent: (path: string) => downloaded.has(path),
  readableNow: () => true,
  downloadFile,
  removeFile,
  outdatedDownloads: () => Promise.resolve([]),
}));

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

async function library() {
  const service = await import("../services/offlineLibraryService");
  const book = (path: string) => {
    const found = service.offlineBooks.find((b) => b.path === path);
    if (!found) throw new Error(`No book ${path} in the catalogue`);
    return found;
  };
  return { ...service, book };
}

describe("commentaries and translations downloaded with a book", () => {
  beforeEach(async () => {
    downloaded.clear();
    downloadFile.mockClear();
    removeFile.mockClear();
    const { setTranslationLang } = await import("../composables/useTranslation");
    setTranslationLang("fr");
  });

  it("matches the files of public/texts", () => {
    const script = join(root, "scripts", "offline-companions.mjs");
    expect(() => execFileSync(process.execPath, [script, "--check"])).not.toThrow();
  });

  it("tells what has joined a book since it was downloaded, and its weight alone", async () => {
    const lib = await library();
    const { book, booksWithAdditions, additionPathsOf, remainingBytesOfBook } = lib;
    const bereshit = book("/texts/tanakh/264.json");
    const whole = remainingBytesOfBook(bereshit);
    expect(booksWithAdditions()).toEqual([]);
    // As v4.2.0 left it: the Hebrew and Rashi, before Rashi was translated.
    downloaded.add(bereshit.path).add("/texts/rashi/264.json");
    expect(booksWithAdditions()).toEqual([bereshit]);
    expect(additionPathsOf([bereshit])).toContain("/texts/traductions/fr/rashi/264.json");
    expect(additionPathsOf([bereshit])).not.toContain("/texts/rashi/264.json");
    expect(remainingBytesOfBook(bereshit)).toBeGreaterThan(0);
    expect(remainingBytesOfBook(bereshit)).toBeLessThan(whole);

    await lib.downloadBook(bereshit);
    expect(downloadFile).not.toHaveBeenCalledWith(bereshit.path);
    expect(booksWithAdditions()).toEqual([]);
    expect(remainingBytesOfBook(bereshit)).toBe(0);
  });

  it("downloads a parasha with Rashi and both translations in the reading language", async () => {
    const { book, downloadBook, isBookDownloaded } = await library();
    const bereshit = book("/texts/tanakh/264.json");
    await downloadBook(bereshit);
    expect([...downloaded].sort()).toEqual(
      [
        "/texts/rashi/264.json",
        "/texts/tanakh/264.json",
        "/texts/traductions/fr/rashi/264.json",
        "/texts/traductions/fr/tanakh/264.json",
      ].sort(),
    );
    expect(isBookDownloaded(bereshit)).toBe(true);
  });

  it("downloads a tractate with every chunk of Rashi and Tosafot", async () => {
    const { book, companionPathsOf, downloadBook } = await library();
    const berakhot = book("/texts/talmud/berakhot.json");
    await downloadBook(berakhot);
    const chunks = companionPathsOf(berakhot).filter((p) =>
      p.startsWith("/texts/talmud-meforshim/"),
    );
    expect(chunks.length).toBeGreaterThan(1);
    for (const path of [...chunks, "/texts/traductions/fr/talmud/berakhot.json"]) {
      expect(downloaded.has(path) ? path : `missing ${path}`).toBe(path);
    }
    expect(downloaded.has("/texts/traductions/en/talmud/berakhot.json")).toBe(false);
  });

  it("offers to complete a book downloaded before its companions, without fetching its text again", async () => {
    const { book, downloadBook, isBookDownloaded } = await library();
    const avot = book("/texts/mishna/avot.json");
    downloaded.add(avot.path);
    // Its text still reads offline, but the library sees it incomplete.
    expect(isBookDownloaded(avot)).toBe(false);
    await downloadBook(avot);
    expect(downloadFile).not.toHaveBeenCalledWith(avot.path);
    expect(downloaded.has("/texts/mishna-meforshim/avot.json")).toBe(true);
    expect(isBookDownloaded(avot)).toBe(true);
  });

  it("asks for the other translation after a change of reading language", async () => {
    const { book, downloadBook, isBookDownloaded } = await library();
    const { setTranslationLang } = await import("../composables/useTranslation");
    const bereshit = book("/texts/tanakh/264.json");
    await downloadBook(bereshit);
    setTranslationLang("en");
    expect(isBookDownloaded(bereshit)).toBe(false);
  });

  it("counts an incomplete book as on the device, so that removing everything takes it too", async () => {
    const { book, isBookDownloaded, isBookOnDevice } = await library();
    const avot = book("/texts/mishna/avot.json");
    expect(isBookOnDevice(avot)).toBe(false);
    downloaded.add(avot.path);
    expect(isBookDownloaded(avot)).toBe(false);
    expect(isBookOnDevice(avot)).toBe(true);
    // Only the translation of a language no longer read is left.
    const bereshit = book("/texts/tanakh/264.json");
    downloaded.add("/texts/traductions/en/tanakh/264.json");
    expect(isBookOnDevice(bereshit)).toBe(true);
  });

  it("removes the book with all its companions, in every language", async () => {
    const { book, downloadBook, removeBook } = await library();
    const { setTranslationLang } = await import("../composables/useTranslation");
    const bereshit = book("/texts/tanakh/264.json");
    await downloadBook(bereshit);
    setTranslationLang("en");
    await downloadBook(bereshit);
    await removeBook(bereshit);
    expect([...downloaded]).toEqual([]);
  });

  it("leaves what the app carries for the Tehilim: their Rashi and translation are in its binary", async () => {
    const { book, companionPathsOf, isBookBundled } = await library();
    const tehilim = book("/texts/tehilim.json");
    expect(isBookBundled(tehilim)).toBe(true);
    expect(companionPathsOf(tehilim)).toEqual([]);
  });

  it("drops the companions that arrive after the book was removed", async () => {
    const { book, downloadBook } = await library();
    const avot = book("/texts/mishna/avot.json");
    downloadFile.mockImplementationOnce((path: string) => {
      // The book's text arrives, then it is removed before its commentaries.
      downloaded.add(path);
      return Promise.resolve();
    });
    downloadFile.mockImplementationOnce((path: string) => {
      downloaded.add(path);
      downloaded.delete(avot.path);
      return Promise.resolve();
    });
    await downloadBook(avot);
    expect([...downloaded]).toEqual([]);
  });

  it("weighs a book with what goes with it", async () => {
    const { approxBytesOfBook, book } = await library();
    const berakhot = book("/texts/talmud/berakhot.json");
    const companions = (await import("../datas/offlineCompanions.json")).default as Record<
      string,
      { bytes: number }
    >;
    expect(approxBytesOfBook(berakhot)).toBeGreaterThan(companions[berakhot.path].bytes * 2);
  });
});
