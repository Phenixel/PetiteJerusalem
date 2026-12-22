/**
 * The oldest Android WebView the app opens in (its Chrome version).
 *
 * Below 99, `@layer` does not exist: the whole stylesheet is thrown away, and
 * the app is a page of bare text. Between 99 and 110 it works with plain
 * colors in the place of the mixed ones. Nobody is left behind for good: the
 * WebView updates from the Play Store on every Android the app installs on (7
 * and above), and that is what the page says.
 */
export const MIN_WEBVIEW_VERSION = 99;

/** The page shown below it, in native/web/, copied next to index.html. */
export const WEBVIEW_PAGE = "webview.html";
