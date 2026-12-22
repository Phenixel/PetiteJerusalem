import { TimeoutError, withTimeout } from "./withTimeout";

/**
 * What an account leaves on the server, erased once it no longer exists: its
 * preferences (progress, bookmarks, notification tokens), Mon parcours, and
 * the messages sent to the team.
 *
 * Not through the Firebase SDKs, for two reasons. By then they are signed out,
 * and the rules want the owner: the ID token of the confirmation still says who
 * it was. And without a network Firestore does not fail, it keeps the deletion
 * on the device and sends it later: asked for before the account was gone, it
 * could empty one that had stayed.
 *
 * Best effort, bounded: the server does it all again, and more
 * (functions/src/accountCleanup.ts).
 */
const TIMEOUT_MS = 8_000;

const { apiKey, projectId } = __PJ_ENV__.firebase;
// The ports of the emulators: see the note in src/firebase/core.ts.
const AUTH = import.meta.env.DEV
  ? "http://localhost:8471/identitytoolkit.googleapis.com"
  : "https://identitytoolkit.googleapis.com";
const FIRESTORE = import.meta.env.DEV
  ? "http://localhost:8470"
  : "https://firestore.googleapis.com";
const FUNCTIONS = import.meta.env.DEV
  ? `http://localhost:8477/${projectId}/us-central1`
  : `https://us-central1-${projectId}.cloudfunctions.net`;

/**
 * Whether Firebase says that the account no longer exists. Asked without the
 * SDK, which gives the same code to an account that is gone and to a session
 * that was revoked (a password changed on another device): only the first one
 * may be called deleted. Rejects with a TimeoutError when no answer comes.
 */
export async function isAccountGone(idToken: string): Promise<boolean> {
  const ask = async () => {
    const response = await fetch(`${AUTH}/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    });
    return (await response.json()) as { error?: { message?: string } };
  };
  try {
    const { error } = await withTimeout(ask(), TIMEOUT_MS, "account check");
    return error?.message?.startsWith("USER_NOT_FOUND") ?? false;
  } catch {
    throw new TimeoutError("account check", TIMEOUT_MS);
  }
}

export async function eraseAccountData(uid: string, idToken: string): Promise<void> {
  const send = async (what: string, url: string, init: RequestInit) => {
    try {
      const headers = { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" };
      const response = await withTimeout(fetch(url, { ...init, headers }), TIMEOUT_MS, what);
      if (!response.ok) throw new Error(`${what}: ${response.status}`);
    } catch (error) {
      console.warn("Left to the server after the deletion of the account:", error);
    }
  };
  const eraseDocument = (collection: string) =>
    send(
      collection,
      `${FIRESTORE}/v1/projects/${projectId}/databases/(default)/documents/${collection}/${encodeURIComponent(uid)}`,
      { method: "DELETE" },
    );

  await Promise.all([
    eraseDocument("userPreferences"),
    eraseDocument("parcours"),
    send("support", `${FUNCTIONS}/forgetSupportThreads`, {
      method: "POST",
      body: JSON.stringify({ data: {} }),
    }),
  ]);
}
