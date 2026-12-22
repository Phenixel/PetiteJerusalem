import { STUDIO_SESSION_SEGMENT } from "../../services/secretLinks";

/**
 * The studio's secret, out of the address bar.
 *
 * The link an author receives holds the token. Left in the address bar, it
 * goes into the browser history, a screenshot, a shared screen, and every
 * tool that records the address. The page therefore keeps it for the tab
 * (sessionStorage) and shows `/studio/session` instead: a reload finds it
 * again, the original link keeps working, and another tab needs the link.
 */
const STORAGE_KEY = "pj:studio-token";

function read(): string {
  try {
    return sessionStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

/** Keeps the token for this tab; false when the browser refuses to store it. */
function keep(token: string): boolean {
  try {
    sessionStorage.setItem(STORAGE_KEY, token);
    return sessionStorage.getItem(STORAGE_KEY) === token;
  } catch {
    return false;
  }
}

/**
 * The token of the page, and whether the address can be cleaned: only once
 * the token is kept, or a reload would lose the author's space.
 */
export function openStudioToken(param: string): { token: string; hideAddress: boolean } {
  if (param === STUDIO_SESSION_SEGMENT) return { token: read(), hideAddress: false };
  return { token: param, hideAddress: !!param && keep(param) };
}

/** The link was refused: nothing to come back to. */
export function forgetStudioToken(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing was stored.
  }
}
