import { doc, getDoc, collection, query, where } from "firebase/firestore";
import { ref as storageRef, uploadBytesResumable } from "firebase/storage";
import { httpsCallable } from "firebase/functions";
import { db } from "../firebase/firestore";
import { serverDocs } from "../firebase/serverDocs";
import { storage } from "../firebase/storage";
import { functions } from "../firebase/functions";
import type { ChiourDoc, SerieDoc, StudioTokenDoc } from "../models/models";

/**
 * Authors' studio (/studio/:token): opened by a secret link, without an
 * account.
 *
 * The audio goes straight to the staging area of Storage,
 * `studioUploads/{token}/{uuid}.{ext}` (opened by a rule that checks the
 * token), then the callable `studioSubmitChiour` creates the draft and moves
 * the file next to it. Nothing public holds the token, nor a draft: the author
 * reads theirs through `studioListDrafts`.
 */

const MAX_AUDIO_BYTES = 200 * 1024 * 1024; // aligné sur storage.rules

// Extensions acceptées et contentType de secours quand le navigateur ne
// renseigne pas file.type (les règles Storage exigent audio/*).
const AUDIO_MIME_BY_EXT: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
};

export interface StudioChiourPayload {
  name: string;
  description: string;
  categories: string[];
  niveau: string | null;
  serieId: string | null;
  newSerieName: string | null;
  episode: number | null;
  duration: number | null;
  /** Le livre de la bibliothèque étudié, et son chapitre (voir chiourTexte). */
  texteId: number | null;
  texteChapitre: number | null;
}

export interface StudioAuthor {
  auteurId: string;
  auteurName: string;
  /** When the link stops working (milliseconds); null for a link without an end. */
  expiresAt: number | null;
}

function audioExt(file: File): string | null {
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  return ext in AUDIO_MIME_BY_EXT ? ext : null;
}

/** A Firestore date (Timestamp or Date) in milliseconds, null without one. */
function millis(value: unknown): number | null {
  if (value instanceof Date) return value.getTime();
  const maybe = value as { toMillis?: () => number } | null | undefined;
  return typeof maybe?.toMillis === "function" ? maybe.toMillis() : null;
}

/** When a studio link stops working; null for the links made before the expiry existed. */
export function studioLinkExpiry(link: { expiresAt?: unknown }): number | null {
  return millis(link.expiresAt);
}

export function studioLinkExpired(link: { expiresAt?: unknown }, now = Date.now()): boolean {
  const at = studioLinkExpiry(link);
  return at !== null && at <= now;
}

export interface StudioLessons {
  chiourim: ChiourDoc[];
  /** The drafts could not be read: `chiourim` only holds the published lessons. */
  draftsMissing: boolean;
}

/** Dates cross a callable as milliseconds. */
type Dates = { createdAt?: number | null; updatedAt?: number | null };

class StudioService {
  /**
   * The author behind a studio link; null when the link is unknown, revoked
   * or expired. A network failure is thrown: it says nothing about the link,
   * and an author offline must not read that theirs no longer works.
   */
  async resolveToken(token: string): Promise<StudioAuthor | null> {
    // A slash would name a document of another collection, or throw.
    if (!token || token.length > 128 || token.includes("/")) return null;
    let data: StudioTokenDoc | undefined;
    try {
      data = (await getDoc(doc(db, "studioTokens", token))).data() as StudioTokenDoc | undefined;
    } catch (error) {
      if ((error as { code?: string }).code === "permission-denied") return null;
      throw error;
    }
    if (data?.active !== true || studioLinkExpired(data)) return null;
    // An incomplete link document (should not happen) is refused rather than
    // letting queries leave with an undefined author.
    if (typeof data.auteurId !== "string" || !data.auteurId) return null;
    return {
      auteurId: data.auteurId,
      auteurName: data.auteurName ?? data.auteurId,
      expiresAt: studioLinkExpiry(data),
    };
  }

  /**
   * Every lesson of the author. The published ones are public; the drafts and
   * the counts of views come from a callable, which checks the link. Without
   * it (the site is released a few minutes before its functions), the studio
   * still opens on the published ones.
   */
  async listMyChiourim(token: string, auteurId: string): Promise<StudioLessons> {
    const listDrafts = httpsCallable<
      { token: string },
      { drafts: (Omit<ChiourDoc, keyof Dates> & Dates)[]; views: Record<string, number> }
    >(functions, "studioListDrafts");
    const [snap, own] = await Promise.all([
      serverDocs(query(collection(db, "chiourim"), where("auteurId", "==", auteurId))),
      listDrafts({ token }).catch((error: unknown) => {
        console.error("Studio drafts not read:", error);
        return null;
      }),
    ]);
    const { drafts, views } = own?.data ?? { drafts: [], views: {} };
    const published = snap.docs.map((d) => {
      const chiour = d.data() as ChiourDoc;
      return { ...chiour, views: (chiour.views ?? 0) + (views[d.id] ?? 0) };
    });
    // Published between the two readings: listed once.
    const slugs = new Set(published.map((c) => c.slug));
    const docs: ChiourDoc[] = [
      ...published,
      ...drafts
        .filter((d) => !slugs.has(d.slug))
        .map(({ createdAt, updatedAt, ...draft }) => ({
          ...draft,
          createdAt: createdAt ? new Date(createdAt) : undefined,
          updatedAt: updatedAt ? new Date(updatedAt) : undefined,
        })),
    ];
    // Drafts first (they are what the author works on), then by name.
    docs.sort((a, b) => {
      if (a.published !== b.published) return a.published ? 1 : -1;
      return a.name.localeCompare(b.name, "fr");
    });
    return { chiourim: docs, draftsMissing: own === null };
  }

  /** Les séries de l'auteur (pour le choix dans le formulaire). */
  async listMySeries(auteurId: string): Promise<(SerieDoc & { id: string })[]> {
    const snap = await serverDocs(
      query(collection(db, "series"), where("auteurId", "==", auteurId)),
    );
    const series = snap.docs.map((d) => ({ ...(d.data() as SerieDoc), id: d.id }));
    series.sort((a, b) => a.name.localeCompare(b.name, "fr"));
    return series;
  }

  /** Message de validation locale du fichier, ou null s'il est acceptable. */
  validateAudioFile(file: File): "notAudio" | "tooBig" | null {
    if (!audioExt(file)) return "notAudio";
    if (file.size >= MAX_AUDIO_BYTES) return "tooBig";
    return null;
  }

  /**
   * Upload résumable vers la zone de staging. Renvoie le chemin déposé, à
   * passer ensuite à submitChiour/updateChiour.
   */
  uploadAudio(
    token: string,
    file: File,
    onProgress: (percent: number) => void,
  ): { promise: Promise<string>; cancel: () => void } {
    const ext = audioExt(file);
    if (!ext) throw new Error("unsupported audio file");
    const stagingPath = `studioUploads/${token}/${crypto.randomUUID()}.${ext}`;
    const contentType = file.type.startsWith("audio/") ? file.type : AUDIO_MIME_BY_EXT[ext];
    const task = uploadBytesResumable(storageRef(storage, stagingPath), file, { contentType });

    const promise = new Promise<string>((resolve, reject) => {
      task.on(
        "state_changed",
        (s) => onProgress(Math.round((s.bytesTransferred / s.totalBytes) * 100)),
        reject,
        () => resolve(stagingPath),
      );
    });
    return { promise, cancel: () => task.cancel() };
  }

  /**
   * Durée du fichier en secondes via l'API Audio du navigateur. Best effort :
   * null si le navigateur ne sait pas décoder les métadonnées.
   */
  computeDuration(file: File): Promise<number | null> {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const audio = new Audio();
      const done = (value: number | null) => {
        URL.revokeObjectURL(url);
        resolve(value);
      };
      audio.addEventListener("loadedmetadata", () => {
        done(
          Number.isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration) : null,
        );
      });
      audio.addEventListener("error", () => done(null));
      audio.src = url;
    });
  }

  async submitChiour(
    token: string,
    stagingPath: string,
    payload: StudioChiourPayload,
  ): Promise<string> {
    const call = httpsCallable<Record<string, unknown>, { slug: string }>(
      functions,
      "studioSubmitChiour",
    );
    const res = await call({ token, stagingPath, ...payload });
    return res.data.slug;
  }

  async updateChiour(
    token: string,
    slug: string,
    payload: StudioChiourPayload,
    stagingPath: string | null,
  ): Promise<string> {
    const call = httpsCallable<Record<string, unknown>, { slug: string }>(
      functions,
      "studioUpdateChiour",
    );
    const res = await call({ token, slug, ...payload, stagingPath: stagingPath ?? undefined });
    return res.data.slug;
  }

  async deleteChiour(token: string, slug: string): Promise<void> {
    const call = httpsCallable<Record<string, unknown>, { slug: string }>(
      functions,
      "studioDeleteChiour",
    );
    await call({ token, slug });
  }

  /** Crée une série vide depuis le bouton « Ajouter une série ». */
  async createSerie(token: string, name: string): Promise<string> {
    const call = httpsCallable<Record<string, unknown>, { serieId: string }>(
      functions,
      "studioCreateSerie",
    );
    const res = await call({ token, name });
    return res.data.serieId;
  }

  /**
   * Réordonne les épisodes d'une série : envoie la liste complète des slugs
   * dans l'ordre voulu, le serveur réattribue episode = 1..n.
   */
  async reorderSerie(token: string, serieId: string, slugs: string[]): Promise<void> {
    const call = httpsCallable<Record<string, unknown>, { count: number }>(
      functions,
      "studioReorderSerie",
    );
    await call({ token, serieId, slugs });
  }
}

export const studioService = new StudioService();
