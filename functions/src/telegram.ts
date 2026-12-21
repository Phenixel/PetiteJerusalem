/**
 * Authors' Telegram bot: drop off a lesson without going through the
 * studio. Manual and setup in docs/telegram.md.
 *
 * Three functions:
 *
 * - `telegramWebhook` receives every message from Telegram (webhook
 *   registered by `node scripts/admin.mjs telegram:installer`). An author
 *   links to the bot through their studio link:
 *   `https://t.me/<bot>?start=<studio token>` (the token, 64 hex characters,
 *   just fits the 64 Telegram allows). Revoking the studio link therefore
 *   cuts the bot off too. Then the conversation (telegramFlow.ts) leads from
 *   the audio to the summary; on « Envoyer », a `telegramSubmissions/{id}`
 *   document is created.
 * - `onTelegramSubmission` does the heavy work on that document: download
 *   the audio from Telegram, convert it to mp3 when needed (Opus voice
 *   messages), and store the lesson as a draft, exactly like the studio
 *   (studio.ts). It thus lands in the back office's « À traiter »; only the
 *   admin publishes.
 * - `retryTelegramSubmissions` takes up again the ones that stopped half way
 *   (telegramQueue.ts), and tells the author when it gives up.
 *
 * The bot token is a Cloud Functions secret (TELEGRAM_BOT_TOKEN). Each
 * conversation's state lives in `telegramChats/{chatId}`, closed to clients
 * by the Firestore rules (no rule: access denied).
 */
import { onRequest } from "firebase-functions/v2/https";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { defineSecret } from "firebase-functions/params";
import { logger } from "firebase-functions/v2";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import ffmpegStatic from "ffmpeg-static";
import { spawn } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import {
  audioFormat,
  audioFromMessage,
  converse,
  downloadMax,
  EMPTY_STATE,
  fileDownloadPath,
  HOSTED_API_BASE,
  parseFfmpegDuration,
  TEXTS,
  webhookSecret,
  type AuthorContext,
  type ChatState,
  type Draft,
  type Input,
  type Reply,
  type TelegramMessageLike,
} from "./telegramFlow";
import { bucket } from "./bucket";
import { getSnapshot } from "./chiourimIndexStore";
import { DRAFTS } from "./lessonStore";
import { chiourSlugOf, createSerieForAuthor, lessons } from "./studio";
import { authorOfLink, type StudioAuthor } from "./studioLink";
import { claim, isStuck, type SubmissionState } from "./telegramQueue";

const TELEGRAM_BOT_TOKEN = defineSecret("TELEGRAM_BOT_TOKEN");

// ---- Telegram's Bot API -----------------------------------------------------

let apiBaseCache: { value: string; readAt: number } | null = null;

/**
 * Where the Bot API answers: Telegram's hosted one, or our own server once
 * `telegram:installer --serveur` has moved the bot there (`config/telegram`,
 * read again after a minute, so a move needs no redeploy).
 * TELEGRAM_API_BASE swaps it for a fake server in local trials.
 */
async function apiBase(): Promise<string> {
  if (process.env.TELEGRAM_API_BASE) return process.env.TELEGRAM_API_BASE;
  if (apiBaseCache && Date.now() - apiBaseCache.readAt < 60_000) return apiBaseCache.value;
  const config = await getFirestore().collection("config").doc("telegram").get();
  const saved = config.get("apiBase");
  const value = typeof saved === "string" && saved ? saved : HOSTED_API_BASE;
  apiBaseCache = { value, readAt: Date.now() };
  return value;
}

async function bot<T = unknown>(method: string, params: Record<string, unknown>): Promise<T> {
  const response = await fetch(`${await apiBase()}/bot${TELEGRAM_BOT_TOKEN.value()}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await response.json().catch(() => null)) as {
    ok?: boolean;
    result?: T;
    description?: string;
  } | null;
  if (!body?.ok) {
    throw new Error(`Telegram ${method}: ${response.status} ${body?.description ?? ""}`.trim());
  }
  return body.result as T;
}

function keyboard(reply: Reply) {
  return reply.buttons?.length
    ? {
        reply_markup: {
          inline_keyboard: reply.buttons.map((row) =>
            row.map((b) => ({ text: b.text, callback_data: b.data })),
          ),
        },
      }
    : {};
}

/** Sends the replies in order; returns the id of the last message with buttons. */
async function sendReplies(chatId: number, replies: Reply[]): Promise<number | null> {
  let withButtons: number | null = null;
  for (const reply of replies) {
    const sent = await bot<{ message_id: number }>("sendMessage", {
      chat_id: chatId,
      text: reply.text,
      ...keyboard(reply),
    });
    if (reply.buttons?.length) withButtons = sent.message_id;
  }
  return withButtons;
}

/** Removes a message's buttons (a past question); harmless if it fails. */
async function clearButtons(chatId: number, messageId: number): Promise<void> {
  await bot("editMessageReplyMarkup", {
    chat_id: chatId,
    message_id: messageId,
    reply_markup: { inline_keyboard: [] },
  }).catch(() => undefined);
}

// ---- Data -------------------------------------------------------------------

interface ChatDoc {
  token: string;
  auteurId: string;
  auteurName: string;
  state?: ChatState;
  lastUpdateId?: number;
  /** The last message with buttons: they are removed when the chat moves on. */
  keyboardMessageId?: number | null;
}

const chats = () => getFirestore().collection("telegramChats");
const submissions = () => getFirestore().collection("telegramSubmissions");

/** The author of a working studio link, or null. */
async function authorOfToken(token: string): Promise<StudioAuthor | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  return authorOfLink((await getFirestore().collection("studioTokens").doc(token).get()).data());
}

/** Their series (with the next episode number) and their categories. */
async function authorContext(auteurId: string): Promise<AuthorContext> {
  const db = getFirestore();
  // The published lessons come from the snapshot: an author has up to a
  // thousand of them, and every message of the conversation asks for this.
  const [series, drafts, { catalog }] = await Promise.all([
    db.collection("series").where("auteurId", "==", auteurId).get(),
    db.collection(DRAFTS).where("auteurId", "==", auteurId).get(),
    getSnapshot(),
  ]);
  const chiourim = [
    ...catalog.chiourim.filter((c) => c.auteurId === auteurId),
    ...drafts.docs.map((d) => d.data()),
  ];
  const lastEpisode = new Map<string, number>();
  const categories = new Set<string>();
  for (const c of chiourim) {
    if (typeof c.serieId === "string" && typeof c.episode === "number") {
      lastEpisode.set(c.serieId, Math.max(lastEpisode.get(c.serieId) ?? 0, c.episode));
    }
    for (const cat of Array.isArray(c.categories) ? c.categories : []) {
      if (typeof cat === "string" && cat.trim()) categories.add(cat.trim());
    }
  }
  return {
    series: series.docs.map((d) => ({
      id: d.id,
      name: String(d.data().name ?? d.id),
      nextEpisode: (lastEpisode.get(d.id) ?? 0) + 1,
    })),
    categories: [...categories],
  };
}

// ---- The webhook ------------------------------------------------------------

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessageLike & {
    message_id: number;
    chat: { id: number; type: string };
    from?: { id: number; username?: string; first_name?: string };
  };
  callback_query?: {
    id: string;
    data?: string;
    message?: {
      message_id: number;
      text?: string;
      chat: { id: number; type: string };
      reply_markup?: { inline_keyboard: { text: string; callback_data?: string }[][] };
    };
  };
}

/** /start <token>: links this conversation to the studio link's author. */
async function link(update: TelegramUpdate, chatId: number, payload: string): Promise<void> {
  const author = await authorOfToken(payload);
  if (!author) {
    await sendReplies(chatId, [{ text: TEXTS.badLink }]);
    return;
  }
  const from = update.message?.from;
  await chats()
    .doc(String(chatId))
    .set({
      token: payload,
      auteurId: author.auteurId,
      auteurName: author.auteurName,
      telegramUser: {
        id: from?.id ?? null,
        username: from?.username ?? null,
        firstName: from?.first_name ?? null,
      },
      state: EMPTY_STATE,
      lastUpdateId: update.update_id,
      keyboardMessageId: null,
      linkedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  logger.info(`telegram: chat ${chatId} linked to ${author.auteurId}.`);
  await sendReplies(chatId, [{ text: TEXTS.welcome(author.auteurName) }]);
}

/** The label of the tapped button, kept under the question. */
function pressedLabel(update: TelegramUpdate): string | null {
  const query = update.callback_query;
  for (const row of query?.message?.reply_markup?.inline_keyboard ?? []) {
    for (const button of row) if (button.callback_data === query?.data) return button.text;
  }
  return null;
}

async function handleUpdate(update: TelegramUpdate): Promise<void> {
  const message = update.message;
  const query = update.callback_query;
  const chat = message?.chat ?? query?.message?.chat;
  // Groups and channels are not for this bot: lessons are dropped off one to one.
  if (!chat || chat.type !== "private") return;
  const chatId = chat.id;

  const start = /^\/start(?:@\w+)?(?:\s+(\S+))?/.exec(message?.text?.trim() ?? "");
  if (start?.[1]) {
    await link(update, chatId, start[1]);
    return;
  }

  const ref = chats().doc(String(chatId));
  const linked = (await ref.get()).data() as ChatDoc | undefined;
  if (!linked?.token) {
    if (query) await bot("answerCallbackQuery", { callback_query_id: query.id });
    await sendReplies(chatId, [{ text: TEXTS.notLinked }]);
    return;
  }
  const author = await authorOfToken(linked.token);
  if (!author) {
    if (query) await bot("answerCallbackQuery", { callback_query_id: query.id });
    await ref.delete();
    await sendReplies(chatId, [{ text: TEXTS.revoked }]);
    return;
  }

  // What the author sent, translated for the conversation.
  let input: Input;
  if (query) {
    input = { type: "button", data: query.data ?? "" };
  } else if (message) {
    const reading = audioFromMessage(message, downloadMax(await apiBase()));
    if (reading && "error" in reading) {
      const text =
        reading.error === "tooBig"
          ? TEXTS.tooBig(reading.sizeMb, reading.maxMb)
          : reading.error === "video"
            ? TEXTS.video
            : TEXTS.notAudio;
      await sendReplies(chatId, [{ text }]);
      return;
    }
    if (reading) input = { type: "audio", audio: reading.audio };
    else if (typeof message.text === "string") input = { type: "text", text: message.text };
    else {
      await sendReplies(chatId, [{ text: TEXTS.notAudio }]);
      return;
    }
  } else {
    return;
  }

  const ctx = await authorContext(author.auteurId);

  // The state moves forward in a transaction: two close messages do not
  // step on each other, and an update Telegram sends again (it does until it
  // gets its answer) is only counted once.
  const result = await getFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const doc = snap.data() as ChatDoc | undefined;
    if (!doc) return null;
    if ((doc.lastUpdateId ?? 0) >= update.update_id) return null;
    const outcome = converse(doc.state ?? EMPTY_STATE, input, ctx);
    tx.update(ref, {
      state: outcome.state,
      lastUpdateId: update.update_id,
      auteurName: author.auteurName,
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (outcome.submit) {
      tx.create(submissions().doc(`${chatId}_${update.update_id}`), {
        chatId,
        token: linked.token,
        auteurId: author.auteurId,
        auteurName: author.auteurName,
        draft: outcome.submit,
        status: "pending",
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    return { outcome, keyboardMessageId: doc.keyboardMessageId ?? null };
  });

  if (!result) {
    if (query) await bot("answerCallbackQuery", { callback_query_id: query.id });
    return;
  }
  const { outcome, keyboardMessageId } = result;
  let replies = outcome.replies;
  /** The message with buttons once everything is sent (undefined: unchanged). */
  let nextKeyboard: number | null | undefined = undefined;

  if (query) {
    await bot("answerCallbackQuery", {
      callback_query_id: query.id,
      ...(outcome.stale ? { text: TEXTS.stale } : {}),
    });
    const pressed = query.message;
    if (!outcome.stale && pressed) {
      if (outcome.edit && replies[0]) {
        // The button's message is updated in place (a category ticked).
        const [first, ...rest] = replies;
        await bot("editMessageText", {
          chat_id: chatId,
          message_id: pressed.message_id,
          text: first.text,
          ...keyboard(first),
        }).catch(() => undefined);
        replies = rest;
        nextKeyboard = first.buttons?.length ? pressed.message_id : null;
      } else {
        // The question keeps the chosen answer, without its buttons.
        const label = pressedLabel(update);
        await bot("editMessageText", {
          chat_id: chatId,
          message_id: pressed.message_id,
          text: label ? `${pressed.text ?? ""}\n\n✓ ${label}` : (pressed.text ?? ""),
          reply_markup: { inline_keyboard: [] },
        }).catch(() => clearButtons(chatId, pressed.message_id));
      }
    }
  } else if (keyboardMessageId && replies.length) {
    // A typed answer: the previous question's buttons are no longer useful.
    await clearButtons(chatId, keyboardMessageId);
  }

  if (replies.length) nextKeyboard = await sendReplies(chatId, replies);
  if (nextKeyboard !== undefined) {
    await ref.update({ keyboardMessageId: nextKeyboard }).catch(() => undefined);
  }
}

export const telegramWebhook = onRequest(
  { secrets: [TELEGRAM_BOT_TOKEN], timeoutSeconds: 60 },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).end();
      return;
    }
    if (req.get("X-Telegram-Bot-Api-Secret-Token") !== webhookSecret(TELEGRAM_BOT_TOKEN.value())) {
      res.status(401).end();
      return;
    }
    const update = req.body as TelegramUpdate;
    try {
      await handleUpdate(update);
    } catch (error) {
      logger.error("telegramWebhook: update handling failed", { error: String(error) });
      const chatId = update.message?.chat.id ?? update.callback_query?.message?.chat.id;
      if (
        chatId &&
        (update.message?.chat.type ?? update.callback_query?.message?.chat.type) === "private"
      ) {
        await sendReplies(chatId, [{ text: TEXTS.error }]).catch(() => undefined);
      }
    }
    // Always 200: an error status would make Telegram resend the same update forever.
    res.status(200).end();
  },
);

// ---- The drop-off -----------------------------------------------------------

const CONTENT_TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  wav: "audio/wav",
};

/**
 * ffmpeg: the one from the ffmpeg-static package, or FFMPEG_BIN (local tests).
 * The package downloads its binary at install time: null if that failed.
 */
function ffmpegPath(): string | null {
  return ffmpegStatic && existsSync(ffmpegStatic) ? ffmpegStatic : null;
}

/** Runs ffmpeg; returns its stderr (where it prints the duration) and its exit code. */
function runFfmpeg(args: string[]): Promise<{ code: number; stderr: string }> {
  const bin = ffmpegPath();
  if (!bin) return Promise.reject(new Error("ffmpeg not found"));
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ["-hide_banner", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-20_000);
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), 480_000);
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stderr });
    });
  });
}

/** Downloads the audio from Telegram and makes it playable everywhere; returns file, format, duration. */
async function prepareAudio(
  draft: Draft,
  dir: string,
): Promise<{ path: string; ext: string; duration: number | null }> {
  const file = await bot<{ file_path?: string }>("getFile", { file_id: draft.audio.fileId });
  if (!file.file_path) throw new Error("Telegram returned no file path.");
  const token = TELEGRAM_BOT_TOKEN.value();
  const response = await fetch(
    `${await apiBase()}/file/bot${token}/${fileDownloadPath(file.file_path, token)}`,
    { signal: AbortSignal.timeout(300_000) },
  );
  if (!response.ok || !response.body) {
    throw new Error(`Telegram refused the download (${response.status}).`);
  }
  const format = audioFormat(draft.audio, file.file_path);
  const input = join(dir, `source.${format.source}`);
  // Streamed to disk: a 200 MB lesson is never held whole in memory.
  await pipeline(
    Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>),
    createWriteStream(input),
  );

  let duration = draft.audio.duration;
  if (format.transcode) {
    const output = join(dir, `audio.${format.target}`);
    try {
      // Mono voice at 64 kb/s: enough for a lesson, light to stream over 4G.
      const run = await runFfmpeg([
        "-y",
        "-i",
        input,
        "-vn",
        "-ac",
        "1",
        "-ar",
        "44100",
        "-codec:a",
        "libmp3lame",
        "-b:a",
        "64k",
        output,
      ]);
      if (run.code !== 0) throw new Error(`ffmpeg failed: ${run.stderr.slice(-500)}`);
      return {
        path: output,
        ext: format.target,
        duration: duration ?? parseFfmpegDuration(run.stderr),
      };
    } catch (error) {
      // Without ffmpeg, an Ogg file is still acceptable (the studio takes it
      // too): better a lesson stored as is than a lesson lost.
      const fallback = ["ogg", "oga", "opus"].includes(format.source) ? "ogg" : format.source;
      if (!CONTENT_TYPES[fallback]) throw error;
      logger.warn("telegram: conversion failed, audio kept as is", {
        error: String(error),
      });
      return { path: input, ext: fallback, duration };
    }
  }
  if (duration == null) {
    // ffmpeg without an output exits with an error, but prints the duration first.
    duration = await runFfmpeg(["-i", input])
      .then((run) => parseFfmpegDuration(run.stderr))
      .catch(() => null);
  }
  return { path: input, ext: format.target, duration };
}

/** The lesson's series: theirs, or the one to create; null if it is no longer theirs. */
async function serieFor(draft: Draft, author: StudioAuthor): Promise<string | null> {
  if (draft.newSerieName) return createSerieForAuthor(draft.newSerieName, author);
  if (!draft.serieId) return null;
  const snap = await getFirestore().collection("series").doc(draft.serieId).get();
  return snap.exists && snap.data()?.auteurId === author.auteurId ? draft.serieId : null;
}

type Submission = {
  chatId: number;
  token: string;
  draft: Draft;
  /** The draft reserved for it: a second try fills the same one. */
  slug?: string;
};

/** The author's link was cut meanwhile: trying again changes nothing. */
class RefusedSubmission extends Error {}

/** Downloads, converts and stores one submission; returns the draft's slug. */
async function storeSubmission(
  ref: FirebaseFirestore.DocumentReference,
  data: Submission,
): Promise<string> {
  const author = await authorOfToken(data.token);
  if (!author) throw new RefusedSubmission("Studio link revoked in the meantime.");
  if (data.slug && (await lessons().find(data.slug))?.data.mediaUrl) {
    // Stored by a try that was cut just before saying so.
    return data.slug;
  }
  const { draft } = data;
  const dir = await mkdtemp(join(tmpdir(), "telegram-"));
  try {
    const audio = await prepareAudio(draft, dir);
    const serieId = await serieFor(draft, author);
    const store = lessons();
    // The slug is noted on the submission in the same transaction: a second
    // try never leaves two drafts.
    const slug =
      data.slug ??
      (await store.reserve(
        chiourSlugOf(draft.name ?? ""),
        () => ({
          name: draft.name ?? "",
          description: draft.description,
          auteur: author.auteurName,
          auteurId: author.auteurId,
          categories: draft.categories,
          niveau: null,
          serieId,
          episode: serieId ? draft.episode : null,
          audioPath: null,
          mediaUrl: null,
          duration: audio.duration,
          fileSize: null,
          updatedVia: "telegram",
        }),
        (tx, reserved) => tx.update(ref, { slug: reserved }),
      ));
    const audioPath = `${DRAFTS}/${slug}/audio.${audio.ext}`;
    await bucket().upload(audio.path, {
      destination: audioPath,
      resumable: false,
      metadata: { contentType: CONTENT_TYPES[audio.ext] ?? "application/octet-stream" },
    });
    await getFirestore()
      .collection(DRAFTS)
      .doc(slug)
      .update({ ...(await store.audioFields(audioPath)), duration: audio.duration });
    logger.info(`telegram: chiour ${slug} dropped off by ${author.auteurId}.`);
    return slug;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Takes one submission to its end, or leaves it for the next try. */
async function processSubmission(ref: FirebaseFirestore.DocumentReference): Promise<void> {
  // Taken in a transaction: an event delivered twice, or the retry crossing a
  // slow first try, would otherwise store the lesson twice.
  const claimed = await getFirestore().runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data() as (Submission & SubmissionState) | undefined;
    const next = data && claim(data, Date.now());
    if (!data || !next) return null;
    tx.update(ref, next.update);
    return { data, lastTry: next.lastTry, giveUp: next.giveUp };
  });
  if (!claimed) return;
  const { data, lastTry, giveUp } = claimed;
  const name = data.draft.name ?? "";
  try {
    if (giveUp) throw new RefusedSubmission("Interrupted at every try.");
    const slug = await storeSubmission(ref, data);
    await ref.update({ status: "done", slug, doneAt: FieldValue.serverTimestamp() });
    await sendReplies(data.chatId, [{ text: TEXTS.submitted(name) }]).catch(() => undefined);
  } catch (error) {
    const final = lastTry || giveUp || error instanceof RefusedSubmission;
    logger.error(`telegram: submission ${ref.id} ${final ? "failed" : "interrupted"}`, {
      error: String(error),
    });
    await ref.update({
      status: final ? "failed" : "pending",
      error: String(error).slice(0, 1000),
    });
    if (!final) return;
    // The slug it had reserved is freed, unless a lesson is there to hear.
    const slug = data.slug ?? ((await ref.get()).data()?.slug as string | undefined);
    const reserved = slug ? await lessons().find(slug) : null;
    if (slug && reserved && !reserved.data.mediaUrl) await lessons().remove(slug);
    await sendReplies(data.chatId, [{ text: TEXTS.submitFailed(name) }]).catch(() => undefined);
  }
}

/** A large lesson fills the disk, which is memory here, and one CPU. */
const HEAVY = {
  secrets: [TELEGRAM_BOT_TOKEN],
  memory: "2GiB" as const,
  timeoutSeconds: 540,
  // One lesson at a time per instance: two of 200 MB would not fit together.
  concurrency: 1,
};

export const onTelegramSubmission = onDocumentCreated(
  { ...HEAVY, document: "telegramSubmissions/{submissionId}" },
  async (event) => {
    if (event.data) await processSubmission(event.data.ref);
  },
);

/**
 * A submission whose function was cut (a timeout, a full memory, a deployment)
 * stayed "processing" for ever, and nobody knew. One is taken up at each run,
 * the oldest first.
 */
export const retryTelegramSubmissions = onSchedule(
  { ...HEAVY, schedule: "every 10 minutes", maxInstances: 1 },
  async () => {
    const waiting = await submissions().where("status", "in", ["pending", "processing"]).get();
    const now = Date.now();
    const stuck = waiting.docs
      .filter(
        (d) => claim(d.data() as SubmissionState, now) && isStuck(d.data() as SubmissionState, now),
      )
      .sort((a, b) => a.createTime.toMillis() - b.createTime.toMillis());
    if (stuck.length === 0) return;
    logger.warn("telegram: submissions taken up again", { ids: stuck.map((d) => d.id) });
    await processSubmission(stuck[0].ref);
  },
);
