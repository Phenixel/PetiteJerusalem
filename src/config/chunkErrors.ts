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
