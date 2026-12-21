import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  type Transaction,
} from "firebase/firestore";
import { db } from "../firebase/firestore";
import { normalizeEmail } from "./guestService";

/**
 * The email a guest leaves when booking, kept apart from the booking: a
 * session is readable by everyone, `sessions/{id}/guestContacts` only by the
 * chain's owner and the admin (firestore.rules, and
 * docs/chaines-reservations.md). A contact ties the email to the random
 * identifier the bookings carry.
 */

/** A contact read back by the owner: the email behind a guest identifier. */
export interface GuestContact {
  id: string;
  guestId: string;
  email: string;
  createdAt: Date | null;
}

/** Bookings of a verified email, found from any device. */
export interface ClaimableContact {
  id: string;
  sessionId: string;
  guestId: string;
}

/**
 * A contact younger than this is never cleaned up: its booking may be more
 * recent than the reservations the page has read.
 */
const PRUNE_AFTER_MS = 60 * 60 * 1000;

const contactsOf = (sessionId: string) => collection(db, "sessions", sessionId, "guestContacts");

class GuestContactService {
  /** Writes the contact in the transaction that books: the rules demand it. */
  addToBooking(
    transaction: Transaction,
    sessionId: string,
    contact: { guestId: string; email: string },
  ): void {
    transaction.set(doc(contactsOf(sessionId)), {
      guestId: contact.guestId,
      email: normalizeEmail(contact.email),
      createdAt: serverTimestamp(),
    });
  }

  /** The contacts of a chain, oldest first. Its owner only. */
  async list(sessionId: string): Promise<GuestContact[]> {
    const snapshot = await getDocs(contactsOf(sessionId));
    return snapshot.docs
      .map((d) => {
        const data = d.data();
        const at: unknown = data.createdAt;
        return {
          id: d.id,
          guestId: typeof data.guestId === "string" ? data.guestId : "",
          email: typeof data.email === "string" ? data.email : "",
          createdAt:
            at && typeof (at as { toDate?: unknown }).toDate === "function"
              ? (at as { toDate(): Date }).toDate()
              : null,
        };
      })
      .filter((contact) => contact.guestId && contact.email)
      .sort((a, b) => (a.createdAt?.getTime() ?? Infinity) - (b.createdAt?.getTime() ?? Infinity));
  }

  /**
   * The email of each guest. The oldest contact wins: a guest identifier is
   * public, and a contact added later under someone else's must not replace
   * theirs.
   */
  emailsByGuest(contacts: readonly GuestContact[]): Map<string, string> {
    const emails = new Map<string, string>();
    for (const { guestId, email } of contacts) {
      if (!emails.has(guestId)) emails.set(guestId, email);
    }
    return emails;
  }

  /** Deletes the contacts whose guest has no booking left in the chain. */
  async prune(
    sessionId: string,
    contacts: readonly GuestContact[],
    guestIds: ReadonlySet<string>,
  ): Promise<void> {
    const stale = contacts.filter(
      (contact) =>
        !guestIds.has(contact.guestId) &&
        contact.createdAt !== null &&
        Date.now() - contact.createdAt.getTime() > PRUNE_AFTER_MS,
    );
    await this.remove(sessionId, stale);
  }

  async remove(sessionId: string, contacts: readonly { id: string }[]): Promise<void> {
    await Promise.all(contacts.map((contact) => deleteDoc(doc(contactsOf(sessionId), contact.id))));
  }

  /**
   * The contacts left with `email`, in every chain. The rules answer only an
   * account whose email is verified and is this one: any other gets nothing,
   * and is not an error.
   */
  async claimableBy(email: string): Promise<ClaimableContact[]> {
    const address = normalizeEmail(email);
    if (!address) return [];
    try {
      const snapshot = await getDocs(
        query(collectionGroup(db, "guestContacts"), where("email", "==", address)),
      );
      return snapshot.docs.flatMap((d) => {
        const sessionId = d.ref.parent.parent?.id;
        const guestId: unknown = d.data().guestId;
        return sessionId && typeof guestId === "string" ? [{ id: d.id, sessionId, guestId }] : [];
      });
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (code !== "permission-denied") console.warn("Guest contacts not read:", error);
      return [];
    }
  }
}

export const guestContactService = new GuestContactService();
