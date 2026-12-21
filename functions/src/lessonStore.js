// @ts-check
/**
 * Where a lesson lives, and how it changes place.
 *
 * - A published lesson: `chiourim/{slug}`, its audio under `chiourim/{slug}/`.
 *   Anyone reads both.
 * - A draft: `chiourimDrafts/{slug}`, its audio under
 *   `chiourimDrafts/{slug}/`. The rules open them to the administrator only;
 *   its author reads it through the studio's callables.
 *
 * Drafts used to be `chiourim` documents with `published: false`, which
 * anyone could read. The ones made then are still understood everywhere
 * ("legacy" below): `unpublish` moves them, and so does the migration
 * (scripts/migrate-chiourim-drafts.mjs).
 *
 * Plain CommonJS on purpose: the functions and the command line
 * (scripts/admin.mjs, which runs without a build) share this one
 * implementation. The Firebase objects are given by the caller.
 */
"use strict";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- see above: CommonJS on purpose
const { randomUUID } = require("node:crypto");

const PUBLISHED = "chiourim";
const DRAFTS = "chiourimDrafts";

/** @typedef {"not-found" | "already-exists" | "audio-missing" | "busy"} LessonErrorCode */

class LessonError extends Error {
  /**
   * @param {LessonErrorCode} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * The public address of a stored file, with its download token.
 *
 * @param {string} bucketName
 * @param {string} path
 * @param {string} token
 */
function downloadAddress(bucketName, path, token) {
  // Locally, the emulator serves the files from its own host.
  const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  const base = emulator ? `http://${emulator}` : "https://firebasestorage.googleapis.com";
  return `${base}/v0/b/${bucketName}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

/**
 * @typedef {Record<string, any>} Fields
 * @typedef {{ ref: any, data: Fields, draft: boolean, legacy: boolean }} Lesson
 *   `draft`: not visible to the public. `legacy`: a draft still in `chiourim`.
 *
 * @param {{ db: any, bucket: any, serverTimestamp: () => unknown }} firebase
 */
function lessonStore({ db, bucket, serverTimestamp }) {
  /** @param {string} slug */
  const draftRef = (slug) => db.collection(DRAFTS).doc(slug);
  /** @param {string} slug */
  const publicRef = (slug) => db.collection(PUBLISHED).doc(slug);

  /**
   * @param {string} slug
   * @returns {Promise<Lesson | null>}
   */
  async function find(slug) {
    const [draft, open] = await db.getAll(draftRef(slug), publicRef(slug));
    if (draft.exists) return { ref: draft.ref, data: draft.data(), draft: true, legacy: false };
    if (!open.exists) return null;
    const hidden = open.data().published === false;
    return { ref: open.ref, data: open.data(), draft: hidden, legacy: hidden };
  }

  /**
   * Creates a draft under the first free slug (`base`, `base-2`...). The two
   * places are read and the document created in one transaction: two lessons
   * with the same title sent together never overwrite each other.
   *
   * @param {string} base
   * @param {(slug: string) => Fields} build
   * @param {(tx: any, slug: string) => void} [alongside] written in the same transaction
   * @returns {Promise<string>}
   */
  async function reserve(base, build, alongside) {
    for (let i = 1; ; i += 1) {
      const slug = i === 1 ? base : `${base}-${i}`;
      const free = await db.runTransaction(async (/** @type {any} */ tx) => {
        const taken = await tx.getAll(draftRef(slug), publicRef(slug));
        if (taken.some((/** @type {any} */ snap) => snap.exists)) return false;
        tx.create(draftRef(slug), {
          ...build(slug),
          slug,
          published: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        alongside?.(tx, slug);
        return true;
      });
      if (free) return slug;
    }
  }

  /**
   * Gives a stored file its own download token, and says where it is.
   *
   * @param {string} audioPath
   */
  async function audioFields(audioPath) {
    const file = bucket.file(audioPath);
    const token = randomUUID();
    await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: token } });
    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size);
    return {
      audioPath,
      mediaUrl: downloadAddress(bucket.name, audioPath, token),
      fileSize: Number.isFinite(size) ? size : null,
    };
  }

  /** @param {string | null | undefined} path */
  async function deleteFile(path) {
    // Already gone: nothing to do.
    if (path)
      await bucket
        .file(path)
        .delete({ ignoreNotFound: true })
        .catch(() => undefined);
  }

  /**
   * Copies the lesson's audio to the folder of its new place. The copy gets a
   * new token: with the old one, whoever knew the public address would only
   * have to change its folder to hear the draft.
   *
   * @param {Fields} data
   * @param {string} target
   * @param {boolean} required
   * @returns {Promise<Fields>}
   */
  async function copyAudio(data, target, required) {
    const from = data.audioPath;
    if (!from || from === target) return {};
    const [exists] = await bucket.file(from).exists();
    if (!exists) {
      if (required) throw new LessonError("audio-missing", `Audio file missing: ${from}`);
      return {};
    }
    await bucket.file(from).copy(bucket.file(target));
    return audioFields(target);
  }

  /**
   * @param {string} slug
   * @param {boolean} publish
   * @param {Fields} extra
   */
  async function move(slug, publish, extra) {
    const from = publish ? draftRef(slug) : publicRef(slug);
    const to = publish ? publicRef(slug) : draftRef(slug);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const [snap, taken] = await db.getAll(from, to);
      if (!snap.exists) throw new LessonError("not-found", `Lesson not found: ${slug}`);
      // Before the copy: it would replace the audio of the lesson already there.
      if (taken.exists) throw new LessonError("already-exists", `Slug already taken: ${slug}`);
      const data = snap.data();
      const ext = /\.([a-z0-9]+)$/i.exec(data.audioPath ?? "")?.[1] ?? "mp3";
      const target = `${publish ? PUBLISHED : DRAFTS}/${slug}/audio.${ext}`;
      // Hiding a lesson always succeeds; one without its audio does not go online.
      const audio = await copyAudio(data, target, publish);
      const moved = await db.runTransaction(async (/** @type {any} */ tx) => {
        const [now, other] = await tx.getAll(from, to);
        if (!now.exists) throw new LessonError("not-found", `Lesson not found: ${slug}`);
        if (other.exists) throw new LessonError("already-exists", `Slug already taken: ${slug}`);
        // Its audio was replaced during the copy: copy the new one.
        if (now.data().mediaUrl !== data.mediaUrl) return false;
        tx.create(to, {
          ...now.data(),
          ...audio,
          ...extra,
          published: publish,
          updatedAt: serverTimestamp(),
        });
        tx.delete(from);
        return true;
      });
      if (!moved) continue;
      if (audio.audioPath) await deleteFile(data.audioPath);
      return;
    }
    throw new LessonError("busy", `Lesson being changed: ${slug}`);
  }

  /**
   * Puts a draft online; a lesson already online stays as it is.
   *
   * @param {string} slug
   * @param {Fields} [extra]
   */
  async function publish(slug, extra = {}) {
    const lesson = await find(slug);
    if (!lesson) throw new LessonError("not-found", `Lesson not found: ${slug}`);
    if (!lesson.draft) return;
    // A legacy draft is already where a published lesson lives, audio included.
    if (lesson.legacy) {
      await lesson.ref.update({ ...extra, published: true, updatedAt: serverTimestamp() });
      return;
    }
    await move(slug, true, extra);
  }

  /**
   * Takes a lesson offline, and a legacy draft out of the public collection.
   *
   * @param {string} slug
   * @param {Fields} [extra]
   */
  async function unpublish(slug, extra = {}) {
    const lesson = await find(slug);
    if (!lesson) throw new LessonError("not-found", `Lesson not found: ${slug}`);
    if (lesson.draft && !lesson.legacy) return;
    await move(slug, false, extra);
  }

  /** @param {string} slug */
  async function remove(slug) {
    const lesson = await find(slug);
    if (!lesson) return;
    await lesson.ref.delete();
    await deleteFile(lesson.data.audioPath);
  }

  return { find, reserve, audioFields, deleteFile, publish, unpublish, remove };
}

module.exports = { DRAFTS, PUBLISHED, LessonError, downloadAddress, lessonStore };
