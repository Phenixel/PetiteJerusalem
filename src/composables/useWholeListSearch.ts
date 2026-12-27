import { onScopeDispose, watch, type Ref } from "vue";

/** How long the reader stops typing before a read that failed is tried again. */
export const RETRY_AFTER_MS = 600;

/**
 * A search over a list read page by page: it must answer for the whole list,
 * so the rest of it is read as soon as a search starts.
 *
 * That read can fail (a tunnel, a lift). It is then tried again as the search
 * goes on, once per pause and not at each key: without it, the search went on
 * over part of the list until the reader cleared it and began again.
 */
export function useWholeListSearch(options: {
  /** What the reader changes: the words, the filters. */
  search: Ref<unknown>[];
  /** Whether the list is being searched at all. */
  active: Readonly<Ref<boolean>>;
  hasMore: Readonly<Ref<boolean>>;
  /** Reads the rest of the list; false when it could not. */
  readRest: () => Promise<boolean>;
}): void {
  let reading = false;
  let failed = false;
  /** The search changed while the list was being read: a failure is not the end. */
  let changed = false;
  let left = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  async function read(): Promise<void> {
    if (!options.active.value || !options.hasMore.value) return;
    if (reading) {
      changed = true;
      return;
    }
    reading = true;
    changed = false;
    failed = !(await options.readRest());
    reading = false;
    if (failed && changed && !left) readLater();
  }

  function readLater(): void {
    clearTimeout(retry);
    retry = setTimeout(() => void read(), RETRY_AFTER_MS);
  }

  // `hasMore` too: a search can start before the first page of the list is in.
  watch([...options.search, options.hasMore], () => {
    clearTimeout(retry);
    // A search begun anew does not wait for the failure of the one before.
    if (!options.active.value) failed = false;
    if (failed) readLater();
    else void read();
  });
  onScopeDispose(() => {
    left = true;
    clearTimeout(retry);
  });
}
