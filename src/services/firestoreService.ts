import {
  collection,
  doc,
  addDoc,
  getDocs,
  getDoc,
  updateDoc,
  deleteDoc,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  serverTimestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { FirebaseError } from "firebase/app";
import { db } from "../firebase/firestore";
import type { Session } from "../models/models";
import { parseSession } from "./sessionDocument";

// How long a list of sessions is kept. Short: the bookings of the other
// readers have to show quickly.
const SESSIONS_CACHE_TTL_MS = 60_000;

/** Sessions read at once by the public list. */
const ONGOING_PAGE_SIZE = 50;

/**
 * A deadline counts for its whole day, wherever the reader is, and older
 * sessions carry the midnight that opens it (deadlineOf, dateService): two
 * days cover every case. The page then leaves out those really over.
 */
const DEADLINE_MARGIN_MS = 48 * 3600 * 1000;

/** A page of the public list, and where the next one starts (null: the end). */
export interface SessionPage {
  sessions: Session[];
  next: QueryDocumentSnapshot<DocumentData> | null;
}

/**
 * Erreur levée par FirestoreService : conserve le code Firestore d'origine
 * ("permission-denied", "unavailable"…) pour que l'UI adapte son message.
 */
class FirestoreOperationError extends Error {
  readonly code: string | null;

  constructor(message: string, code: string | null) {
    super(message);
    this.name = "FirestoreOperationError";
    this.code = code;
  }
}

class FirestoreService {
  /** The lists read lately, by name; a write empties them all. */
  private lists = new Map<string, { read: Promise<unknown>; startedAt: number }>();

  // === MÉTHODES UTILITAIRES ===

  private convertToSession(doc: QueryDocumentSnapshot<DocumentData>): Session {
    return parseSession(doc.id, doc.data());
  }

  private handleFirestoreError(error: unknown, operation: string): never {
    console.error(`Erreur Firestore lors de ${operation}:`, error);
    // FirebaseError, not FirestoreError: the SDK gives its errors the
    // prototype of the former, and `instanceof FirestoreError` is never true.
    const code = error instanceof FirebaseError ? error.code : null;
    throw new FirestoreOperationError(`Erreur lors de ${operation}. Veuillez réessayer.`, code);
  }

  /**
   * To call after every write that changes a session or its bookings. A read
   * that started before the write brings back the state from before: gone from
   * the map, it is given to nobody else.
   */
  invalidateSessionsCache(): void {
    this.lists.clear();
  }

  /** `read`, or the same list if it was read less than a minute ago. */
  private cachedList<T>(name: string, read: () => Promise<T>): Promise<T> {
    const known = this.lists.get(name);
    if (known && Date.now() - known.startedAt < SESSIONS_CACHE_TTL_MS) {
      return known.read as Promise<T>;
    }
    const entry = { read: read(), startedAt: Date.now() };
    this.lists.set(name, entry);
    entry.read.catch(() => {
      if (this.lists.get(name) === entry) this.lists.delete(name);
    });
    return entry.read;
  }

  // === MÉTHODES SESSION ===

  async createSession(session: Omit<Session, "id" | "createdAt">): Promise<string> {
    try {
      // The server's time, not the device's: the rules refuse a creation
      // date more than an hour old (a backdated session took over the links
      // of an older one that carries the same slug), and a phone whose clock
      // is wrong must still be able to create a chain.
      const docRef = await addDoc(collection(db, "sessions"), {
        ...session,
        createdAt: serverTimestamp(),
      });
      this.invalidateSessionsCache();
      return docRef.id;
    } catch (error) {
      this.handleFirestoreError(error, "création de la session");
    }
  }

  /**
   * Every session, finished ones included, with all their bookings: for the
   * back office, and for a device that no longer knows where it booked. The
   * public list reads getOngoingSessions.
   */
  async getSessions(): Promise<Session[]> {
    return this.cachedList("all", async () => {
      try {
        const snapshot = await getDocs(collection(db, "sessions"));
        return snapshot.docs.map((doc) => this.convertToSession(doc));
      } catch (error) {
        this.handleFirestoreError(error, "récupération des sessions");
      }
    });
  }

  /**
   * The sessions whose deadline is still ahead, the latest created first, one
   * page at a time. Sessions their creator closed, and hidden ones, are among
   * them: the page leaves them out.
   */
  async getOngoingSessions(after: SessionPage["next"] = null): Promise<SessionPage> {
    return this.cachedList(`ongoing:${after?.id ?? ""}`, async () => {
      try {
        const snapshot = await getDocs(
          query(
            collection(db, "sessions"),
            where("dateLimit", ">=", new Date(Date.now() - DEADLINE_MARGIN_MS)),
            orderBy("createdAt", "desc"),
            ...(after ? [startAfter(after)] : []),
            limit(ONGOING_PAGE_SIZE),
          ),
        );
        return {
          sessions: snapshot.docs.map((doc) => this.convertToSession(doc)),
          next:
            snapshot.docs.length < ONGOING_PAGE_SIZE ? null : snapshot.docs[ONGOING_PAGE_SIZE - 1],
        };
      } catch (error) {
        // The index is still being built (it takes a few minutes after a
        // deployment): the list is read as it used to be.
        if (error instanceof FirebaseError && error.code === "failed-precondition") {
          return { sessions: await this.getSessions(), next: null };
        }
        this.handleFirestoreError(error, "récupération des sessions en cours");
      }
    });
  }

  /** The sessions an account created, finished ones included. */
  async getSessionsCreatedBy(personId: string): Promise<Session[]> {
    return this.cachedList(`created:${personId}`, async () => {
      try {
        const snapshot = await getDocs(
          query(collection(db, "sessions"), where("personId", "==", personId)),
        );
        return snapshot.docs.map((doc) => this.convertToSession(doc));
      } catch (error) {
        this.handleFirestoreError(error, "récupération des sessions créées");
      }
    });
  }

  /**
   * The sessions marked perpetual (a single one in practice), without reading
   * the whole collection and its bookings.
   */
  async getPerpetualSessions(): Promise<Session[]> {
    return this.cachedList("perpetual", async () => {
      try {
        const snapshot = await getDocs(
          query(collection(db, "sessions"), where("perpetual", "==", true)),
        );
        return snapshot.docs.map((doc) => this.convertToSession(doc));
      } catch (error) {
        this.handleFirestoreError(error, "récupération de la chaîne perpétuelle");
      }
    });
  }

  async getSessionById(sessionId: string): Promise<Session | null> {
    try {
      const docRef = doc(db, "sessions", sessionId);
      const docSnap = await getDoc(docRef);

      if (docSnap.exists()) {
        return this.convertToSession(docSnap);
      }
      return null;
    } catch (error) {
      this.handleFirestoreError(error, "récupération de la session par ID");
    }
  }

  async getSessionBySlug(slug: string): Promise<Session | null> {
    try {
      const q = query(collection(db, "sessions"), where("slug", "==", slug));
      const querySnapshot = await getDocs(q);
      if (querySnapshot.empty) return null;
      // Rien n'empêche une session d'en reprendre le slug d'une autre (les
      // règles ne voient pas les autres documents) : le premier résultat
      // venu, dans l'ordre des identifiants, pouvait alors capter ses liens
      // de partage, ceux de la chaîne perpétuelle compris. Le lien reste à
      // la chaîne perpétuelle, sinon à la session la plus ancienne. C'est le
      // drapeau `perpetual` qui désigne la chaîne, réservé à l'admin par les
      // règles ; un identifiant, lui, se choisit à la création, et une copie
      // nommée comme le slug aurait pris le lien de n'importe quelle session.
      const sessions = querySnapshot.docs.map((d) => this.convertToSession(d));
      return (
        sessions.find((session) => session.perpetual === true) ??
        sessions.reduce((oldest, session) =>
          session.createdAt.getTime() < oldest.createdAt.getTime() ? session : oldest,
        )
      );
    } catch (error) {
      this.handleFirestoreError(error, "récupération de la session par slug");
    }
  }

  async updateSession(
    sessionId: string,
    updates: Partial<Omit<Session, "id" | "createdAt">>,
  ): Promise<void> {
    try {
      const docRef = doc(db, "sessions", sessionId);
      await updateDoc(docRef, updates);
      this.invalidateSessionsCache();
    } catch (error) {
      this.handleFirestoreError(error, "mise à jour de la session");
    }
  }

  async deleteSession(sessionId: string): Promise<void> {
    try {
      // The emails its guests left go with it: deleting a document keeps its
      // subcollections. A chain deleted elsewhere (the back office, an older
      // app) is cleaned by onSessionDeleted, in the functions.
      const contacts = await getDocs(collection(db, "sessions", sessionId, "guestContacts"));
      await Promise.all(contacts.docs.map((contact) => deleteDoc(contact.ref)));
      const docRef = doc(db, "sessions", sessionId);
      await deleteDoc(docRef);
      this.invalidateSessionsCache();
    } catch (error) {
      this.handleFirestoreError(error, "suppression de la session");
    }
  }
}

export const firestoreService = new FirestoreService();
