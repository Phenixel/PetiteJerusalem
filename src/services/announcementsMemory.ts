import {
  ANNOUNCEMENT_KINDS,
  type Announcement,
  type AnnouncementKind,
  type LocalizedText,
} from "./announcements";

/**
 * The announcements the home page showed last, kept on the device.
 *
 * They come from the network, after the page is drawn: the card then pushed
 * everything under it down, on every opening of the app. Read from here, they
 * are in place in the first frame, and what the network brings waits for the
 * next display (see loadHome in useAnnouncements).
 *
 * Nothing personal in it: these texts are public, the same for everyone.
 */
const KEY = "pj_announcements_home";

const asDate = (value: unknown): Date | null => {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const isText = (value: unknown): value is LocalizedText =>
  !!value && typeof (value as { fr?: unknown }).fr === "string";

/** One announcement as it was written, or null if it no longer makes sense. */
function revive(raw: unknown): Announcement | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  if (typeof a.id !== "string" || !isText(a.title) || !isText(a.body)) return null;
  if (!ANNOUNCEMENT_KINDS.includes(a.kind as AnnouncementKind)) return null;
  const link = a.link as Announcement["link"];
  const poll = a.poll as Announcement["poll"];
  return {
    id: a.id,
    kind: a.kind as AnnouncementKind,
    title: a.title,
    body: a.body,
    published: true,
    publishedAt: asDate(a.publishedAt),
    updatedAt: asDate(a.updatedAt),
    link: link && typeof link.url === "string" && isText(link.label) ? link : null,
    version: typeof a.version === "string" ? a.version : null,
    fixedIn: typeof a.fixedIn === "string" ? a.fixedIn : null,
    resolved: a.resolved === true,
    poll: poll && Array.isArray(poll.options) ? poll : null,
    notify: false,
    notifiedAt: null,
  };
}

/** What the device remembers, or null when it has never kept anything. */
export function readHomeMemory(): Announcement[] | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as unknown;
    if (!Array.isArray(raw)) return null;
    return raw.map(revive).filter((a): a is Announcement => a !== null);
  } catch {
    return null; // Storage unavailable or damaged: the network will say.
  }
}

export function writeHomeMemory(items: readonly Announcement[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // Storage full or unavailable: the next opening waits for the network.
  }
}
