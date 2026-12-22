import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  getCountFromServer,
  query,
  where,
  documentId,
  writeBatch,
  serverTimestamp,
  arrayUnion,
  Timestamp,
  type DocumentSnapshot,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import {
  ref as storageRef,
  uploadBytesResumable,
  deleteObject,
  listAll,
  getDownloadURL,
} from "firebase/storage";
import { db } from "../firebase/firestore";
import { serverDocs } from "../firebase/serverDocs";
import { functions } from "../firebase/functions";
import { storage } from "../firebase/storage";
import type {
  AuteurDoc,
  ChiourDoc,
  ReportDoc,
  SerieDoc,
  Session,
  StudioTokenDoc,
} from "../models/models";
import { chiourService } from "./chiourService";
import { serieService } from "./serieService";
import { firestoreService } from "./firestoreService";
import { studioLinkExpired, studioService } from "./studioService";
import { announcementService, parseAnnouncement } from "./announcementService";
import { parseStats, type AdminStats } from "./adminStats";
import { parseAdminThread, type AdminSupportThread, type SupportStatus } from "./support";
import { parseTopic, type SupportTopic } from "./supportTopics";
import type { FeedbackKind } from "./feedbackService";
import {
  linkWithPollPage,
  pollToStore,
  sortAnnouncements,
  type Announcement,
  type LocalizedText,
  type Poll,
} from "./announcements";

/**
 * Backoffice admin : CRUD direct Firestore/Storage, autorisé par les règles
 * (`isAdmin()` = compte admin connecté). Only publishing a lesson goes through
 * a function (`publishChiourim`).
 *
 * Toute mutation invalide le cache 1h de chiourService pour que l'app
 * publique (même session) voie les changements immédiatement.
 */

export type AuteurWithId = AuteurDoc & { id: string };
export type SerieWithId = SerieDoc & { id: string };
export type TokenWithId = StudioTokenDoc & { id: string };
export type ReportWithId = ReportDoc & { id: string };

/** Champs éditables d'un chiour côté admin. */
export interface ChiourAdminFields {
  name?: string;
  description?: string;
  auteur?: string | null;
  auteurId?: string | null;
  categories?: string[];
  niveau?: string | null;
  serieId?: string | null;
  episode?: number | null;
  duration?: number | null;
  texteId?: number | null;
  texteChapitre?: number | null;
}

/** Where the lessons live: see functions/src/lessonStore.js. */
const PUBLISHED = "chiourim";
const DRAFTS = "chiourimDrafts";

/** Lessons moved by one call: the function takes 200 at most, and 5 minutes. */
const PUBLISH_AT_ONCE = 50;

/** What Firestore takes in one `in`. */
const IDS_PER_QUERY = 30;

/**
 * Null when the rules in place do not know a collection yet: the site is
 * deployed before them, and the pages must open in between.
 */
async function orNothingYet<T>(reading: Promise<T>): Promise<T | null> {
  try {
    return await reading;
  } catch (error) {
    if ((error as { code?: string }).code === "permission-denied") return null;
    throw error;
  }
}

function slugify(name: string): string {
  return chiourService.generateAuteurSlug(name);
}

/** Champs d'une information écrits depuis le backoffice (le reste est calculé). */
export interface AnnouncementAdminFields {
  kind: Announcement["kind"];
  title: LocalizedText;
  body: LocalizedText;
  link: Announcement["link"];
  version: string | null;
  fixedIn: string | null;
  resolved: boolean;
  poll: Poll | null;
  published: boolean;
  notify: boolean;
}

/** Les réponses à un sondage : le nombre d'appareils par choix, et en tout. */
export interface PollResults {
  total: number;
  byOption: Record<string, number>;
}

/** Une image de choix : 5 Mo au plus (storage.rules). */
export const POLL_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Les dates d'un chiour arrivent de Firestore en Timestamp, alors que le
 * modèle les annonce en Date : le backoffice les trie et les affiche, il les
 * convertit donc à la lecture. Un document ancien peut aussi en porter une en
 * texte ISO ou en millisecondes : elle est lue de même, plutôt que perdue.
 */
function withDates(chiour: ChiourDoc): ChiourDoc {
  const toDate = (value: unknown): Date | undefined => {
    if (value instanceof Date) return value;
    const maybe = value as { toDate?: () => Date } | null | undefined;
    if (typeof maybe?.toDate === "function") return maybe.toDate();
    if (typeof value === "string" || typeof value === "number") {
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? undefined : date;
    }
    return undefined;
  };
  return { ...chiour, createdAt: toDate(chiour.createdAt), updatedAt: toDate(chiour.updatedAt) };
}

/** Token de lien studio : 32 octets aléatoires en hexadécimal (64 caractères). */
export function generateStudioToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** How long a studio link works before it has to be extended or renewed. */
export const STUDIO_LINK_DAYS = 365;

const studioLinkEnd = () => Timestamp.fromMillis(Date.now() + STUDIO_LINK_DAYS * 86_400_000);

/** Does this link still open the studio? */
export function isWorkingLink(link: TokenWithId): boolean {
  return link.active && !studioLinkExpired(link);
}

class AdminService {
  // --- Sessions (modération) ----------------------------------------------

  /**
   * Nombre de sessions, et de sessions masquées, pour le tableau de bord :
   * des requêtes d'agrégat, sans rapatrier les sessions et leurs réservations.
   */
  async countSessions(): Promise<{ total: number; hidden: number }> {
    const base = collection(db, "sessions");
    const [total, hidden] = await Promise.all([
      getCountFromServer(base),
      getCountFromServer(query(base, where("hidden", "==", true))),
    ]);
    return { total: total.data().count, hidden: hidden.data().count };
  }

  /** Toutes les sessions, masquées comprises, sans passer par le cache. */
  async listAllSessions(): Promise<Session[]> {
    firestoreService.invalidateSessionsCache();
    return firestoreService.getSessions();
  }

  /** Tous les signalements, les plus récents d'abord. */
  async listReports(): Promise<ReportWithId[]> {
    const snap = await getDocs(collection(db, "reports"));
    const reports = snap.docs.map((d) => {
      const data = d.data();
      return {
        ...(data as ReportDoc),
        id: d.id,
        createdAt: data.createdAt?.toDate?.() ?? undefined,
      };
    });
    reports.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
    return reports;
  }

  /** Masque une session (décision admin) : elle disparaît de l'app publique. */
  async hideSession(sessionId: string): Promise<void> {
    await updateDoc(doc(db, "sessions", sessionId), {
      hidden: true,
      hiddenAt: serverTimestamp(),
      hiddenReason: "admin",
    });
    firestoreService.invalidateSessionsCache();
  }

  /**
   * Démasque une session ET résout ses signalements ouverts (compteur remis à
   * zéro) : sinon le prochain signalement re-déclencherait aussitôt le
   * masquage automatique.
   */
  async unhideSession(sessionId: string, openReports: ReportWithId[]): Promise<void> {
    const batch = writeBatch(db);
    batch.update(doc(db, "sessions", sessionId), { hidden: false, reportsCount: 0 });
    for (const report of openReports) {
      batch.update(doc(db, "reports", report.id), { status: "resolved" });
    }
    await batch.commit();
    firestoreService.invalidateSessionsCache();
  }

  /**
   * Résout un signalement sans démasquer la session, et réaligne le compteur
   * dénormalisé (la Cloud Function ne recompte qu'à la création).
   */
  async resolveReport(
    reportId: string,
    sessionId: string,
    remainingOpenCount: number,
  ): Promise<void> {
    const batch = writeBatch(db);
    batch.update(doc(db, "reports", reportId), { status: "resolved" });
    batch.update(doc(db, "sessions", sessionId), { reportsCount: remainingOpenCount });
    await batch.commit();
    firestoreService.invalidateSessionsCache();
  }

  /**
   * Supprime une session et tous ses signalements : ceux de la liste affichée,
   * et ceux arrivés depuis son chargement, relus au moment de supprimer. Sans
   * cette relecture, un signalement arrivé entre-temps restait orphelin et
   * gonflait la pastille « sessions signalées » du tableau de bord, sans ligne
   * pour le traiter.
   */
  async deleteSessionWithReports(sessionId: string, reports: ReportWithId[]): Promise<void> {
    const current = await getDocs(
      query(collection(db, "reports"), where("sessionId", "==", sessionId)),
    );
    const reportIds = new Set([...reports.map((r) => r.id), ...current.docs.map((d) => d.id)]);
    const batch = writeBatch(db);
    batch.delete(doc(db, "sessions", sessionId));
    for (const reportId of reportIds) {
      batch.delete(doc(db, "reports", reportId));
    }
    await batch.commit();
    firestoreService.invalidateSessionsCache();
  }

  // --- Chiourim -----------------------------------------------------------

  /**
   * Every lesson, drafts included, without a cache. The drafts have their own
   * collection (functions/src/lessonStore.js), and so have the counts of
   * views; those the released apps add on the lesson are added up.
   */
  async listAllChiourim(): Promise<ChiourDoc[]> {
    const [open, drafts] = await Promise.all([
      serverDocs(collection(db, PUBLISHED)),
      orNothingYet(serverDocs(collection(db, DRAFTS))),
    ]);
    return this.withViews([...open.docs, ...(drafts?.docs ?? [])]);
  }

  /** The lessons of one author, drafts included. */
  async listChiourimOf(auteurId: string): Promise<ChiourDoc[]> {
    return this.withViews(await this.chiourimWhere("auteurId", auteurId));
  }

  private async withViews(docs: DocumentSnapshot[]): Promise<ChiourDoc[]> {
    const views = await orNothingYet(this.viewsOf(docs.map((d) => d.id)));
    const counted = new Map(views?.map((d) => [d.id, Number(d.data().views) || 0]));
    const french = new Intl.Collator("fr");
    return docs
      .map((d) => {
        const chiour = withDates(d.data() as ChiourDoc);
        return { ...chiour, views: (chiour.views ?? 0) + (counted.get(d.id) ?? 0) };
      })
      .sort((a, b) => french.compare(a.name, b.name));
  }

  /**
   * The counts of these lessons only: the collection has one document for
   * every lesson ever opened. Past some number it is read whole, in one go: a
   * single rav has nearly all the lessons.
   */
  private async viewsOf(slugs: string[]) {
    const all = collection(db, "chiourViews");
    if (slugs.length > IDS_PER_QUERY * 10) return (await serverDocs(all)).docs;
    const batches: string[][] = [];
    for (let i = 0; i < slugs.length; i += IDS_PER_QUERY) {
      batches.push(slugs.slice(i, i + IDS_PER_QUERY));
    }
    const found = await Promise.all(
      batches.map((ids) => serverDocs(query(all, where(documentId(), "in", ids)))),
    );
    return found.flatMap((snap) => snap.docs);
  }

  /**
   * The lessons of an author or of a series, drafts included. Drafts that may
   * not be read stop whoever is about to delete or rename from what they see.
   */
  private async chiourimWhere(field: "auteurId" | "serieId", value: string) {
    const [open, drafts] = await Promise.all(
      [PUBLISHED, DRAFTS].map((place) =>
        serverDocs(query(collection(db, place), where(field, "==", value))),
      ),
    );
    return [...open.docs, ...drafts.docs];
  }

  /** Where a lesson is: among the drafts, else among the published ones. */
  private async findChiour(slug: string): Promise<DocumentSnapshot | null> {
    const draft = await orNothingYet(getDoc(doc(db, DRAFTS, slug)));
    if (draft?.exists()) return draft;
    const open = await getDoc(doc(db, PUBLISHED, slug));
    return open.exists() ? open : null;
  }

  async getChiour(slug: string): Promise<ChiourDoc | null> {
    const [snap, views] = await Promise.all([
      this.findChiour(slug),
      orNothingYet(getDoc(doc(db, "chiourViews", slug))),
    ]);
    if (!snap) return null;
    const chiour = withDates(snap.data() as ChiourDoc);
    return { ...chiour, views: (chiour.views ?? 0) + (Number(views?.data()?.views) || 0) };
  }

  async updateChiour(slug: string, fields: ChiourAdminFields): Promise<void> {
    await this.batchUpdateChiourim([slug], fields);
  }

  async setPublished(slug: string, published: boolean): Promise<void> {
    await this.publishChiourim([slug], published);
  }

  /**
   * Puts lessons online or takes them offline. A function does it: the
   * document changes collection and its audio changes folder. Throws when one
   * of them could not be moved; the others are.
   */
  async publishChiourim(slugs: string[], published: boolean): Promise<void> {
    const call = httpsCallable<
      { slugs: string[]; published: boolean },
      { done: string[]; failed: { slug: string; reason: string }[] }
    >(functions, "adminPublishChiourim", { timeout: 300_000 });
    const failed: { slug: string; reason: string }[] = [];
    try {
      for (let i = 0; i < slugs.length; i += PUBLISH_AT_ONCE) {
        const result = await call({ slugs: slugs.slice(i, i + PUBLISH_AT_ONCE), published });
        failed.push(...result.data.failed);
      }
    } finally {
      chiourService.invalidateCache();
    }
    if (failed.length) {
      throw new Error(`not moved: ${failed.map((f) => `${f.slug} (${f.reason})`).join(", ")}`);
    }
  }

  /** The same fields on several lessons. Publishing is `publishChiourim`. */
  async batchUpdateChiourim(slugs: string[], fields: ChiourAdminFields): Promise<void> {
    const found = await Promise.all(slugs.map((slug) => this.findChiour(slug)));
    const batch = writeBatch(db);
    found.forEach((snap, i) => {
      if (!snap) throw new Error(`lesson not found: ${slugs[i]}`);
      batch.update(snap.ref, { ...fields, updatedAt: serverTimestamp() });
    });
    await batch.commit();
    chiourService.invalidateCache();
  }

  /** Deletes the document and its audio. */
  async deleteChiour(chiour: ChiourDoc): Promise<void> {
    // Read again: it may have been published, and moved, since the page opened.
    const snap = await this.findChiour(chiour.slug);
    if (snap) {
      const { audioPath } = snap.data() as ChiourDoc;
      // The audio first: if it cannot be deleted, the lesson stays there to try
      // again, instead of a recording left public that nothing points to.
      if (audioPath) {
        await deleteObject(storageRef(storage, audioPath)).catch((error) => {
          if (error?.code !== "storage/object-not-found") throw error;
        });
      }
      await deleteDoc(snap.ref);
    }
    await orNothingYet(deleteDoc(doc(db, "chiourViews", chiour.slug)));
    chiourService.invalidateCache();
  }

  /**
   * Replaces (or adds) a lesson's audio: uploaded next to the lesson, in the
   * folder of its collection, then written on its document. `getDownloadURL`
   * makes the permanent download token.
   */
  async replaceAudio(
    chiour: ChiourDoc,
    file: File,
    onProgress: (percent: number) => void,
  ): Promise<void> {
    const problem = studioService.validateAudioFile(file);
    if (problem) throw new Error(problem);

    const ext = (file.name.split(".").pop() ?? "mp3").toLowerCase();
    const snap = await this.findChiour(chiour.slug);
    if (!snap) throw new Error(`lesson not found: ${chiour.slug}`);
    const previous = (snap.data() as ChiourDoc).audioPath;
    const audioPath = `${snap.ref.parent.id}/${chiour.slug}/audio.${ext}`;
    const contentType = file.type.startsWith("audio/") ? file.type : "audio/mpeg";

    const duration = await studioService.computeDuration(file);
    const task = uploadBytesResumable(storageRef(storage, audioPath), file, { contentType });
    await new Promise<void>((resolve, reject) => {
      task.on(
        "state_changed",
        (s) => onProgress(Math.round((s.bytesTransferred / s.totalBytes) * 100)),
        reject,
        () => resolve(),
      );
    });

    const mediaUrl = await getDownloadURL(storageRef(storage, audioPath));
    await updateDoc(snap.ref, {
      audioPath,
      mediaUrl,
      fileSize: file.size,
      duration,
      updatedAt: serverTimestamp(),
    });
    // The former file under another extension: no orphan stays served.
    if (previous && previous !== audioPath) {
      await deleteObject(storageRef(storage, previous)).catch(() => undefined);
    }
    chiourService.invalidateCache();
  }

  // --- Auteurs ------------------------------------------------------------

  async listAuteurs(): Promise<AuteurWithId[]> {
    const snap = await serverDocs(collection(db, "auteurs"));
    const auteurs = snap.docs.map((d) => ({ ...(d.data() as AuteurDoc), id: d.id }));
    auteurs.sort((a, b) => a.name.localeCompare(b.name, "fr"));
    return auteurs;
  }

  async getAuteur(auteurId: string): Promise<AuteurWithId | null> {
    const snap = await getDoc(doc(db, "auteurs", auteurId));
    return snap.exists() ? { ...(snap.data() as AuteurDoc), id: snap.id } : null;
  }

  /** Crée l'auteur et son premier lien studio. Renvoie l'ID et le token. */
  async createAuteur(name: string): Promise<{ auteurId: string; token: string }> {
    const trimmed = name.trim();
    const slug = slugify(trimmed);
    if (!trimmed || !slug) throw new Error("invalid name");
    const ref = doc(db, "auteurs", slug);
    if ((await getDoc(ref)).exists()) throw new Error("already-exists");

    await setDoc(ref, {
      name: trimmed,
      slug,
      bio: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const token = await this.createToken(slug, trimmed);
    return { auteurId: slug, token };
  }

  /**
   * Renames an author, on their lessons (drafts included) and their links
   * too, in one batch.
   */
  async renameAuteur(auteurId: string, newName: string): Promise<void> {
    const trimmed = newName.trim();
    if (!trimmed) throw new Error("invalid name");
    const batch = writeBatch(db);
    batch.update(doc(db, "auteurs", auteurId), { name: trimmed, updatedAt: serverTimestamp() });

    const [chiourim, tokens] = await Promise.all([
      this.chiourimWhere("auteurId", auteurId),
      serverDocs(query(collection(db, "studioTokens"), where("auteurId", "==", auteurId))),
    ]);
    chiourim.forEach((d) => batch.update(d.ref, { auteur: trimmed, updatedAt: serverTimestamp() }));
    tokens.docs.forEach((d) => batch.update(d.ref, { auteurName: trimmed }));

    await batch.commit();
    chiourService.invalidateCache();
    serieService.invalidateCache();
  }

  /** Supprime un auteur sans chiourim (sinon refuse), tokens compris. */
  async deleteAuteur(auteurId: string): Promise<void> {
    const chiourim = await this.chiourimWhere("auteurId", auteurId);
    if (chiourim.length) throw new Error("has-chiourim");

    const tokens = await serverDocs(
      query(collection(db, "studioTokens"), where("auteurId", "==", auteurId)),
    );
    const batch = writeBatch(db);
    tokens.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, "auteurs", auteurId));
    await batch.commit();
  }

  // --- Tokens (liens studio) ----------------------------------------------

  /** Tous les liens studio, pour savoir d'un coup d'œil quels auteurs en ont un. */
  async listAllTokens(): Promise<TokenWithId[]> {
    const snap = await serverDocs(collection(db, "studioTokens"));
    return snap.docs.map((d) => ({ ...(d.data() as StudioTokenDoc), id: d.id }));
  }

  async listTokens(auteurId: string): Promise<TokenWithId[]> {
    const snap = await serverDocs(
      query(collection(db, "studioTokens"), where("auteurId", "==", auteurId)),
    );
    return snap.docs.map((d) => ({ ...(d.data() as StudioTokenDoc), id: d.id }));
  }

  private async createToken(auteurId: string, auteurName: string): Promise<string> {
    const token = generateStudioToken();
    await setDoc(doc(db, "studioTokens", token), {
      auteurId,
      auteurName,
      active: true,
      createdAt: serverTimestamp(),
      expiresAt: studioLinkEnd(),
    });
    return token;
  }

  /** Keeps the same link working for another year: nothing to send to the author. */
  async extendToken(token: string): Promise<void> {
    await updateDoc(doc(db, "studioTokens", token), { expiresAt: studioLinkEnd() });
  }

  async revokeToken(token: string): Promise<void> {
    await updateDoc(doc(db, "studioTokens", token), { active: false });
  }

  /** Régénère le lien : supprime les anciens tokens et en crée un neuf. */
  async regenerateToken(auteurId: string, auteurName: string): Promise<string> {
    const existing = await this.listTokens(auteurId);
    const batch = writeBatch(db);
    existing.forEach((t) => batch.delete(doc(db, "studioTokens", t.id)));
    await batch.commit();
    return this.createToken(auteurId, auteurName);
  }

  studioLinkFor(token: string): string {
    return `${window.location.origin}/studio/${token}`;
  }

  // --- Informations de l'équipe -------------------------------------------

  /** Toutes les informations, brouillons compris (règles : admin seulement). */
  async listAnnouncements(): Promise<Announcement[]> {
    const snap = await getDocs(collection(db, "announcements"));
    return sortAnnouncements(snap.docs.map((d) => parseAnnouncement(d.id, d.data())));
  }

  async getAnnouncement(id: string): Promise<Announcement | null> {
    const snap = await getDoc(doc(db, "announcements", id));
    return snap.exists() ? parseAnnouncement(snap.id, snap.data()) : null;
  }

  /**
   * Crée ou met à jour une information ; rend son identifiant. La date de
   * publication se pose à la première publication et ne bouge plus : corriger
   * une annonce ne la fait pas remonter en tête ni repasser pour nouvelle.
   * `notifiedAt` n'est jamais écrit d'ici, il appartient à la Cloud Function.
   */
  async saveAnnouncement(
    id: string | null,
    fields: AnnouncementAdminFields,
    previous: Announcement | null,
    newId: string = this.newAnnouncementId(),
  ): Promise<string> {
    // L'identifiant d'une nouvelle information est tiré d'avance (`newId`) :
    // les images du sondage sont déjà rangées sous lui, et le lien de sa page
    // de vote (voir linkWithPollPage) en dépend.
    const savedId = id ?? newId;
    const data = {
      ...fields,
      poll: fields.poll ? pollToStore(fields.poll) : null,
      link: linkWithPollPage(savedId, fields.link, fields.poll),
      updatedAt: serverTimestamp(),
      ...(fields.published && !previous?.publishedAt ? { publishedAt: serverTimestamp() } : {}),
    };
    if (id) {
      await updateDoc(doc(db, "announcements", savedId), data);
    } else {
      await setDoc(doc(db, "announcements", savedId), {
        ...data,
        publishedAt: fields.published ? serverTimestamp() : null,
        notifiedAt: null,
        createdAt: serverTimestamp(),
      });
    }
    announcementService.invalidate();
    return savedId;
  }

  /** Un identifiant Firestore libre pour une information à créer. */
  newAnnouncementId(): string {
    return doc(collection(db, "announcements")).id;
  }

  /**
   * Dépose l'image d'un choix de sondage sous `announcements/{id}/` et rend
   * son adresse publique. Le nom porte la date : remplacer une image ne
   * laisse pas l'ancienne en cache chez qui l'a déjà vue.
   */
  async uploadPollImage(announcementId: string, optionId: string, file: File): Promise<string> {
    if (!file.type.startsWith("image/")) throw new Error("not-an-image");
    if (file.size > POLL_IMAGE_MAX_BYTES) throw new Error("image-too-large");
    const ext = (file.name.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `announcements/${announcementId}/${optionId}-${Date.now()}.${ext || "jpg"}`;
    const task = uploadBytesResumable(storageRef(storage, path), file, {
      contentType: file.type,
      cacheControl: "public, max-age=31536000, immutable",
    });
    await new Promise<void>((resolve, reject) => task.on("state_changed", null, reject, resolve));
    return getDownloadURL(storageRef(storage, path));
  }

  /**
   * Les réponses à un sondage, comptées par le serveur : un appareil, une
   * voix, son dernier vote. Un choix retiré depuis n'est plus compté à part.
   */
  async pollResults(announcementId: string, optionIds: string[]): Promise<PollResults> {
    const votes = collection(db, "announcements", announcementId, "votes");
    const [total, ...counts] = await Promise.all([
      getCountFromServer(votes),
      ...optionIds.map((optionId) =>
        getCountFromServer(query(votes, where("choices", "array-contains", optionId))),
      ),
    ]);
    return {
      total: total.data().count,
      byOption: Object.fromEntries(optionIds.map((o, i) => [o, counts[i].data().count])),
    };
  }

  /** Clôt un incident depuis la liste, sans rien toucher d'autre. */
  async resolveIncident(id: string): Promise<void> {
    await updateDoc(doc(db, "announcements", id), { resolved: true, updatedAt: serverTimestamp() });
    announcementService.invalidate();
  }

  /**
   * Supprime une information, et tout ce qui est rangé sous son dossier de
   * Storage : les images de son sondage, celles qu'on a remplacées depuis
   * comprises. Servies publiquement, elles ne doivent pas lui survivre. Les
   * votes restent en sous-collection, sans rien qui désigne personne.
   */
  async deleteAnnouncement(id: string): Promise<void> {
    await deleteDoc(doc(db, "announcements", id));
    announcementService.invalidate();
    // L'information est déjà supprimée : un échec ici ne doit pas la dire
    // en échec, mais il se signale (des images resteraient en ligne).
    const folder = await listAll(storageRef(storage, `announcements/${id}`)).catch((error) => {
      console.warn(`Images de l'information ${id} non listées:`, error);
      return null;
    });
    await Promise.all(
      (folder?.items ?? []).map((item) =>
        deleteObject(item).catch((error) =>
          console.warn(`Image ${item.fullPath} non supprimée:`, error),
        ),
      ),
    );
  }

  // --- Séries -------------------------------------------------------------

  async listSeries(auteurId?: string): Promise<SerieWithId[]> {
    const base = collection(db, "series");
    const snap = await serverDocs(auteurId ? query(base, where("auteurId", "==", auteurId)) : base);
    const series = snap.docs.map((d) => ({ ...(d.data() as SerieDoc), id: d.id }));
    series.sort((a, b) => a.name.localeCompare(b.name, "fr"));
    return series;
  }

  async createSerie(auteurId: string, name: string): Promise<string> {
    const trimmed = name.trim();
    const slug = slugify(trimmed);
    if (!trimmed || !slug) throw new Error("invalid name");
    const serieId = `${auteurId}--${slug}`;
    const ref = doc(db, "series", serieId);
    if ((await getDoc(ref)).exists()) throw new Error("already-exists");
    await setDoc(ref, {
      name: trimmed,
      slug: serieId,
      auteurId,
      description: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    serieService.invalidateCache();
    return serieId;
  }

  /** Supprime la série et détache ses chiourim (serieId/episode remis à null). */
  async deleteSerie(serieId: string): Promise<void> {
    const chiourim = await this.chiourimWhere("serieId", serieId);
    const batch = writeBatch(db);
    chiourim.forEach((d) =>
      batch.update(d.ref, { serieId: null, episode: null, updatedAt: serverTimestamp() }),
    );
    batch.delete(doc(db, "series", serieId));
    await batch.commit();
    chiourService.invalidateCache();
    serieService.invalidateCache();
  }

  // --- Nous écrire (voir docs/feedback.md) ---------------------------------

  /** Tous les fils : quelques centaines tout au plus, triés à l'affichage. */
  async listSupportThreads(): Promise<AdminSupportThread[]> {
    const snap = await getDocs(collection(db, "support"));
    return snap.docs.map((d) => parseAdminThread(d.id, d.data()));
  }

  /** Les fils à traiter, pour la pastille du menu et le tableau de bord. */
  async countSupportToHandle(): Promise<number> {
    const snap = await getCountFromServer(
      query(collection(db, "support"), where("status", "==", "new")),
    );
    return snap.data().count;
  }

  async getSupportThread(id: string): Promise<AdminSupportThread | null> {
    const snap = await getDoc(doc(db, "support", id));
    return snap.exists() ? parseAdminThread(snap.id, snap.data()) : null;
  }

  /**
   * La réponse de l'équipe : elle s'ajoute au fil, que la personne verra
   * marqué « nouvelle réponse ». La Cloud Function onSupportThreadWritten
   * prévient ses appareils. Le statut suit : « répondu », ou « terminé ».
   */
  async replySupportThread(id: string, text: string, status: SupportStatus): Promise<void> {
    await updateDoc(doc(db, "support", id), {
      messages: arrayUnion({ from: "team", text, at: Timestamp.now() }),
      status,
      lastFrom: "team",
      unreadByUser: true,
      updatedAt: serverTimestamp(),
    });
  }

  /** Status, kind, team note or topic: what is settled without replying. */
  async updateSupportThread(
    id: string,
    fields: Partial<{
      status: SupportStatus;
      kind: FeedbackKind;
      note: string;
      topicId: string | null;
    }>,
  ): Promise<void> {
    await updateDoc(doc(db, "support", id), fields);
  }

  async deleteSupportThread(id: string): Promise<void> {
    await deleteDoc(doc(db, "support", id));
  }

  // --- Topics of the messages (see docs/feedback.md) -------------------------

  async listSupportTopics(): Promise<SupportTopic[]> {
    const snap = await getDocs(collection(db, "supportTopics"));
    return snap.docs.map((d) => parseTopic(d.id, d.data({ serverTimestamps: "estimate" })));
  }

  async createSupportTopic(title: string): Promise<string> {
    const ref = doc(collection(db, "supportTopics"));
    await setDoc(ref, { title, createdAt: serverTimestamp(), closedAt: null });
    return ref.id;
  }

  async renameSupportTopic(id: string, title: string): Promise<void> {
    await updateDoc(doc(db, "supportTopics", id), { title });
  }

  /**
   * Marks a topic solved, and its waiting threads done with it. Nobody is
   * told: a reply stays a gesture made thread by thread.
   */
  async closeSupportTopic(id: string, waitingThreadIds: string[]): Promise<void> {
    const batch = writeBatch(db);
    batch.update(doc(db, "supportTopics", id), { closedAt: serverTimestamp() });
    for (const threadId of waitingThreadIds) {
      batch.update(doc(db, "support", threadId), { status: "done" });
    }
    await batch.commit();
  }

  async reopenSupportTopic(id: string): Promise<void> {
    await updateDoc(doc(db, "supportTopics", id), { closedAt: null });
  }

  /** Deletes a topic; its threads stay, filed nowhere. */
  async deleteSupportTopic(id: string, threadIds: string[]): Promise<void> {
    const batch = writeBatch(db);
    batch.delete(doc(db, "supportTopics", id));
    for (const threadId of threadIds) {
      batch.update(doc(db, "support", threadId), { topicId: null });
    }
    await batch.commit();
  }

  // --- Statistics (see docs/statistiques.md) -----------------------------------

  async getStats(): Promise<AdminStats> {
    const snap = await getDocs(collection(db, "stats"));
    return parseStats(Object.fromEntries(snap.docs.map((d) => [d.id, d.data()])));
  }
}

export const adminService = new AdminService();
