import { describe, expect, it, vi } from "vitest";

/**
 * Offline, the reader offers a translation only where the device holds it:
 * the index of the translations travels with the app, and without this it
 * would offer, for a book never downloaded, a translation that cannot open.
 */

const { onDevice } = vi.hoisted(() => ({ onDevice: new Set<string>() }));

vi.mock("../services/offlineTextStore", () => ({
  fetchTextResponse: () =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          files: {
            "/texts/tanakh/264.json": ["en", "fr"],
            "/texts/mishna/avot.json": ["en", "fr"],
          },
        }),
      ),
    ),
  // Offline, as the app would see it: only what the device holds reads.
  readableNow: (path: string) => onDevice.has(path),
}));

describe("translations offered offline", () => {
  it("are those downloaded with the book", async () => {
    const { translationLangsOfPath } = await import("../services/textService");
    onDevice.add("/texts/traductions/fr/tanakh/264.json");
    expect(await translationLangsOfPath("/texts/tanakh/264.json")).toEqual(["fr"]);
    expect(await translationLangsOfPath("/texts/mishna/avot.json")).toEqual([]);
  });
});
