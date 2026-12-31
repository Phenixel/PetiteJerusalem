/**
 * Recognise a hashed lazy chunk that has become unreachable, whatever the
 * browser that reports it.
 *
 * After a deployment the chunks change hash: a tab left open on the previous
 * version asks for a file that no longer exists. The hosting does not answer
 * 404 for all that, since the SPA rewrite serves app.html (see firebase.json):
 * the browser receives a 200 of type text/html where it expected JavaScript.
 * Hence three families of messages, depending on whether the browser refuses
 * the file before or after receiving it, and on what it was asking for:
 *
 *  - the module is judged missing: "Failed to fetch dynamically imported
 *    module" (Chrome), "error loading dynamically imported module"
 *    (Firefox), "Importing a module script failed" (Safari);
 *  - the module arrives, but with the wrong MIME type: "'text/html' is not a
 *    valid JavaScript MIME type." (Safari), "Expected a JavaScript module
 *    script but the server responded with a MIME type of "text/html""
 *    (Chrome), "blocked because of a disallowed MIME type" (Firefox);
 *  - it is not the module itself that is missing but the stylesheet that
 *    comes with it: "Unable to preload CSS for /assets/<name>.css". This one
 *    is Vite's own wording, not the browser's: its preload helper adds a
 *    <link rel="stylesheet"> for every CSS dependency of the chunk and
 *    rejects on the link's `error` event (vite/dist/node, `preload`), which a
 *    stylesheet served as text/html raises. The path it quotes is relative to
 *    the site's base, with no origin.
 *
 * Only the first family was recognised at first. The second was observed in
 * production on 24/09/2026 on Safari iOS: not being recognised, it left the
 * visitor in front of a page that never finishes loading, without the reload
 * that would have repaired it. The third was observed on 13/12/2026 at
 * 23:00 UTC+1, on Mobile Safari (iOS 18.7, v4.1.0), on
 * /bibliotheque/tehilim/20, a few minutes after the evening's releases: the
 * CSS of the chiourim block of the reader (ChiourTrackRow-CcrlupWu.css, a
 * dependency of the TexteChiourim chunk the page imports with
 * defineAsyncComponent) could not be loaded, and the block stayed away
 * without anything being reloaded.
 */
const CHUNK_ERROR_PATTERNS: RegExp[] = [
  /dynamically imported module/i,
  /Importing a module script failed/i,
  /is not a valid JavaScript MIME type/i,
  /Expected a JavaScript module script/i,
  /disallowed MIME type/i,
  /Unable to preload CSS for/i,
];

/** Le message porté par une erreur, quelle que soit sa forme. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Vrai si l'erreur dit qu'un module hashé n'a pas pu être chargé. */
export function isChunkLoadError(error: unknown): boolean {
  const message = messageOf(error);
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

/**
 * A file quoted in two shapes, because Vite's CSS message gives a path and not
 * an address: a full URL (the browsers' messages) or a path from the root of
 * the site (`/assets/<name>.css`, built from the base in the preload helper).
 */
const CHUNK_FILE_PATTERN = /(?:https?:\/\/\S+?|\/(?:\S*\/)?)([\w.-]+\.(?:js|mjs|css))/;

/** The file the message quotes, for the tracking; null when it quotes none. */
export function chunkNameFrom(error: unknown): string | null {
  return messageOf(error).match(CHUNK_FILE_PATTERN)?.[1] ?? null;
}

/**
 * The parameter that carries the reload meant to repair a missing chunk past
 * any cache that stores whole documents.
 *
 * Every page of the site is served `no-cache` (firebase.json), so a plain
 * `location.reload()` revalidates it and comes back naming the chunks of the
 * release online. Two families of pages are not: those built by the
 * `socialPreview` function (`/share-reading/session/**`, `/chiourim/**`),
 * which the CDN is told to keep (`s-maxage`, and `stale-while-revalidate`
 * until this change). Their HTML names hashed chunks all the same: once a
 * release has deleted those files, the reload is answered from the very copy
 * that named them, the page breaks again, and the guard of `claimReload()`
 * refuses a second reload within the minute. The visitor stays in front of a
 * broken page, which is what was observed on `/share-reading/session/` on
 * 27/12/2026 (a page that failed again 20 s after its reload) and on
 * 30/12/2026.
 *
 * A parameter the cache holds no entry for forces it to ask the origin again.
 * The same trick is used in refresh-seo.yml, which reads `/sitemap.xml?cb=...`
 * to get past this very CDN. It leaves the address as soon as the page is
 * served (`hrefWithoutReloadParam`), so it reaches neither a shared link nor
 * the tracking.
 */
export const CHUNK_RELOAD_PARAM = "pj-reload";

/** The query of an address, its own parameter taken out, the rest untouched. */
function queryWithout(search: string): string {
  return search
    .replace(/^\?/, "")
    .split("&")
    .filter((pair) => pair !== "" && pair.split("=")[0] !== CHUNK_RELOAD_PARAM)
    .join("&");
}

/**
 * The address to reload to repair `href`, which no stored copy can answer.
 * Returns null when the address cannot be read: the caller then reloads
 * plainly rather than going nowhere.
 *
 * The other parameters are carried over as they were written, not read and
 * written again: `URLSearchParams` would give back a space as `+` where the
 * address had `%20`, and the router reads that `+` as a plus.
 */
export function reloadUrlFor(href: string, now: number): string | null {
  try {
    const url = new URL(href);
    const kept = queryWithout(url.search);
    url.search = `${kept ? `${kept}&` : ""}${CHUNK_RELOAD_PARAM}=${now}`;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * The same address without that parameter, or null when it carries none (the
 * ordinary case: nothing to rewrite). The hash is kept, since the reader's
 * place travels in it, and so is the writing of the other parameters.
 */
export function hrefWithoutReloadParam(href: string): string | null {
  try {
    const url = new URL(href);
    const kept = queryWithout(url.search);
    if (kept === url.search.replace(/^\?/, "")) return null;
    url.search = kept;
    return url.toString();
  } catch {
    return null;
  }
}
