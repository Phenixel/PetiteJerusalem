import { computed, ref, watch } from "vue";
import type { Session } from "../models/models";
import { sessionService } from "../services/sessionService";
import type { SessionPage } from "../services/firestoreService";

/**
 * The sessions of the sharing home, read in pieces instead of the whole
 * collection: the ongoing ones page by page, the perpetual chain, and, once
 * the visitor is known, the ones they created.
 *
 * What a reader takes part in cannot be asked for: their bookings are inside
 * the sessions. A signed-in reader therefore gets every ongoing session
 * (`setReader`), and so does a search, which would otherwise answer « aucune
 * session » ("no session") for one that is simply on the next page.
 */
export function useSessionFeed(options: {
  /** How many of the loaded sessions the public list shows. */
  listed: (sessions: Session[]) => number;
}) {
  /** The public list opens with at least this many cards, when there are. */
  const FIRST_CARDS = 12;

  const byId = ref(new Map<string, Session>());
  const sessions = computed(() => sessionService.sortSessionsByDate([...byId.value.values()]));
  const next = ref<SessionPage["next"]>(null);
  const isLoading = ref(true);
  const isLoadingMore = ref(false);
  /** The public list could not be read. */
  const error = ref<unknown>(null);
  /** The reader's own sessions could not be read. */
  const readerError = ref<unknown>(null);
  const readerId = ref<string | null>(null);
  /** Everything about the reader is there: what they created and take part in. */
  const readerReady = ref(false);

  const hasMore = computed(() => next.value !== null);

  function add(found: Session[]): void {
    const merged = new Map(byId.value);
    for (const session of found) merged.set(session.id, session);
    byId.value = merged;
  }

  const replace = (session: Session): void => add([session]);

  let pageRead: Promise<void> | null = null;
  /** One more page. Two calls at once share the same read. */
  function readPage(): Promise<void> {
    pageRead ??= (async () => {
      try {
        const page = await sessionService.getOngoingSessions(next.value);
        add(page.sessions);
        next.value = page.next;
      } finally {
        pageRead = null;
      }
    })();
    return pageRead;
  }

  async function readAll(): Promise<void> {
    while (next.value) await readPage();
  }

  async function readForReader(uid: string): Promise<void> {
    const [created] = await Promise.all([sessionService.getSessionsCreatedBy(uid), readAll()]);
    if (readerId.value !== uid) return;
    add(created);
    readerReady.value = true;
  }

  /** First read, and the retry button. */
  async function load(): Promise<void> {
    isLoading.value = true;
    error.value = null;
    try {
      const [perpetual] = await Promise.all([
        // The chain has its own card: without it the list still stands.
        sessionService.getPerpetualSession().catch(() => null),
        readPage(),
      ]);
      if (perpetual) add([perpetual]);
      // A page may hold nothing but sessions closed early or hidden.
      while (next.value && options.listed(sessions.value) < FIRST_CARDS) await readPage();
    } catch (err) {
      error.value = err;
      isLoading.value = false;
      return;
    }
    // The public list is there: what fails from here on does not hide it.
    // The visitor may change while this one's sessions are read.
    while (readerId.value && !readerReady.value) {
      if (!(await tryReader(readerId.value))) break;
    }
    isLoading.value = false;
  }

  /** The reader's sessions, or `readerError`: retried by load(). */
  async function tryReader(uid: string): Promise<boolean> {
    readerError.value = null;
    try {
      await readForReader(uid);
      return true;
    } catch (err) {
      readerError.value = err;
      return false;
    }
  }

  /** « Afficher plus » ("Show more"), and a search: throws what the read throws. */
  async function loadMore(everything = false): Promise<void> {
    if (!next.value) return;
    isLoadingMore.value = true;
    try {
      await (everything ? readAll() : readPage());
    } finally {
      isLoadingMore.value = false;
    }
  }

  /** The visitor, as the authentication tells it: null without an account. */
  function setReader(uid: string | null): void {
    if (uid === readerId.value) return;
    readerId.value = uid;
    readerReady.value = false;
  }

  // Signed in after the first read: the rest comes without the skeleton.
  watch(readerId, (uid) => {
    if (uid && !isLoading.value && !error.value) void tryReader(uid);
  });

  return {
    sessions,
    isLoading,
    isLoadingMore,
    error,
    readerError,
    hasMore,
    readerReady,
    load,
    loadMore,
    replace,
    setReader,
  };
}
