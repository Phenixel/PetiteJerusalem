import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The downloaded texts on the disk of the phone.
 *
 * - A new version used to be written straight over the good copy: a captive
 *   portal, a cut transfer, and the book was gone. It now arrives beside its
 *   place, and only takes it once checked.
 * - The native HTTP layer waits ten minutes by default on iOS: a silent site
 *   kept a book on its skeleton although an older copy was on the phone.
 * - iOS backed the texts up to iCloud. They move out, once.
 */

const { state, httpGet, transfer } = vi.hoisted(() => ({
  state: { platform: "android" },
  httpGet: vi.fn(),
  transfer: vi.fn(),
}));

const preferences = new Map<string, string>();
/** How many times the index was written. */
let indexWrites = 0;
/** The disk: "DIRECTORY/path" to content. */
const disk = new Map<string, string>();

const missing = (path: string) =>
  Object.assign(new Error(`'${path}' does not exist.`), { code: "OS-PLUG-FILE-0008" });

vi.mock("@capacitor/preferences", () => ({
  Preferences: {
    get: ({ key }: { key: string }) => Promise.resolve({ value: preferences.get(key) ?? null }),
    set: ({ key, value }: { key: string; value: string }) => {
      if (key === "offline-texts:manifest") indexWrites++;
      preferences.set(key, value);
      return Promise.resolve();
    },
  },
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => true,
    getPlatform: () => state.platform,
    convertFileSrc: (uri: string) => uri,
  },
  CapacitorHttp: { get: httpGet },
}));
vi.mock("@capacitor/filesystem", () => {
  const under = (prefix: string) => [...disk.keys()].filter((k) => k.startsWith(`${prefix}/`));
  return {
    Directory: { Data: "DATA", LibraryNoCloud: "LIBRARY_NO_CLOUD" },
    Filesystem: {
      mkdir: vi.fn(() => Promise.resolve()),
      getUri: ({ directory, path }: { directory: string; path: string }) =>
        Promise.resolve({ uri: `file:///${directory}/${path}` }),
      stat: ({ directory, path }: { directory: string; path: string }) => {
        const key = `${directory}/${path}`;
        if (disk.has(key)) return Promise.resolve({ size: disk.get(key)!.length });
        return under(key).length > 0 ? Promise.resolve({ size: 0 }) : Promise.reject(missing(path));
      },
      deleteFile: ({ directory, path }: { directory: string; path: string }) =>
        disk.delete(`${directory}/${path}`) ? Promise.resolve() : Promise.reject(missing(path)),
      rmdir: ({ directory, path }: { directory: string; path: string }) => {
        under(`${directory}/${path}`).forEach((key) => disk.delete(key));
        return Promise.resolve();
      },
      rename: (o: { directory: string; from: string; toDirectory: string; to: string }) => {
        const from = `${o.directory}/${o.from}`;
        const to = `${o.toDirectory}/${o.to}`;
        const moved = disk.has(from) ? [from] : under(from);
        if (moved.length === 0) return Promise.reject(missing(o.from));
        for (const key of moved) {
          disk.set(to + key.slice(from.length), disk.get(key)!);
          disk.delete(key);
        }
        return Promise.resolve();
      },
    },
  };
});
vi.mock("@capacitor/file-transfer", () => ({ FileTransfer: { downloadFile: transfer } }));

const BOOK = "/texts/talmud/berakhot.json";
const OLD = '{"title":"Berakhot"}';
const NEW = '{"title":"Berakhot, corrected"}';

async function fingerprint(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 12);
}

/** The site: the fingerprints it announces, and what it answers for a text. */
function siteAnnounces(files: Record<string, string>): void {
  httpGet.mockImplementation(({ url }: { url: string }) =>
    url.includes("/texts/manifest.json")
      ? Promise.resolve({ status: 200, data: JSON.stringify({ files }) })
      : new Promise(() => {}),
  );
}

/** What the next transfers write on the disk. */
function transfersGive(text: string): void {
  transfer.mockImplementation(({ path }: { path: string }) => {
    disk.set(path.replace("file:///", ""), text);
    return Promise.resolve();
  });
}

function onDevice(text: string, hash: string, directory = "DATA"): void {
  disk.set(`${directory}${BOOK}`, text);
  preferences.set(
    "offline-texts:manifest",
    JSON.stringify({
      files: { [BOOK]: { size: 10, downloadedAt: "2026-01-01", version: "2", hash } },
    }),
  );
}

/** A launch of the app: the service starts from scratch. */
async function launch() {
  vi.resetModules();
  return import("../services/offlineTextStore");
}

const leftovers = () => [...disk.keys()].filter((key) => key.includes("texts-incoming"));

beforeEach(() => {
  state.platform = "android";
  preferences.clear();
  disk.clear();
  indexWrites = 0;
  httpGet.mockReset();
  transfer.mockReset();
  vi.useRealTimers();
  vi.stubGlobal("fetch", (url: string) => {
    const content = disk.get(String(url).replace("file:///", ""));
    return Promise.resolve(
      content === undefined ? new Response("", { status: 404 }) : new Response(content),
    );
  });
});

describe("a new version of a downloaded text", () => {
  it("takes the place of the previous one once checked", async () => {
    onDevice(OLD, await fingerprint(OLD));
    siteAnnounces({ [BOOK]: await fingerprint(NEW) });
    transfersGive(NEW);
    const { downloadFile, downloadManifest } = await launch();
    await downloadFile(BOOK);
    expect(disk.get(`DATA${BOOK}`)).toBe(NEW);
    expect(downloadManifest.value.files[BOOK].hash).toBe(await fingerprint(NEW));
    expect(leftovers()).toEqual([]);
  });

  it.each([
    ["the sign-in page of a captive portal", "<html>Connect to the Wi-Fi</html>"],
    ["a file cut halfway", NEW.slice(0, 12)],
    ["JSON that is not this text", '{"error":"not found"}'],
  ])("%s leaves the previous copy in place, readable", async (_what, received) => {
    onDevice(OLD, await fingerprint(OLD));
    siteAnnounces({ [BOOK]: await fingerprint(NEW) });
    transfersGive(received);
    const { downloadFile, isDownloaded } = await launch();
    await expect(downloadFile(BOOK)).rejects.toThrow();
    expect(disk.get(`DATA${BOOK}`)).toBe(OLD);
    expect(isDownloaded(BOOK)).toBe(true);
    expect(leftovers()).toEqual([]);
  });

  it("a transfer that fails leaves the previous copy in place", async () => {
    onDevice(OLD, await fingerprint(OLD));
    siteAnnounces({ [BOOK]: await fingerprint(NEW) });
    transfer.mockImplementation(({ path }: { path: string }) => {
      disk.set(path.replace("file:///", ""), NEW.slice(0, 5));
      return Promise.reject(new Error("Error during file transfer"));
    });
    const { downloadFile } = await launch();
    await expect(downloadFile(BOOK)).rejects.toThrow("Error during file transfer");
    expect(disk.get(`DATA${BOOK}`)).toBe(OLD);
    expect(leftovers()).toEqual([]);
  });

  it("published since the launch: the fingerprints are asked again, not refused", async () => {
    siteAnnounces({ [BOOK]: await fingerprint(OLD) });
    const { downloadFile, downloadManifest, ensureManifestLoaded } = await launch();
    await ensureManifestLoaded();
    transfer.mockImplementation(async ({ path }: { path: string }) => {
      siteAnnounces({ [BOOK]: await fingerprint(NEW) });
      disk.set(path.replace("file:///", ""), NEW);
    });
    await downloadFile(BOOK);
    expect(downloadManifest.value.files[BOOK].hash).toBe(await fingerprint(NEW));
  });

  it("what the previous launch left unfinished is swept away", async () => {
    disk.set("DATA/texts-incoming/1-1.part", "half of a book");
    siteAnnounces({ [BOOK]: await fingerprint(NEW) });
    transfersGive(NEW);
    const { downloadFile } = await launch();
    await downloadFile(BOOK);
    expect(leftovers()).toEqual([]);
  });
});

describe("a site that does not answer", () => {
  it("opens the older copy after a few seconds", async () => {
    // An older format: the copy is only a fallback.
    onDevice(OLD, await fingerprint(OLD));
    preferences.set(
      "offline-texts:manifest",
      preferences.get("offline-texts:manifest")!.replace('"version":"2"', '"version":"1"'),
    );
    httpGet.mockReturnValue(new Promise(() => {}));
    const { fetchTextResponse, ensureManifestLoaded } = await launch();
    await ensureManifestLoaded();
    vi.useFakeTimers();
    const reading = fetchTextResponse(BOOK).then((res) => res.text());
    await vi.advanceTimersByTimeAsync(3000);
    vi.useRealTimers();
    expect(await reading).toBe(OLD);
  });

  // A commentary downloaded before it was translated waited for a translation
  // as long as a text that is not there at all.
  it("reads a downloaded text without its translation after a few seconds", async () => {
    onDevice(OLD, await fingerprint(OLD));
    httpGet.mockReturnValue(new Promise(() => {}));
    const { fetchCompanionResponse } = await launch();
    vi.useFakeTimers();
    const outcome = (of: string) =>
      Promise.race([
        fetchCompanionResponse("/texts/traductions/fr/talmud/berakhot.json", of).catch(
          (error: Error) => error.name,
        ),
        new Promise((resolve) => setTimeout(() => resolve("still waiting"), 3000)),
      ]);
    const beside = outcome(BOOK);
    const alone = outcome("/texts/talmud/chabbat.json");
    await vi.advanceTimersByTimeAsync(3100);
    vi.useRealTimers();
    expect(await beside).toBe("TimeoutError");
    expect(await alone).toBe("still waiting");
  });

  it("gives up on a text that is not on the phone, instead of waiting for ever", async () => {
    httpGet.mockReturnValue(new Promise(() => {}));
    const { fetchTextResponse, ensureManifestLoaded } = await launch();
    await ensureManifestLoaded();
    vi.useFakeTimers();
    const reading = fetchTextResponse(BOOK).catch((error: Error) => error.name);
    await vi.advanceTimersByTimeAsync(90_000);
    vi.useRealTimers();
    expect(await reading).toBe("TimeoutError");
  });

  it("tells the native layer how long to wait, for every request", async () => {
    siteAnnounces({ [BOOK]: await fingerprint(NEW) });
    transfersGive(NEW);
    const { downloadFile } = await launch();
    await downloadFile(BOOK);
    for (const [options] of [...httpGet.mock.calls, ...transfer.mock.calls]) {
      expect(options.connectTimeout).toBeLessThanOrEqual(30_000);
      expect(options.readTimeout).toBeLessThanOrEqual(30_000);
    }
  });
});

describe("the backup of the phone", () => {
  it("iOS: the texts leave the folder iCloud backs up, once, and still open", async () => {
    state.platform = "ios";
    onDevice(OLD, await fingerprint(OLD));
    const first = await launch();
    expect(await (await first.fetchTextResponse(BOOK)).text()).toBe(OLD);
    expect([...disk.keys()]).toEqual([`LIBRARY_NO_CLOUD${BOOK}`]);

    const second = await launch();
    expect(await (await second.fetchTextResponse(BOOK)).text()).toBe(OLD);
  });

  it("iOS: a move that fails leaves the texts readable where they are", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    state.platform = "ios";
    onDevice(OLD, await fingerprint(OLD));
    const { Filesystem } = await import("@capacitor/filesystem");
    vi.spyOn(Filesystem, "rename").mockRejectedValueOnce(new Error("disk busy"));
    const { fetchTextResponse } = await launch();
    expect(await (await fetchTextResponse(BOOK)).text()).toBe(OLD);
    expect(disk.has(`DATA${BOOK}`)).toBe(true);
  });

  it("a restored phone has the index without the texts: nothing passes for downloaded", async () => {
    onDevice(OLD, await fingerprint(OLD));
    disk.clear();
    const { ensureManifestLoaded, isDownloaded } = await launch();
    await ensureManifestLoaded();
    expect(isDownloaded(BOOK)).toBe(false);
  });
});

describe("the index of a batch", () => {
  const books = Array.from({ length: 45 }, (_, i) => `/texts/talmud/book-${i}.json`);

  it("is written every few files and at the end, not after each file", async () => {
    siteAnnounces({});
    transfersGive(NEW);
    const { batchIndexWrites, downloadFile } = await launch();
    await batchIndexWrites(async () => {
      for (const book of books) await downloadFile(book);
    });
    expect(indexWrites).toBe(3);
    const index = JSON.parse(preferences.get("offline-texts:manifest")!);
    expect(Object.keys(index.files)).toHaveLength(45);
  });

  it("is written even when the batch breaks off", async () => {
    siteAnnounces({});
    transfersGive(NEW);
    const { batchIndexWrites, downloadFile } = await launch();
    await expect(
      batchIndexWrites(async () => {
        await downloadFile(books[0]);
        throw new Error("no space left");
      }),
    ).rejects.toThrow("no space left");
    expect(preferences.get("offline-texts:manifest")).toContain(books[0]);
  });

  it("outside a batch, is written at once", async () => {
    siteAnnounces({});
    transfersGive(NEW);
    const { downloadFile } = await launch();
    await downloadFile(books[0]);
    expect(indexWrites).toBe(1);
  });
});
