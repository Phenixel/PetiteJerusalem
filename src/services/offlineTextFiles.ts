import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { FileTransfer } from "@capacitor/file-transfer";
import { Preferences } from "@capacitor/preferences";

/**
 * The downloaded texts on the disk of the phone (native app only): where they
 * live, how a new version takes the place of the previous one, and what is
 * cleaned up. The index of what is downloaded is offlineTextStore's.
 */

/** Everything the app downloads lives in this folder, like the site's paths. */
const TEXTS_DIR = "texts";

/**
 * Where a file arrives before taking its place. A sibling of TEXTS_DIR, on the
 * same volume, so that the move is a rename: the reader never sees half a
 * file. The plugin deletes the previous copy just before the rename, and the
 * new one has been checked by then.
 */
const INCOMING_DIR = "texts-incoming";

/** A phone that receives nothing for this long has lost the site. */
const TRANSFER_TIMEOUT_MS = 30_000;

/** Set once the texts have left the folder iCloud backs up (iOS). */
const MOVED_KEY = "offline-texts:out-of-backup";

/** The code of `@capacitor/filesystem` for a path that does not exist. */
const NOT_FOUND = "OS-PLUG-FILE-0008";

function isNotFound(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === NOT_FOUND;
}

/** "/texts/talmud/berakhot.json" becomes "texts/talmud/berakhot.json". */
function localPath(webPath: string): string {
  return webPath.replace(/^\//, "");
}

async function exists(directory: Directory, path: string): Promise<boolean> {
  try {
    await Filesystem.stat({ directory, path });
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
}

/**
 * iOS: the texts used to live in Documents, which iCloud backs up. Up to
 * 250 MB that the app can download again counted in the person's 5 GB, and
 * Apple asks not to put such files there. They move once, as a folder: a
 * rename, whatever their number.
 *
 * A move that fails leaves them where they are, readable, until the next
 * launch tries again.
 */
async function chooseDirectory(): Promise<Directory> {
  if (Capacitor.getPlatform() !== "ios") return Directory.Data;
  try {
    const { value } = await Preferences.get({ key: MOVED_KEY });
    if (value === null) {
      if (await exists(Directory.Data, TEXTS_DIR)) {
        // Creates the parent folder on the way; swept away just after.
        await Filesystem.mkdir({
          directory: Directory.LibraryNoCloud,
          path: INCOMING_DIR,
          recursive: true,
        }).catch(() => {
          // Already there.
        });
        await Filesystem.rename({
          directory: Directory.Data,
          from: TEXTS_DIR,
          toDirectory: Directory.LibraryNoCloud,
          to: TEXTS_DIR,
        });
      }
      await Preferences.set({ key: MOVED_KEY, value: "1" });
    }
    return Directory.LibraryNoCloud;
  } catch (error) {
    console.warn("The texts stay in the backed-up folder for now:", error);
    return Directory.Data;
  }
}

let ready: Promise<Directory> | null = null;

/** The folder of the texts, once per launch, and the leftovers swept away. */
function textsDirectory(): Promise<Directory> {
  ready ??= (async () => {
    const directory = await chooseDirectory();
    // Downloads the previous launch did not finish (app closed, no battery).
    await Filesystem.rmdir({ directory, path: INCOMING_DIR, recursive: true }).catch(() => {
      // Nothing left behind.
    });
    return directory;
  })();
  return ready;
}

/**
 * Has the phone lost the folder of the texts, while the index still lists
 * some? That is what a phone restored from a backup looks like: the texts are
 * kept out of it, the index can be in it. Only a definite « does not exist »
 * counts.
 */
export async function textsAreGone(): Promise<boolean> {
  try {
    return !(await exists(await textsDirectory(), TEXTS_DIR));
  } catch {
    return false;
  }
}

async function readAt(directory: Directory, path: string): Promise<Response | null> {
  const { uri } = await Filesystem.getUri({ directory, path });
  const res = await fetch(Capacitor.convertFileSrc(uri));
  return res.ok ? res : null;
}

/** The downloaded copy of a text, null when there is none. */
export async function readTextFile(webPath: string): Promise<Response | null> {
  return readAt(await textsDirectory(), localPath(webPath));
}

export async function deleteTextFile(webPath: string): Promise<void> {
  await Filesystem.deleteFile({
    directory: await textsDirectory(),
    path: localPath(webPath),
  }).catch(() => {
    // Already gone from the disk.
  });
}

/** A file that has arrived, and has not taken its place yet. */
export interface IncomingFile {
  /** Its content, null when it cannot be read back. */
  text: string | null;
  /** Its weight, in bytes. */
  size: number;
  /** Takes the place of the previous copy. */
  keep(): Promise<void>;
  /** Goes away, the previous copy stays. */
  drop(): Promise<void>;
}

let arrivals = 0;

/** Downloads a text beside its place: `keep` puts it there, once checked. */
export async function receiveTextFile(webPath: string, url: string): Promise<IncomingFile> {
  const directory = await textsDirectory();
  // A name of its own: the same text can be asked for twice at once.
  const incoming = `${INCOMING_DIR}/${Date.now()}-${++arrivals}.part`;
  await Filesystem.mkdir({ directory, path: INCOMING_DIR, recursive: true }).catch(() => {
    // Already there.
  });
  const drop = () =>
    Filesystem.deleteFile({ directory, path: incoming }).catch(() => {
      // Never written.
    });

  try {
    const { uri } = await Filesystem.getUri({ directory, path: incoming });
    await FileTransfer.downloadFile({
      url,
      path: uri,
      connectTimeout: TRANSFER_TIMEOUT_MS,
      readTimeout: TRANSFER_TIMEOUT_MS,
    });
    const { size } = await Filesystem.stat({ directory, path: incoming });
    const copy = await readAt(directory, incoming).catch(() => null);
    const text = copy ? await copy.text().catch(() => null) : null;
    return { text, size, drop, keep: () => putInPlace(directory, incoming, localPath(webPath)) };
  } catch (error) {
    await drop();
    throw error;
  }
}

async function putInPlace(directory: Directory, from: string, to: string): Promise<void> {
  const folder = to.split("/").slice(0, -1).join("/");
  if (folder) {
    await Filesystem.mkdir({ directory, path: folder, recursive: true }).catch(() => {
      // Already there.
    });
  }
  await Filesystem.rename({ directory, from, to, toDirectory: directory });
}
