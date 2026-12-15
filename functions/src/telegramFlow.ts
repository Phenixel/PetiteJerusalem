/**
 * Authors' Telegram bot, the pure part: the conversation that leads from an
 * audio file to a chiour ready to be dropped off. No dependency on
 * firebase-functions, so the site's unit tests can cover it
 * (src/__tests__/telegramFlow.test.ts).
 *
 * The author sends an audio (voice message, audio file, or audio document),
 * the bot asks its questions one at a time (title, description, series,
 * episode, categories), shows the summary, and on « Envoyer » returns the
 * draft to drop off (`submit`). The rest (Firestore, download, Storage)
 * lives in telegram.ts.
 *
 * An audio received while a lesson is being described waits its turn in
 * `queue`: an author can send a whole series at once.
 *
 * What the bot writes to authors stays in French (TEXTS, BUTTONS): the
 * authors are French speakers, like the studio's audience.
 */
import { createHmac } from "node:crypto";

/** Telegram's hosted Bot API, used until the bot moves to our own server. */
export const HOSTED_API_BASE = "https://api.telegram.org";

/** What the hosted Bot API lets a bot download: 20 MB. */
export const HOSTED_DOWNLOAD_MAX = 20 * 1024 * 1024;

/**
 * Through our own Bot API server (docs/telegram.md), Telegram sets no limit:
 * the studio's then applies (200 MB, storage.rules).
 */
export const SELF_HOSTED_DOWNLOAD_MAX = 200 * 1024 * 1024;

/** What the bot can receive through the Bot API at `apiBase`. */
export function downloadMax(apiBase: string): number {
  return apiBase === HOSTED_API_BASE ? HOSTED_DOWNLOAD_MAX : SELF_HOSTED_DOWNLOAD_MAX;
}

/** Same bounds as the studio (functions/src/studio.ts, parseMetadata). */
export const LIMITS = {
  name: 200,
  description: 5000,
  serieName: 200,
  categories: 10,
  category: 60,
  episode: 10000,
} as const;

/** A received audio, as Telegram describes it (the file stays on Telegram). */
export interface AudioRef {
  fileId: string;
  fileUniqueId: string;
  kind: "voice" | "audio" | "document";
  fileSize: number | null;
  /** In seconds; Telegram gives it for a voice message or an audio, not a document. */
  duration: number | null;
  mimeType: string | null;
  fileName: string | null;
}

export type Step =
  | "title"
  | "description"
  | "serie"
  | "newSerie"
  | "episode"
  | "categories"
  | "confirm"
  | "edit";

/** The lesson being described. */
export interface Draft {
  audio: AudioRef;
  step: Step;
  /** Correcting a single field from the summary: go back to it afterwards. */
  editing: boolean;
  name: string | null;
  description: string;
  serieId: string | null;
  newSerieName: string | null;
  episode: number | null;
  categories: string[];
  /** The series offered on the last keyboard (a button carries a rank, not an id). */
  serieChoices: string[];
  /** The categories offered on the last keyboard. */
  categoryChoices: string[];
}

export interface ChatState {
  draft: Draft | null;
  queue: AudioRef[];
}

/** What we know about the author, read again on each message. */
export interface AuthorContext {
  series: { id: string; name: string; nextEpisode: number }[];
  /** The categories of their chiourim, offered as buttons. */
  categories: string[];
}

export interface Button {
  text: string;
  data: string;
}

export interface Reply {
  text: string;
  buttons?: Button[][];
}

export type Input =
  | { type: "audio"; audio: AudioRef }
  | { type: "text"; text: string }
  | { type: "button"; data: string };

export interface Outcome {
  state: ChatState;
  replies: Reply[];
  /** The draft the author confirmed, to drop off. */
  submit?: Draft;
  /** A button from a question already answered: nothing changed. */
  stale?: boolean;
  /** The first reply replaces the message of the tapped button instead of following it. */
  edit?: boolean;
}

export const EMPTY_STATE: ChatState = { draft: null, queue: [] };

// ---- Typography -------------------------------------------------------------

const NARROW_NBSP = " ";
const NBSP = " ";

/**
 * French non-breaking spaces (see CLAUDE.md), applied to the text written
 * here only: a tagged template (fr`Titre : ${name}`) fixes its literal parts
 * and leaves what the author typed untouched.
 */
export function fr(strings: TemplateStringsArray, ...values: unknown[]): string {
  const fix = (part: string) =>
    part
      .replace(/ ([!?;])/g, `${NARROW_NBSP}$1`)
      .replace(/ :/g, `${NBSP}:`)
      .replace(/« /g, `«${NBSP}`)
      .replace(/ »/g, `${NBSP}»`);
  return strings.reduce(
    (text, part, i) => text + fix(part) + (i < values.length ? String(values[i]) : ""),
    "",
  );
}

// ---- The texts --------------------------------------------------------------

export const TEXTS = {
  welcome: (auteurName: string) =>
    fr`Bonjour ${auteurName}, vous êtes relié à Petite Jérusalem.\n\n` +
    fr`Pour déposer un cours, envoyez-moi son audio ici : un message vocal, ou le fichier audio (mp3, m4a…). ` +
    fr`Je vous poserai ensuite quelques questions (titre, description, série), puis le cours arrivera chez l'équipe, qui le relira avant de le publier.\n\n` +
    fr`Vous pouvez envoyer plusieurs audios d'un coup : je les prends l'un après l'autre.`,
  help:
    fr`Envoyez-moi l'audio d'un cours (message vocal ou fichier audio) : je vous demanderai son titre, sa description et sa série, puis je le transmettrai à l'équipe.\n\n` +
    fr`/annuler abandonne le cours en cours.\n/passer saute une question facultative.`,
  notLinked:
    fr`Ce bot reçoit les cours des auteurs de Petite Jérusalem. ` +
    fr`Pour l'utiliser, ouvrez le lien Telegram que l'équipe vous a transmis.`,
  badLink: fr`Ce lien n'est pas valide, ou il a été remplacé. Demandez-en un nouveau à l'équipe.`,
  revoked: fr`Votre lien a été remplacé ou retiré. Ouvrez le nouveau lien que l'équipe vous a transmis.`,
  idle: fr`Pour déposer un cours, envoyez-moi son audio : un message vocal, ou le fichier audio.`,
  notAudio: fr`Je ne sais recevoir que des audios : un message vocal, ou un fichier audio (mp3, m4a, ogg, wav, aac).`,
  video: fr`Je ne prends pas les vidéos : envoyez seulement le son, en message vocal ou en fichier audio.`,
  tooBig: (sizeMb: string, maxMb: string) =>
    fr`Ce fichier fait ${sizeMb} Mo : je ne peux pas recevoir plus de ${maxMb} Mo. ` +
    fr`Envoyez-le plutôt en message vocal (bien plus léger), ou coupé en plusieurs parties, ou déposez-le par votre lien studio.`,
  queued: (waiting: number) =>
    waiting === 1
      ? fr`Bien reçu : je le garde pour juste après le cours en cours.`
      : fr`Bien reçu : je le garde, ${waiting} audios attendent après le cours en cours.`,
  nextAudio: (audio: AudioRef) => fr`Passons à l'audio suivant (${describeAudio(audio)}).`,
  askTitle: fr`Quel est le titre du cours ?`,
  askTitleFirst: (audio: AudioRef) =>
    fr`Bien reçu (${describeAudio(audio)}). Quel est le titre du cours ?`,
  titleTooLong: fr`Ce titre est trop long (${LIMITS.name} caractères au plus). Quel titre, plus court ?`,
  askDescription: fr`Quelques mots pour présenter le cours ? (ou « Passer »)`,
  descriptionTooLong: fr`Cette description est trop longue (${LIMITS.description} caractères au plus). Pouvez-vous la raccourcir ?`,
  askSerie: fr`Ce cours fait-il partie d'une série ?`,
  askSerieNone: fr`Ce cours fait-il partie d'une série ? Vous n'en avez pas encore : vous pouvez en créer une.`,
  askNewSerie: fr`Quel est le nom de la nouvelle série ?`,
  serieNameTooLong: fr`Ce nom est trop long (${LIMITS.serieName} caractères au plus). Quel nom, plus court ?`,
  serieFromText: (name: string) => fr`Série « ${name} ».`,
  newSerieFromText: (name: string) => fr`Je créerai la série « ${name} ».`,
  askEpisode: fr`Quel est son numéro dans la série ?`,
  badEpisode: fr`Il me faut un nombre entier, par exemple 4. Quel est son numéro dans la série ?`,
  askCategories: fr`Des catégories ? Touchez celles qui conviennent, ou écrivez-en de nouvelles (séparées par des virgules), puis « Valider ».`,
  askCategoriesNone: fr`Des catégories ? Écrivez-les, séparées par des virgules (par exemple : Michna, Pessah), ou « Passer ».`,
  tooManyCategories: fr`${LIMITS.categories} catégories au plus.`,
  categoriesAdded: (list: string) => fr`Catégories : ${list}. D'autres ? Sinon « Valider ».`,
  useButtons: fr`Touchez un des boutons ci-dessous.`,
  askEdit: fr`Que voulez-vous corriger ?`,
  cancelled: (name: string | null) =>
    name ? fr`Le cours « ${name} » est abandonné.` : fr`Le cours est abandonné.`,
  nothingToCancel: fr`Aucun cours en cours.`,
  sending: fr`J'envoie le cours à l'équipe, je vous préviens dès qu'il est arrivé.`,
  submitted: (name: string) =>
    fr`Le cours « ${name} » est bien arrivé. L'équipe le relira, puis il paraîtra dans l'app. Merci !`,
  submitFailed: (name: string) =>
    fr`Je n'ai pas pu enregistrer le cours « ${name} ». Renvoyez-moi l'audio pour réessayer ; si cela recommence, prévenez l'équipe.`,
  error: fr`Un souci de mon côté : réessayez dans un instant.`,
  stale: fr`Cette question est déjà passée.`,
} as const;

export const BUTTONS = {
  skip: "Passer",
  newSerie: "Nouvelle série",
  noSerie: "Pas de série",
  noEpisode: "Sans numéro",
  validate: "Valider",
  send: "Envoyer",
  edit: "Corriger",
  cancel: "Annuler",
  back: "Retour au récapitulatif",
  fields: {
    title: "Titre",
    description: "Description",
    serie: "Série",
    episode: "Épisode",
    categories: "Catégories",
  },
} as const;

// ---- Reading a Telegram message ---------------------------------------------

const AUDIO_FILE_EXTENSIONS = ["mp3", "m4a", "wav", "ogg", "oga", "opus", "aac", "flac", "amr"];

/** The subset of a Telegram message we need. */
export interface TelegramFile {
  file_id: string;
  file_unique_id: string;
  file_size?: number;
  duration?: number;
  mime_type?: string;
  file_name?: string;
}

export interface TelegramMessageLike {
  text?: string;
  voice?: TelegramFile;
  audio?: TelegramFile;
  document?: TelegramFile;
  video?: unknown;
  video_note?: unknown;
}

export type AudioReading =
  | { audio: AudioRef }
  | { error: "notAudio" | "video" }
  | { error: "tooBig"; sizeMb: string; maxMb: string }
  | null;

function extensionOf(fileName: string | null | undefined): string {
  const match = /\.([a-z0-9]+)$/i.exec(fileName ?? "");
  return match ? match[1].toLowerCase() : "";
}

/**
 * The audio of a message, if it carries one. A document only counts when it
 * is declared as audio, or named like one (a forwarded WhatsApp voice note
 * arrives as an `.opus` document). `null`: the message has no file at all.
 */
export function audioFromMessage(message: TelegramMessageLike, maxBytes: number): AudioReading {
  if (message.video || message.video_note) return { error: "video" };
  let kind: AudioRef["kind"];
  let file: TelegramFile;
  if (message.voice) {
    kind = "voice";
    file = message.voice;
  } else if (message.audio) {
    kind = "audio";
    file = message.audio;
  } else if (message.document) {
    const mime = message.document.mime_type ?? "";
    const isAudio =
      mime.startsWith("audio/") ||
      AUDIO_FILE_EXTENSIONS.includes(extensionOf(message.document.file_name));
    if (!isAudio) return { error: "notAudio" };
    kind = "document";
    file = message.document;
  } else {
    return null;
  }
  if (file.file_size != null && file.file_size > maxBytes) {
    return {
      error: "tooBig",
      sizeMb: (file.file_size / 1048576).toFixed(0),
      maxMb: (maxBytes / 1048576).toFixed(0),
    };
  }
  return {
    audio: {
      fileId: file.file_id,
      fileUniqueId: file.file_unique_id,
      kind,
      fileSize: file.file_size ?? null,
      duration: typeof file.duration === "number" && file.duration > 0 ? file.duration : null,
      mimeType: file.mime_type ?? null,
      fileName: file.file_name ?? null,
    },
  };
}

/** « message vocal, 12 min », « cours.mp3, 45 min »...: so the author knows which one. */
export function describeAudio(audio: AudioRef): string {
  const minutes =
    audio.duration != null
      ? audio.duration < 60
        ? `${audio.duration} s`
        : `${Math.round(audio.duration / 60)} min`
      : null;
  const what = audio.kind === "voice" ? "message vocal" : (audio.fileName ?? "fichier audio");
  return minutes ? `${what}, ${minutes}` : what;
}

// ---- The conversation -------------------------------------------------------

/** The steps that accept « Passer » (and /passer). */
const SKIPPABLE: Step[] = ["description", "serie", "episode", "categories"];

function newDraft(audio: AudioRef): Draft {
  return {
    audio,
    step: "title",
    editing: false,
    name: null,
    description: "",
    serieId: null,
    newSerieName: null,
    episode: null,
    categories: [],
    serieChoices: [],
    categoryChoices: [],
  };
}

function hasSerie(draft: Draft): boolean {
  return draft.serieId != null || draft.newSerieName != null;
}

function serieName(draft: Draft, ctx: AuthorContext): string | null {
  if (draft.newSerieName) return draft.newSerieName;
  if (draft.serieId) return ctx.series.find((s) => s.id === draft.serieId)?.name ?? draft.serieId;
  return null;
}

/** The suggested number: the next one in the series, 1 for a new series. */
function suggestedEpisode(draft: Draft, ctx: AuthorContext): number {
  if (draft.serieId) return ctx.series.find((s) => s.id === draft.serieId)?.nextEpisode ?? 1;
  return 1;
}

/** The categories to offer: the author's, then those already picked. */
function categoryOptions(draft: Draft, ctx: AuthorContext): string[] {
  return [...new Set([...ctx.categories, ...draft.categories])]
    .sort((a, b) => a.localeCompare(b, "fr"))
    .slice(0, 24);
}

/** Buttons, two per row. */
function rows(buttons: Button[], perRow = 2): Button[][] {
  const out: Button[][] = [];
  for (let i = 0; i < buttons.length; i += perRow) out.push(buttons.slice(i, i + perRow));
  return out;
}

/** Asks the question of step `step`; updates the offered choices. */
function ask(
  draft: Draft,
  step: Step,
  ctx: AuthorContext,
  lead?: string,
): { draft: Draft; reply: Reply } {
  const next: Draft = { ...draft, step };
  const prefix = lead ? `${lead}\n\n` : "";
  switch (step) {
    case "title":
      return { draft: next, reply: { text: prefix + TEXTS.askTitle } };
    case "description":
      return {
        draft: next,
        reply: {
          text: prefix + TEXTS.askDescription,
          buttons: [[{ text: BUTTONS.skip, data: "description:skip" }]],
        },
      };
    case "serie": {
      const series = [...ctx.series].sort((a, b) => a.name.localeCompare(b.name, "fr"));
      next.serieChoices = series.map((s) => s.id);
      return {
        draft: next,
        reply: {
          text: prefix + (series.length ? TEXTS.askSerie : TEXTS.askSerieNone),
          buttons: [
            ...rows(
              series.map((s, i) => ({ text: s.name, data: `serie:${i}` })),
              1,
            ),
            [
              { text: BUTTONS.newSerie, data: "serie:new" },
              { text: BUTTONS.noSerie, data: "serie:none" },
            ],
          ],
        },
      };
    }
    case "newSerie":
      return { draft: next, reply: { text: prefix + TEXTS.askNewSerie } };
    case "episode": {
      const n = suggestedEpisode(draft, ctx);
      return {
        draft: next,
        reply: {
          text: prefix + TEXTS.askEpisode,
          buttons: [
            [
              { text: `Épisode ${n}`, data: `episode:${n}` },
              { text: BUTTONS.noEpisode, data: "episode:none" },
            ],
          ],
        },
      };
    }
    case "categories": {
      const options = categoryOptions(draft, ctx);
      next.categoryChoices = options;
      return {
        draft: next,
        reply: {
          text: prefix + (options.length ? TEXTS.askCategories : TEXTS.askCategoriesNone),
          buttons: categoryKeyboard(next),
        },
      };
    }
    case "confirm":
      return { draft: { ...next, editing: false }, reply: summary(next, ctx, prefix) };
    case "edit":
      return {
        draft: next,
        reply: {
          text: prefix + TEXTS.askEdit,
          buttons: [
            ...rows(
              [
                { text: BUTTONS.fields.title, data: "edit:title" },
                { text: BUTTONS.fields.description, data: "edit:description" },
                { text: BUTTONS.fields.serie, data: "edit:serie" },
                ...(hasSerie(draft)
                  ? [{ text: BUTTONS.fields.episode, data: "edit:episode" }]
                  : []),
                { text: BUTTONS.fields.categories, data: "edit:categories" },
              ],
              2,
            ),
            [{ text: BUTTONS.back, data: "edit:back" }],
          ],
        },
      };
  }
}

function categoryKeyboard(draft: Draft): Button[][] {
  const toggles = draft.categoryChoices.map((cat, i) => ({
    text: draft.categories.includes(cat) ? `✓ ${cat}` : cat,
    data: `cat:${i}`,
  }));
  return [
    ...rows(toggles, 2),
    [{ text: draft.categories.length ? BUTTONS.validate : BUTTONS.skip, data: "cat:ok" }],
  ];
}

/** The summary, with its three buttons. */
function summary(draft: Draft, ctx: AuthorContext, prefix = ""): Reply {
  const serie = serieName(draft, ctx);
  const lines = [
    fr`Voici le cours :`,
    "",
    fr`Titre : ${draft.name ?? ""}`,
    fr`Description : ${draft.description || "(aucune)"}`,
    fr`Série : ${serie ? (draft.newSerieName ? `${serie} (nouvelle)` : serie) : "(aucune)"}`,
    ...(serie ? [fr`Épisode : ${draft.episode ?? "(sans numéro)"}`] : []),
    fr`Catégories : ${draft.categories.length ? draft.categories.join(", ") : "(aucune)"}`,
    fr`Audio : ${describeAudio(draft.audio)}`,
  ];
  return {
    text: prefix + lines.join("\n"),
    buttons: [
      [{ text: BUTTONS.send, data: "confirm:send" }],
      [
        { text: BUTTONS.edit, data: "confirm:edit" },
        { text: BUTTONS.cancel, data: "confirm:cancel" },
      ],
    ],
  };
}

/** The step after the one just filled in (or the summary, when correcting). */
function after(draft: Draft, filled: Step): Step {
  if (draft.editing) {
    // A newly picked series asks for its number before going back.
    if (filled === "serie" || filled === "newSerie") return hasSerie(draft) ? "episode" : "confirm";
    return "confirm";
  }
  switch (filled) {
    case "title":
      return "description";
    case "description":
      return "serie";
    case "serie":
    case "newSerie":
      return hasSerie(draft) ? "episode" : "categories";
    case "episode":
      return "categories";
    default:
      return "confirm";
  }
}

function advance(
  state: ChatState,
  draft: Draft,
  filled: Step,
  ctx: AuthorContext,
  lead?: string,
): Outcome {
  const { draft: next, reply } = ask(draft, after(draft, filled), ctx, lead);
  return { state: { ...state, draft: next }, replies: [reply] };
}

/** Ends the current lesson (sent or dropped) and moves on to the next queued one. */
function finish(state: ChatState, ctx: AuthorContext, replies: Reply[]): Outcome {
  const [nextAudio, ...queue] = state.queue;
  if (!nextAudio) return { state: { draft: null, queue: [] }, replies };
  const { draft, reply } = ask(newDraft(nextAudio), "title", ctx, TEXTS.nextAudio(nextAudio));
  return { state: { draft, queue }, replies: [...replies, reply] };
}

/** The categories of an input such as « Michna, Pessah »: trimmed and bounded. */
export function parseCategories(text: string): string[] {
  return text
    .split(/[,;\n]/)
    .map((c) => c.trim().replace(/\s+/g, " "))
    .filter((c) => c && c.length <= LIMITS.category);
}

/** A valid episode integer, or null. */
export function parseEpisode(text: string): number | null {
  const match = /^\s*(?:(?:épisode|episode|ep\.?|n°|no|#)\s*)?(\d{1,5})\s*$/i.exec(text);
  if (!match) return null;
  const n = Number(match[1]);
  return n >= 1 && n <= LIMITS.episode ? n : null;
}

function repeat(state: ChatState, draft: Draft, ctx: AuthorContext, lead?: string): Outcome {
  const { draft: next, reply } = ask(draft, draft.step, ctx, lead);
  return { state: { ...state, draft: next }, replies: [reply] };
}

/** A typed answer to the current question. */
function onText(state: ChatState, draft: Draft, text: string, ctx: AuthorContext): Outcome {
  const value = text.trim();
  switch (draft.step) {
    case "title":
      if (!value) return repeat(state, draft, ctx);
      if (value.length > LIMITS.name) return repeat(state, draft, ctx, TEXTS.titleTooLong);
      return advance(state, { ...draft, name: value }, "title", ctx);
    case "description":
      if (value.length > LIMITS.description)
        return repeat(state, draft, ctx, TEXTS.descriptionTooLong);
      return advance(state, { ...draft, description: value }, "description", ctx);
    case "serie": {
      // A typed name: an existing series if the name matches, else a new one.
      if (!value) return repeat(state, draft, ctx);
      if (value.length > LIMITS.serieName) return repeat(state, draft, ctx, TEXTS.serieNameTooLong);
      const known = ctx.series.find(
        (s) => s.name.localeCompare(value, "fr", { sensitivity: "base" }) === 0,
      );
      const next = known
        ? { ...draft, serieId: known.id, newSerieName: null }
        : { ...draft, serieId: null, newSerieName: value };
      return advance(
        state,
        next,
        "serie",
        ctx,
        known ? TEXTS.serieFromText(known.name) : TEXTS.newSerieFromText(value),
      );
    }
    case "newSerie":
      if (!value) return repeat(state, draft, ctx);
      if (value.length > LIMITS.serieName) return repeat(state, draft, ctx, TEXTS.serieNameTooLong);
      return advance(state, { ...draft, serieId: null, newSerieName: value }, "newSerie", ctx);
    case "episode": {
      const n = parseEpisode(value);
      if (n == null) return repeat(state, draft, ctx, TEXTS.badEpisode);
      return advance(state, { ...draft, episode: n }, "episode", ctx);
    }
    case "categories": {
      const added = parseCategories(value);
      if (!added.length) return repeat(state, draft, ctx);
      const categories = [...new Set([...draft.categories, ...added])];
      if (categories.length > LIMITS.categories)
        return repeat(state, draft, ctx, TEXTS.tooManyCategories);
      const next = { ...draft, categories };
      return repeat(state, next, ctx, TEXTS.categoriesAdded(categories.join(", ")));
    }
    case "confirm":
    case "edit":
      return repeat(state, draft, ctx, TEXTS.useButtons);
  }
}

/** « Passer »: the step's empty value, then the next step. */
function onSkip(state: ChatState, draft: Draft, ctx: AuthorContext): Outcome {
  switch (draft.step) {
    case "description":
      return advance(state, { ...draft, description: "" }, "description", ctx);
    case "serie":
      return advance(
        state,
        { ...draft, serieId: null, newSerieName: null, episode: null },
        "serie",
        ctx,
      );
    case "episode":
      return advance(state, { ...draft, episode: null }, "episode", ctx);
    case "categories":
      return advance(state, draft, "categories", ctx);
    default:
      return repeat(state, draft, ctx);
  }
}

const STALE: Omit<Outcome, "state"> = { replies: [], stale: true };

/** A tapped button. A button from a question already answered changes nothing. */
function onButton(state: ChatState, draft: Draft, data: string, ctx: AuthorContext): Outcome {
  const [step, value = ""] = data.split(":");
  const expected = step === "cat" ? "categories" : step;
  if (expected !== draft.step) return { state, ...STALE };

  switch (draft.step) {
    case "description":
      return value === "skip" ? onSkip(state, draft, ctx) : { state, ...STALE };
    case "serie": {
      if (value === "none") return onSkip(state, draft, ctx);
      if (value === "new") return repeat(state, { ...draft, step: "newSerie" }, ctx);
      const serieId = draft.serieChoices[Number(value)];
      if (!serieId || !ctx.series.some((s) => s.id === serieId)) return { state, ...STALE };
      const changed = serieId !== draft.serieId;
      return advance(
        state,
        { ...draft, serieId, newSerieName: null, episode: changed ? null : draft.episode },
        "serie",
        ctx,
      );
    }
    case "episode": {
      if (value === "none") return onSkip(state, draft, ctx);
      const n = parseEpisode(value);
      return n == null
        ? { state, ...STALE }
        : advance(state, { ...draft, episode: n }, "episode", ctx);
    }
    case "categories": {
      if (value === "ok") return advance(state, draft, "categories", ctx);
      const cat = draft.categoryChoices[Number(value)];
      if (cat == null) return { state, ...STALE };
      const categories = draft.categories.includes(cat)
        ? draft.categories.filter((c) => c !== cat)
        : [...draft.categories, cat];
      if (categories.length > LIMITS.categories)
        return repeat(state, draft, ctx, TEXTS.tooManyCategories);
      return { ...repeat(state, { ...draft, categories }, ctx), edit: true };
    }
    case "confirm":
      if (value === "send")
        return { ...finish(state, ctx, [{ text: TEXTS.sending }]), submit: draft };
      if (value === "edit")
        return { ...repeat(state, { ...draft, step: "edit" }, ctx), edit: true };
      if (value === "cancel") return finish(state, ctx, [{ text: TEXTS.cancelled(draft.name) }]);
      return { state, ...STALE };
    case "edit": {
      if (value === "back") {
        return { ...repeat(state, { ...draft, step: "confirm" }, ctx), edit: true };
      }
      const fields: Record<string, Step> = {
        title: "title",
        description: "description",
        serie: "serie",
        episode: "episode",
        categories: "categories",
      };
      const target = fields[value];
      if (!target || (target === "episode" && !hasSerie(draft))) return { state, ...STALE };
      return repeat(state, { ...draft, step: target, editing: true }, ctx);
    }
    default:
      return { state, ...STALE };
  }
}

/**
 * The heart of the bot: the conversation state, what the author just sent,
 * and what we know about them; returns the new state and the replies.
 * Linking (/start <token>) is handled before, in telegram.ts.
 */
export function converse(state: ChatState, input: Input, ctx: AuthorContext): Outcome {
  const draft = state.draft;

  if (input.type === "audio") {
    if (!draft) {
      const { draft: next, reply } = ask(newDraft(input.audio), "title", ctx);
      return {
        state: { ...state, draft: next },
        replies: [{ ...reply, text: TEXTS.askTitleFirst(input.audio) }],
      };
    }
    // The same file sent again (Telegram keeps its unique id): once is enough.
    const known = [draft.audio, ...state.queue].some(
      (a) => a.fileUniqueId === input.audio.fileUniqueId,
    );
    const queue = known ? state.queue : [...state.queue, input.audio];
    return { state: { ...state, queue }, replies: [{ text: TEXTS.queued(queue.length) }] };
  }

  if (input.type === "text") {
    const command = /^\/([a-z]+)(?:@\w+)?\b/i.exec(input.text.trim())?.[1]?.toLowerCase();
    if (command === "annuler" || command === "cancel") {
      if (!draft) return { state, replies: [{ text: TEXTS.nothingToCancel }] };
      return finish(state, ctx, [{ text: TEXTS.cancelled(draft.name) }]);
    }
    if (command === "aide" || command === "help" || command === "start") {
      return { state, replies: [{ text: TEXTS.help }] };
    }
    if (!draft) return { state, replies: [{ text: TEXTS.idle }] };
    if (command === "passer" || command === "skip") {
      return SKIPPABLE.includes(draft.step) ? onSkip(state, draft, ctx) : repeat(state, draft, ctx);
    }
    if (command) return repeat(state, draft, ctx, TEXTS.help);
    return onText(state, draft, input.text, ctx);
  }

  if (!draft) return { state, ...STALE };
  return onButton(state, draft, input.data, ctx);
}

// ---- Webhook and audio file -------------------------------------------------

/**
 * The secret Telegram sends back on each webhook call (header
 * X-Telegram-Bot-Api-Secret-Token), derived from the bot token: a single
 * secret to keep, TELEGRAM_BOT_TOKEN. The same derivation lives in
 * scripts/lib/backoffice.mjs (telegramWebhookSecret), which registers it
 * with Telegram; a test checks that both agree.
 */
export function webhookSecret(botToken: string): string {
  return createHmac("sha256", "petite-jerusalem/telegram-webhook").update(botToken).digest("hex");
}

/** What the app plays everywhere (iOS included), kept as is. */
const KEPT_FORMATS = ["mp3", "m4a", "aac"];

const MIME_EXTENSIONS: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/m4a": "m4a",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/opus": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/flac": "flac",
};

/**
 * The format of the received file and what to do with it. A Telegram voice
 * message is Opus in an Ogg container, which Safari only learned to play
 * late: it is converted to mp3, like anything that is not mp3, m4a or aac.
 * `filePath` is the path getFile returns ("voice/file_12.oga", or an
 * absolute path through our own server: only its extension counts).
 */
export function audioFormat(
  audio: Pick<AudioRef, "mimeType" | "fileName">,
  filePath: string,
): { source: string; target: string; transcode: boolean } {
  const source =
    extensionOf(filePath) ||
    extensionOf(audio.fileName) ||
    MIME_EXTENSIONS[audio.mimeType ?? ""] ||
    "bin";
  const normalized = source === "mpga" || source === "mpeg" ? "mp3" : source;
  if (KEPT_FORMATS.includes(normalized)) {
    return { source: normalized, target: normalized, transcode: false };
  }
  return { source: normalized, target: "mp3", transcode: true };
}

/**
 * Where to fetch a file getFile described, under `<api>/file/bot<token>/`.
 * The hosted API gives a path relative to the bot ("voice/file_12.oga"). Our
 * own server, started with --local, gives the absolute path on its disk
 * ("/var/lib/telegram-bot-api/<token>/voice/file_12.oga") and does not serve
 * it: its reverse proxy serves the bot's directory at that same address
 * (docs/telegram.md), so what follows the token is the relative path.
 */
export function fileDownloadPath(filePath: string, token: string): string {
  if (!filePath.startsWith("/")) return filePath;
  const marker = `/${token}/`;
  const at = filePath.indexOf(marker);
  if (at < 0) throw new Error("The Bot API server returned a path outside the bot's directory.");
  return filePath.slice(at + marker.length);
}

/** The duration ffmpeg prints first ("Duration: 00:12:34.56"), in seconds. */
export function parseFfmpegDuration(stderr: string): number | null {
  const match = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(stderr);
  if (!match) return null;
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return seconds > 0 ? Math.round(seconds) : null;
}
