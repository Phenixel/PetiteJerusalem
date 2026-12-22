import { analyticsService } from "./analyticsService";
import { authService } from "./authService";
import { readPendingVerification, writePendingVerification } from "./emailVerificationMark";
import { guestService } from "./guestService";

/**
 * The address of an account made with a password, proven by its owner.
 *
 * Google and Apple vouch for theirs; nobody did for these. Without that proof,
 * what the person booked as a guest with the same address, on another device,
 * cannot be handed to the account: anybody could have typed it.
 *
 * The email only leaves when the person asks for it, from the account page.
 */

/** Was the email already sent to this account, from this device? */
export function verificationPending(uid: string): boolean {
  return readPendingVerification() === uid;
}

export async function requestEmailVerification(uid: string, locale: string): Promise<void> {
  await authService.sendEmailVerification(locale);
  writePendingVerification(uid);
  analyticsService.capture("email_verification_sent");
}

/** The check under way: coming back to the page and the button ask at once. */
let checking: Promise<boolean> | null = null;

/**
 * Asks Firebase whether the link of the email was opened. If so, what the
 * person booked as a guest joins the account, as it does at sign-in. False as
 * long as the address is not verified.
 */
export function checkEmailVerification(): Promise<boolean> {
  checking ??= settle().finally(() => {
    checking = null;
  });
  return checking;
}

async function settle(): Promise<boolean> {
  const user = await authService.refreshEmailVerification();
  if (!user) return false;
  analyticsService.capture("email_verified");
  try {
    // On demand: it comes with the whole Firestore SDK.
    const { reservationService } = await import("./reservationService");
    await reservationService.migrateGuestReservations(
      user.email,
      user.id,
      user.name,
      guestService.getLocalGuestId(),
    );
    writePendingVerification(null);
  } catch (error) {
    // The address is verified all the same. The mark stays: the next launch
    // takes the bookings up again.
    console.error("Guest bookings not moved after the verification:", error);
  }
  return true;
}

/**
 * At launch, when an email was sent from this device: the link may have been
 * opened since, from another one or with the app closed.
 */
export async function resumeEmailVerification(): Promise<void> {
  const uid = readPendingVerification();
  if (uid === null) return;
  const user = await authService.getCurrentUser();
  // Signed out, or another account: the email concerned the previous one.
  if (user?.id !== uid) return writePendingVerification(null);
  await checkEmailVerification().catch(() => {
    // No network: the next launch asks again.
  });
}
