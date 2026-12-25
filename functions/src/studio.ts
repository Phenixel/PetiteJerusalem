/**
 * Authors' studio: the callables that receive the lessons dropped off through
 * a secret link (/studio/:token), without a Firebase account.
 *
 * The client uploads the audio straight to the staging area
 * `studioUploads/{token}/{uuid}.{ext}` (opened by a Storage rule that checks
 * the token in Firestore), then calls `studioSubmitChiour` with the metadata.
 * Here, the link is checked again, a slug is reserved with the draft
 * (`chiourimDrafts/{slug}`, lessonStore.js) and the file moves next to it, on
 * a path without the token. Only the administrator publishes
 * (lessonPublishing.ts).
 *
 * An author only changes or deletes THEIR lessons (the author comes from the
 * link), and deletes them only while they are drafts.
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getSnapshot } from "./chiourimIndexStore";
import { bucket } from "./bucket";
import { DRAFTS, LessonError, lessonStore, PUBLISHED } from "./lessonStore";
import { authorOfLink, type StudioAuthor } from "./studioLink";

// Même logique de slug que src/services/chiourService.ts (et que la migration).
function generateSlug(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[/'"“”‘’`?#]/g, "");
}

const AUDIO_EXTENSIONS = ["mp3", "m4a", "wav", "ogg", "aac"];

/** The lessons, drafts and published ones, for the functions. */
export const lessons = () =>
  lessonStore({
    db: getFirestore(),
    bucket: bucket(),
    serverTimestamp: () => FieldValue.serverTimestamp(),
  });

type ChiourMetadata = {
  name: string;
  description: string;
  categories: string[];
  niveau: string | null;
  serieId: string | null;
  newSerieName: string | null;
  episode: number | null;
  duration: number | null;
  texteId: number | null;
  texteChapitre: number | null;
  /**
   * Le client a-t-il envoyé le livre ? Un onglet du studio ouvert avant que
   * le formulaire ne le propose n'envoie rien : sa mise à jour ne doit pas
   * effacer le livre posé depuis le backoffice.
   */
  hasTexte: boolean;
};

/** Checks a studio token and returns its author. */
async function requireAuthor(token: unknown): Promise<StudioAuthor> {
  if (typeof token !== "string" || token.length < 16 || token.length > 128) {
    throw new HttpsError("permission-denied", "Lien invalide.");
  }
  // A slash would name a document of another collection, or throw.
  const link = token.includes("/")
    ? undefined
    : (await getFirestore().collection("studioTokens").doc(token).get()).data();
  const author = authorOfLink(link);
  if (!author) throw new HttpsError("permission-denied", "Lien invalide, révoqué ou expiré.");
  return author;
}

function asTrimmedString(value: unknown, field: string, max: number, required = false): string {
  if (value == null) {
    if (required) throw new HttpsError("invalid-argument", `Champ requis : ${field}.`);
    return "";
  }
  if (typeof value !== "string" || value.length > max) {
    throw new HttpsError("invalid-argument", `Champ invalide : ${field}.`);
  }
  const trimmed = value.trim();
  if (required && !trimmed) {
    throw new HttpsError("invalid-argument", `Champ requis : ${field}.`);
  }
  return trimmed;
}

/** Valide et normalise les métadonnées communes submit/update. */
function parseMetadata(data: Record<string, unknown>): ChiourMetadata {
  const name = asTrimmedString(data.name, "name", 200, true);
  const description = asTrimmedString(data.description, "description", 5000);
  const niveau = asTrimmedString(data.niveau, "niveau", 50) || null;
  const newSerieName = asTrimmedString(data.newSerieName, "newSerieName", 200) || null;
  const serieId = asTrimmedString(data.serieId, "serieId", 300) || null;

  const rawCategories = data.categories ?? [];
  if (!Array.isArray(rawCategories) || rawCategories.length > 10) {
    throw new HttpsError("invalid-argument", "Champ invalide : categories.");
  }
  const categories = rawCategories.map((c) => {
    if (typeof c !== "string" || !c.trim() || c.length > 60) {
      throw new HttpsError("invalid-argument", "Champ invalide : categories.");
    }
    return c.trim();
  });

  let episode: number | null = null;
  if (data.episode != null) {
    if (
      typeof data.episode !== "number" ||
      !Number.isInteger(data.episode) ||
      data.episode < 1 ||
      data.episode > 10000
    ) {
      throw new HttpsError("invalid-argument", "Champ invalide : episode.");
    }
    episode = data.episode;
  }

  let duration: number | null = null;
  if (data.duration != null) {
    if (
      typeof data.duration !== "number" ||
      !Number.isFinite(data.duration) ||
      data.duration <= 0
    ) {
      duration = null; // durée calculée côté client : best effort, jamais bloquant
    } else {
      duration = Math.round(data.duration);
    }
  }

  // Le livre de la bibliothèque que le cours étudie, et son chapitre (voir
  // src/services/chiourTexte.ts). Le catalogue vit dans l'app : on ne vérifie
  // ici que la forme, un identifiant inconnu n'y affiche simplement pas de lien.
  let texteId: number | null = null;
  if (data.texteId != null) {
    if (
      typeof data.texteId !== "number" ||
      !Number.isInteger(data.texteId) ||
      data.texteId < 1 ||
      data.texteId > 100000
    ) {
      throw new HttpsError("invalid-argument", "Champ invalide : texteId.");
    }
    texteId = data.texteId;
  }
  let texteChapitre: number | null = null;
  if (data.texteChapitre != null) {
    if (
      texteId === null ||
      typeof data.texteChapitre !== "number" ||
      !Number.isInteger(data.texteChapitre) ||
      data.texteChapitre < 0 ||
      data.texteChapitre > 10000
    ) {
      throw new HttpsError("invalid-argument", "Champ invalide : texteChapitre.");
    }
    texteChapitre = data.texteChapitre;
  }

  return {
    name,
    description,
    categories,
    niveau,
    serieId,
    newSerieName,
    episode,
    duration,
    texteId,
    texteChapitre,
    hasTexte: "texteId" in data,
  };
}

/** Les champs du livre à écrire lors d'une mise à jour, s'ils ont été envoyés. */
function texteUpdate(meta: ChiourMetadata): Record<string, unknown> {
  return meta.hasTexte ? { texteId: meta.texteId, texteChapitre: meta.texteChapitre } : {};
}

/**
 * Vérifie que `stagingPath` désigne bien un objet déposé par CE token et
 * renvoie son extension audio.
 */
function parseStagingPath(stagingPath: unknown, token: string): { path: string; ext: string } {
  if (typeof stagingPath !== "string" || stagingPath.length > 300) {
    throw new HttpsError("invalid-argument", "Chemin de dépôt invalide.");
  }
  const prefix = `studioUploads/${token}/`;
  const fileName = stagingPath.slice(prefix.length);
  if (
    !stagingPath.startsWith(prefix) ||
    !fileName ||
    fileName.includes("/") ||
    fileName.includes("..")
  ) {
    throw new HttpsError("permission-denied", "Chemin de dépôt invalide.");
  }
  const ext = (fileName.split(".").pop() ?? "").toLowerCase();
  if (!AUDIO_EXTENSIONS.includes(ext)) {
    throw new HttpsError("invalid-argument", "Format audio non pris en charge.");
  }
  return { path: stagingPath, ext };
}

/** Crée (ou retrouve) une série de l'auteur à partir de son nom. */
export async function createSerieForAuthor(name: string, author: StudioAuthor): Promise<string> {
  const db = getFirestore();
  const slug = generateSlug(name);
  if (!slug) throw new HttpsError("invalid-argument", "Nom de série invalide.");
  const serieId = `${author.auteurId}--${slug}`;
  const ref = db.collection("series").doc(serieId);
  const existing = await ref.get();
  if (!existing.exists) {
    await ref.set({
      name,
      slug: serieId,
      auteurId: author.auteurId,
      description: "",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  return serieId;
}

/**
 * Résout ou crée la série du chiour. Renvoie l'ID de série (ou null hors
 * série). Refuse une série appartenant à un autre auteur.
 */
async function resolveSerie(meta: ChiourMetadata, author: StudioAuthor): Promise<string | null> {
  if (meta.newSerieName) {
    return createSerieForAuthor(meta.newSerieName, author);
  }

  if (meta.serieId) {
    const snap = await getFirestore().collection("series").doc(meta.serieId).get();
    if (!snap.exists || snap.data()?.auteurId !== author.auteurId) {
      throw new HttpsError("permission-denied", "Série inconnue pour cet auteur.");
    }
    return meta.serieId;
  }

  return null;
}

/** Création d'une série depuis le studio (bouton « Ajouter une série »). */
export const studioCreateSerie = onCall(async (request) => {
  const data = (request.data ?? {}) as Record<string, unknown>;
  const author = await requireAuthor(data.token);
  const name = asTrimmedString(data.name, "name", 200, true);
  const serieId = await createSerieForAuthor(name, author);
  return { serieId };
});

/**
 * Moves an upload next to its draft and returns the audio fields. A previous
 * file under another extension is removed.
 */
async function promoteAudio(
  stagingPath: string,
  ext: string,
  slug: string,
  previousAudioPath?: string | null,
) {
  const source = bucket().file(stagingPath);
  const [exists] = await source.exists();
  if (!exists) {
    throw new HttpsError("not-found", "Fichier audio introuvable. Recommencez l'envoi.");
  }
  const audioPath = `${DRAFTS}/${slug}/audio.${ext}`;
  await source.move(audioPath);
  const store = lessons();
  const fields = await store.audioFields(audioPath);
  if (previousAudioPath && previousAudioPath !== audioPath) {
    await store.deleteFile(previousAudioPath);
  }
  return fields;
}

/** The slug a title asks for; the store adds -2, -3... when it is taken. */
export function chiourSlugOf(name: string): string {
  const base = generateSlug(name);
  if (!base) throw new HttpsError("invalid-argument", "Titre invalide.");
  return base;
}

export const studioSubmitChiour = onCall({ timeoutSeconds: 120 }, async (request) => {
  const data = (request.data ?? {}) as Record<string, unknown>;
  const author = await requireAuthor(data.token);
  const meta = parseMetadata(data);
  const staging = parseStagingPath(data.stagingPath, data.token as string);
  const base = chiourSlugOf(meta.name);
  const serieId = await resolveSerie(meta, author);

  // The slug first, with the draft that holds it: only then does the audio
  // take its place there.
  const store = lessons();
  const slug = await store.reserve(base, () => ({
    name: meta.name,
    description: meta.description,
    auteur: author.auteurName,
    auteurId: author.auteurId,
    categories: meta.categories,
    niveau: meta.niveau,
    serieId,
    episode: meta.episode,
    texteId: meta.texteId,
    texteChapitre: meta.texteChapitre,
    audioPath: null,
    mediaUrl: null,
    duration: meta.duration,
    fileSize: null,
  }));
  try {
    const audio = await promoteAudio(staging.path, staging.ext, slug);
    await getFirestore().collection(DRAFTS).doc(slug).update(audio);
  } catch (error) {
    // No audio, no draft: the author sends it again.
    await store.discard(slug).catch(() => undefined);
    throw error;
  }
  return { slug };
});

/** A lesson of this author, draft or published. */
async function requireOwnChiour(slug: unknown, author: StudioAuthor) {
  if (typeof slug !== "string" || !slug || slug.length > 300 || slug.includes("/")) {
    throw new HttpsError("invalid-argument", "Chiour invalide.");
  }
  const lesson = await lessons().find(slug);
  if (!lesson) throw new HttpsError("not-found", "Chiour introuvable.");
  if (lesson.data.auteurId !== author.auteurId) {
    throw new HttpsError("permission-denied", "Ce chiour ne vous appartient pas.");
  }
  return lesson;
}

/**
 * What the public cannot read, for the studio: the author's drafts, and how
 * many times their lessons were opened. The published lessons and the series
 * are read directly.
 */
export const studioListDrafts = onCall(async (request) => {
  const data = (request.data ?? {}) as Record<string, unknown>;
  const author = await requireAuthor(data.token);
  const db = getFirestore();
  const [drafts, views] = await Promise.all([
    db.collection(DRAFTS).where("auteurId", "==", author.auteurId).get(),
    // Asked for one by one: the collection has a document for every lesson
    // ever opened, and this runs after each save of an author with three.
    getSnapshot().then(({ catalog }) => {
      const own = catalog.chiourim.filter((c) => c.auteurId === author.auteurId);
      const refs = own.map((c) => db.collection("chiourViews").doc(c.slug));
      return refs.length ? db.getAll(...refs) : [];
    }),
  ]);
  return {
    drafts: drafts.docs.map((d) => {
      const { createdAt, updatedAt, ...draft } = d.data();
      return {
        ...draft,
        createdAt: createdAt?.toMillis?.() ?? null,
        updatedAt: updatedAt?.toMillis?.() ?? null,
      };
    }),
    views: Object.fromEntries(
      views.filter((d) => d.exists).map((d) => [d.id, Number(d.data()?.views) || 0]),
    ),
  };
});

export const studioUpdateChiour = onCall({ timeoutSeconds: 120 }, async (request) => {
  const data = (request.data ?? {}) as Record<string, unknown>;
  const author = await requireAuthor(data.token);
  const lesson = await requireOwnChiour(data.slug, author);
  const meta = parseMetadata(data);

  // A published lesson changes only in part: the description, the categories,
  // the series (set, changed, removed, or a new one), the episode number and
  // the book studied with its chapter. The title, the level and the audio are
  // the administrator's to change.
  if (!lesson.draft) {
    if (data.stagingPath != null) {
      throw new HttpsError(
        "failed-precondition",
        "Ce chiour est publié : l'audio ne peut plus être remplacé. Contactez l'administrateur.",
      );
    }
    const serieId = await resolveSerie(meta, author);
    await lesson.ref.update({
      description: meta.description,
      categories: meta.categories,
      serieId,
      episode: meta.episode,
      ...texteUpdate(meta),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { slug: lesson.ref.id };
  }

  // A draft from before the drafts' own collection leaves the public one.
  const slug: string = lesson.ref.id;
  if (lesson.legacy) await lessons().unpublish(slug);
  const draft = getFirestore().collection(DRAFTS).doc(slug);

  const serieId = await resolveSerie(meta, author);

  const update: Record<string, unknown> = {
    name: meta.name,
    description: meta.description,
    categories: meta.categories,
    niveau: meta.niveau,
    serieId,
    episode: meta.episode,
    ...texteUpdate(meta),
    updatedAt: FieldValue.serverTimestamp(),
  };

  // The audio is replaced: a new upload to move next to the draft.
  if (data.stagingPath != null) {
    const staging = parseStagingPath(data.stagingPath, data.token as string);
    const audio = await promoteAudio(
      staging.path,
      staging.ext,
      slug,
      ((await draft.get()).data()?.audioPath as string | null) ?? null,
    );
    Object.assign(update, audio, { duration: meta.duration });
  } else if (meta.duration != null) {
    update.duration = meta.duration;
  }

  await draft.update(update);
  return { slug };
});

/**
 * Reorders the episodes of one of the author's series: takes the whole list
 * of slugs in the order wanted and numbers them from 1. Drafts and published
 * lessons alike, since only the number changes.
 *
 * The apps up to 4.2.0 do not see the drafts and leave them out of the list:
 * these keep their order, after the others.
 */
export const studioReorderSerie = onCall(async (request) => {
  const data = (request.data ?? {}) as Record<string, unknown>;
  const author = await requireAuthor(data.token);

  const serieId = asTrimmedString(data.serieId, "serieId", 300, true);
  const db = getFirestore();
  const serie = await db.collection("series").doc(serieId).get();
  if (!serie.exists || serie.data()?.auteurId !== author.auteurId) {
    throw new HttpsError("permission-denied", "Série inconnue pour cet auteur.");
  }

  const slugs = data.slugs;
  if (!Array.isArray(slugs) || slugs.length === 0 || slugs.length > 500) {
    throw new HttpsError("invalid-argument", "Liste d'épisodes invalide.");
  }
  if (slugs.some((s) => typeof s !== "string" || !s || s.length > 300)) {
    throw new HttpsError("invalid-argument", "Liste d'épisodes invalide.");
  }
  if (new Set(slugs).size !== slugs.length) {
    throw new HttpsError("invalid-argument", "Liste d'épisodes en double.");
  }

  // The list must cover this author's lessons in the series: no published one
  // silently forgotten, none of someone else's.
  const [drafts, published] = await Promise.all(
    [DRAFTS, PUBLISHED].map((place) =>
      db
        .collection(place)
        .where("serieId", "==", serieId)
        .where("auteurId", "==", author.auteurId)
        .get(),
    ),
  );
  const existing = new Map([...drafts.docs, ...published.docs].map((d) => [d.id, d]));
  const listed = new Set(slugs as string[]);
  if (
    published.docs.some((d) => !listed.has(d.id)) ||
    [...listed].some((slug) => !existing.has(slug))
  ) {
    throw new HttpsError(
      "failed-precondition",
      "La liste ne correspond plus aux épisodes de la série. Rechargez la page.",
    );
  }
  const episodeOf = (slug: string) => Number(existing.get(slug)?.data().episode ?? Infinity);
  const unseen = [...existing.keys()]
    .filter((slug) => !listed.has(slug))
    .sort((a, b) => episodeOf(a) - episodeOf(b) || 0);
  const order = [...listed, ...unseen];

  const batch = db.batch();
  order.forEach((slug, index) => {
    const lesson = existing.get(slug)!;
    // Only the numbers that move: the others would be written, and the
    // catalog rebuilt, for nothing.
    if (lesson.data().episode === index + 1) return;
    batch.update(lesson.ref, { episode: index + 1, updatedAt: FieldValue.serverTimestamp() });
  });
  await batch.commit();

  return { count: order.length };
});

export const studioDeleteChiour = onCall(async (request) => {
  const data = (request.data ?? {}) as Record<string, unknown>;
  const author = await requireAuthor(data.token);
  const lesson = await requireOwnChiour(data.slug, author);
  // Only a draft: a published lesson is taken offline by the administrator.
  if (!lesson.draft) {
    throw new HttpsError(
      "failed-precondition",
      "Ce chiour est publié : contactez l'administrateur pour le retirer.",
    );
  }
  try {
    await lessons().remove(lesson.ref.id, { draftOnly: true });
  } catch (error) {
    if (!(error instanceof LessonError && error.code === "published")) throw error;
    // Published while the author was deleting it.
    throw new HttpsError(
      "failed-precondition",
      "Ce chiour vient d'être publié : contactez l'administrateur pour le retirer.",
    );
  }
  return { slug: lesson.ref.id };
});
