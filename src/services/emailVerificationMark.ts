/** The account an email was sent to from this device, until it is settled. */
const PENDING_KEY = "pj_email_verification";

export function readPendingVerification(): string | null {
  try {
    return localStorage.getItem(PENDING_KEY);
  } catch {
    return null;
  }
}

export function writePendingVerification(uid: string | null): void {
  try {
    if (uid === null) localStorage.removeItem(PENDING_KEY);
    else localStorage.setItem(PENDING_KEY, uid);
  } catch {
    // Storage blocked: the account page still checks when it is asked to.
  }
}
