import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  query,
  where,
  type QueryConstraint,
} from "firebase/firestore";
import { db } from "../firebase/firestore";
import type { Chiour, ChiourDoc } from "../models/models";

/** Un Timestamp Firestore (ou une date) en millisecondes, null sinon. */
function millisOf(value: unknown): number | null {
  const maybe = value as { toMillis?: () => number } | null | undefined;
  if (typeof maybe?.toMillis === "function") return maybe.toMillis();
  if (value instanceof Date) return value.getTime();
  return null;
}

function toChiour(docData: ChiourDoc): Chiour {
  return {
    slug: docData.slug,
    name: docData.name,
    description: docData.description ?? "",
    auteur: docData.auteur ?? null,
    categories: docData.categories ?? [],
    mediaUrl: docData.mediaUrl ?? "",
    niveau: docData.niveau ?? null,
    auteurId: docData.auteurId ?? null,
    serieId: docData.serieId ?? null,
    episode: docData.episode ?? null,
    duration:
      typeof docData.duration === "number" && docData.duration > 0 ? docData.duration : null,
    addedAt: millisOf(docData.createdAt),
    texteId: typeof docData.texteId === "number" ? docData.texteId : null,
    texteChapitre:
      typeof docData.texteId === "number" && typeof docData.texteChapitre === "number"
        ? docData.texteChapitre
        : null,
  };
}

/**
 * The published lessons, from Firestore (collection `chiourim`).
 *
 * The lists read the light catalog first (services/chiourimCatalog.ts). What
 * is here serves one lesson, or a few, and takes over when that file cannot
 * be had: each page then reads what it shows rather than everything.
 */
class ChiourFirestoreRepository {
  private async read(...constraints: QueryConstraint[]): Promise<Chiour[]> {
    const snap = await getDocs(query(collection(db, "chiourim"), ...constraints));
    // Offline, Firestore answers with what it kept, which may be nothing: that
    // is not an empty catalog.
    if (snap.docs.length === 0 && snap.metadata?.fromCache) throw new Error("offline");
    return snap.docs
      .map((d) => d.data() as ChiourDoc)
      .filter((doc) => doc.published !== false) // visible unless marked as a draft
      .map(toChiour);
  }

  /** The whole catalog, in alphabetical order: thousands of documents. */
  async fetchAll(): Promise<Chiour[]> {
    const french = new Intl.Collator("fr");
    return (await this.read()).sort((a, b) => french.compare(a.name, b.name));
  }

  /** The published lessons on one text of the library (ChiourDoc.texteId). */
  fetchByTexte(texteId: number): Promise<Chiour[]> {
    return this.read(where("texteId", "==", texteId));
  }

  fetchBySerie(serieId: string): Promise<Chiour[]> {
    return this.read(where("serieId", "==", serieId));
  }

  fetchByAuteur(auteurId: string): Promise<Chiour[]> {
    return this.read(where("auteurId", "==", auteurId));
  }

  /** A few lessons at once: 30 at most, the limit of an `in`. */
  async fetchBySlugs(slugs: string[]): Promise<Chiour[]> {
    if (!slugs.length) return [];
    return this.read(where(documentId(), "in", slugs.slice(0, 30)));
  }

  /** One lesson: the document's id is its slug. */
  async fetchBySlug(slug: string): Promise<Chiour | null> {
    const snap = await getDoc(doc(db, "chiourim", slug));
    if (!snap.exists()) return null;
    const data = snap.data() as ChiourDoc;
    if (data.published === false) return null;
    return toChiour(data);
  }
}

export const chiourFirestoreRepository = new ChiourFirestoreRepository();
