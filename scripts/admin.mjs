#!/usr/bin/env node
/**
 * Le backoffice en ligne de commande : ce que font les pages /admin, sans
 * l'interface. Pour Claude (« ajoute une information pour la mise en ligne »),
 * pour la CI (les notes de version en information), et à la main.
 *
 *   node scripts/admin.mjs aide
 *
 * Tout est décrit dans docs/backoffice-cli.md. Les garde-fous :
 * - une commande qui écrit ne fait qu'un essai (ce qu'elle écrirait) tant
 *   qu'on ne passe pas --confirmer ;
 * - une notification ne part qu'avec --notifier, jamais par défaut ;
 * - --emulateur vise les émulateurs locaux (npm run dev:local) au lieu de la
 *   production.
 *
 * Access: the Firebase admin SDK (the one from functions,
 * functions/node_modules). Locally, the gcloud account admin@phenixel.fr when
 * it is signed in (or the one given by --compte), without depending on the
 * machine's ADC; otherwise Google's Application Default Credentials (ADC); in
 * CI, the service account set up by google-github-actions/auth.
 */
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { hostname, userInfo } from "node:os";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import {
  AUDIO_CONTENT_TYPES,
  BackofficeInputError,
  PERPETUAL_SESSION_ID,
  describePrayerName,
  findTopic,
  perpetualChainSession,
  announcementFields,
  audioExtension,
  linkWithPollPage,
  pollFields,
  downloadUrl,
  isWorkingLink,
  localizedText,
  parseKind,
  parseSupportStatus,
  supportReplyText,
  supportStatusLabel,
  parseList,
  releaseAnnouncement,
  releaseAnnouncementId,
  searchCatalog,
  slugify,
  studioLink,
  studioLinkExpiry,
  telegramLink,
  telegramWebhookSecret,
  topicSummaries,
  texteFields,
  versionOf,
} from "./lib/backoffice.mjs";
import { cleanGuestEmails } from "./lib/guest-emails.mjs";
import { roundReaders, roundToRestore } from "./lib/perpetual-rounds.mjs";

/** Where the lessons live, and how they go online: shared with the functions. */
const { DRAFTS, PUBLISHED, lessonStore } = createRequire(import.meta.url)(
  "../functions/src/lessonStore.js",
);

const PROJECT_ID = "petite-jerusalem-dev";
const STORAGE_BUCKET = "petite-jerusalem-dev.firebasestorage.app";
const REPO = "Phenixel/PetiteJerusalem";
const EMULATORS = { firestore: "localhost:8470", storage: "localhost:8472" };
/** The Cloud Function that receives the bot's messages (functions/src/telegram.ts). */
const TELEGRAM_WEBHOOK_URL = `https://us-central1-${PROJECT_ID}.cloudfunctions.net/telegramWebhook`;

// ---- Options -----------------------------------------------------------------

const OPTIONS = {
  confirmer: { type: "boolean" },
  emulateur: { type: "boolean" },
  json: { type: "boolean" },
  aide: { type: "boolean", short: "h" },
  // Informations
  type: { type: "string" },
  titre: { type: "string" },
  texte: { type: "string" },
  "texte-fichier": { type: "string" },
  "titre-en": { type: "string" },
  "texte-en": { type: "string" },
  "titre-he": { type: "string" },
  "texte-he": { type: "string" },
  lien: { type: "string" },
  "lien-texte": { type: "string" },
  version: { type: "string" },
  "corrige-dans": { type: "string" },
  choix: { type: "string", multiple: true },
  "choix-en": { type: "string", multiple: true },
  "choix-he": { type: "string", multiple: true },
  "choix-multiples": { type: "boolean" },
  "choix-unique": { type: "boolean" },
  "sondage-clos": { type: "boolean" },
  "sondage-ouvert": { type: "boolean" },
  "sans-sondage": { type: "boolean" },
  publier: { type: "boolean" },
  depublier: { type: "boolean" },
  notifier: { type: "boolean" },
  resolu: { type: "boolean" },
  "en-cours": { type: "boolean" },
  tag: { type: "string" },
  fichier: { type: "string" },
  brouillon: { type: "boolean" },
  date: { type: "string" },
  // Chiourim
  description: { type: "string" },
  auteur: { type: "string" },
  serie: { type: "string" },
  "sans-serie": { type: "boolean" },
  episode: { type: "string" },
  categories: { type: "string" },
  niveau: { type: "string" },
  duree: { type: "string" },
  prolonger: { type: "boolean" },
  filtre: { type: "string" },
  recherche: { type: "string" },
  livre: { type: "string" },
  chapitre: { type: "string" },
  // Nous écrire
  clore: { type: "boolean" },
  sujet: { type: "string" },
  "sans-sujet": { type: "boolean" },
  // Perpetual chain
  sans: { type: "string", multiple: true },
  // Access
  compte: { type: "string" },
  // Telegram
  url: { type: "string" },
  serveur: { type: "string" },
};

const { values: opts, positionals } = parseArgs({
  options: OPTIONS,
  allowPositionals: true,
  strict: true,
});
const [command = "aide", ...args] = positionals;

if (opts.emulateur) {
  process.env.FIRESTORE_EMULATOR_HOST = EMULATORS.firestore;
  process.env.FIREBASE_STORAGE_EMULATOR_HOST = EMULATORS.storage;
}
const target = opts.emulateur ? "émulateurs locaux" : `production (${PROJECT_ID})`;
const apply = opts.confirmer === true;

/** Qui écrit, gardé sur le document (`updatedVia`). */
const VIA = process.env.GITHUB_ACTIONS
  ? `ci (${process.env.GITHUB_WORKFLOW ?? "GitHub Actions"})`
  : `cli (${userInfo().username}@${hostname()})`;

// ---- Firebase ------------------------------------------------------------------

/**
 * Une clé de compte de service passée par l'environnement, pour les machines
 * sans gcloud (sessions cloud de Claude Code) : `PJ_ADMIN_SERVICE_ACCOUNT`,
 * le JSON de la clé tel quel ou encodé en base64. Sans elle, les
 * identifiants par défaut de Google (ADC). Voir docs/backoffice-cli.md.
 */
let parsedKey;
function serviceAccount() {
  if (parsedKey !== undefined) return parsedKey;
  const raw = process.env.PJ_ADMIN_SERVICE_ACCOUNT?.trim();
  parsedKey = null;
  if (!raw || opts.emulateur) return parsedKey;
  try {
    const json = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    parsedKey = JSON.parse(json);
  } catch {
    fail("PJ_ADMIN_SERVICE_ACCOUNT illisible : le JSON de la clé, tel quel ou en base64.");
  }
  if (parsedKey.project_id !== PROJECT_ID) {
    fail(
      `PJ_ADMIN_SERVICE_ACCOUNT est une clé du projet ${parsedKey.project_id}, pas ${PROJECT_ID}.`,
    );
  }
  return parsedKey;
}

// Le SDK admin des functions : pas de dépendance de plus à la racine, et la
// CI l'installe déjà pour déployer (npm ci --prefix functions).
const requireFromFunctions = createRequire(new URL("../functions/package.json", import.meta.url));
let admin = null;

/** The owner's account, the one with rights on the project. */
const ADMIN_ACCOUNT = "admin@phenixel.fr";

function gcloud(argv) {
  return execFileSync("gcloud", argv, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/**
 * The gcloud account whose token the CLI uses, bypassing the ADC.
 *
 * The ADC is a single account for the whole machine: whoever switches
 * between a work and a personal account changes it along the way, and the
 * backoffice ended up refused. gcloud keeps every signed-in account side by
 * side (`gcloud auth list`): take the one from --compte (or PJ_ADMIN_COMPTE),
 * otherwise admin@phenixel.fr when it is signed in. Neither: null, and the
 * ADC applies. A service account key and the emulators come first.
 */
function gcloudAccount() {
  if (opts.emulateur || serviceAccount()) return null;
  const asked = opts.compte ?? process.env.PJ_ADMIN_COMPTE;
  let accounts;
  try {
    accounts = gcloud(["auth", "list", "--format=value(account)"]).split(/\s+/).filter(Boolean);
  } catch {
    if (asked) fail("--compte : gcloud introuvable sur ce poste.");
    return null;
  }
  if (asked) {
    if (!accounts.includes(asked)) {
      fail(`--compte : ${asked} n'est pas connecté dans gcloud (\`gcloud auth login ${asked}\`).`);
    }
    return asked;
  }
  return accounts.includes(ADMIN_ACCOUNT) ? ADMIN_ACCOUNT : null;
}

/**
 * An OAuth client that asks gcloud for this account's token, and asks again
 * before it expires (tokens last an hour).
 */
function gcloudAuthClient(account) {
  const { OAuth2Client } = requireFromFunctions("google-auth-library");
  const client = new OAuth2Client();
  client.refreshHandler = async () => {
    let token;
    try {
      token = gcloud(["auth", "print-access-token", `--account=${account}`]);
    } catch {
      fail(`gcloud ne donne plus de jeton pour ${account} : \`gcloud auth login ${account}\`.`);
    }
    return { access_token: token, expiry_date: Date.now() + 50 * 60 * 1000 };
  };
  return client;
}

function firebase() {
  if (admin) return admin;
  const account = gcloudAccount();
  if (account) {
    let Firestore, FieldValue, Timestamp, Storage;
    try {
      ({ Firestore, FieldValue, Timestamp } = requireFromFunctions("@google-cloud/firestore"));
      ({ Storage } = requireFromFunctions("@google-cloud/storage"));
    } catch {
      fail("firebase-admin introuvable : lancer d'abord `npm ci --prefix functions`.");
    }
    const authClient = gcloudAuthClient(account);
    admin = {
      db: new Firestore({ projectId: PROJECT_ID, authClient }),
      FieldValue,
      Timestamp,
      bucket: new Storage({ projectId: PROJECT_ID, authClient }).bucket(STORAGE_BUCKET),
      account,
    };
    return admin;
  }
  let app, firestore, storage;
  try {
    app = requireFromFunctions("firebase-admin/app");
    firestore = requireFromFunctions("firebase-admin/firestore");
    storage = requireFromFunctions("firebase-admin/storage");
  } catch {
    fail("firebase-admin introuvable : lancer d'abord `npm ci --prefix functions`.");
  }
  app.initializeApp({
    projectId: PROJECT_ID,
    storageBucket: STORAGE_BUCKET,
    ...(serviceAccount() ? { credential: app.cert(serviceAccount()) } : {}),
  });
  admin = {
    db: firestore.getFirestore(),
    FieldValue: firestore.FieldValue,
    Timestamp: firestore.Timestamp,
    bucket: storage.getStorage().bucket(STORAGE_BUCKET),
  };
  return admin;
}

// ---- Sortie --------------------------------------------------------------------

function fail(message) {
  console.error(`admin: ${message}`);
  process.exit(1);
}

function out(lines, data) {
  if (opts.json) console.log(JSON.stringify(data ?? null, null, 2));
  else for (const line of lines) console.log(line);
}

/** Une écriture : faite avec --confirmer, sinon seulement décrite. */
async function write(description, action) {
  if (!apply) {
    out([`[essai, ${target}] ${description}`, "Rien n'est écrit : relancer avec --confirmer."], {
      dryRun: true,
      target,
      description,
    });
    return false;
  }
  await action();
  return true;
}

const day = (value) => {
  const date = value?.toDate?.() ?? (value instanceof Date ? value : null);
  return date ? date.toISOString().slice(0, 16).replace("T", " ") : "-";
};

function readText(value, file) {
  if (file) return file === "-" ? readFileSync(0, "utf8") : readFileSync(file, "utf8");
  return value;
}

/** « 3 » → 3 ; vide → null ; autre chose qu'un entier positif : erreur. */
function episodeOf(value) {
  if (value === undefined || value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 10000) fail(`épisode invalide : ${value}`);
  return n;
}

// ---- Informations --------------------------------------------------------------

function announcementInput(existing = null) {
  const kind = opts.type ? parseKind(opts.type) : (existing?.kind ?? null);
  if (!kind) fail("--type requis : nouveaute, mise-a-jour, incident ou question.");
  const pick = (flag, current) => (opts[flag] !== undefined ? opts[flag] : (current ?? ""));
  const texteFr = readText(opts.texte, opts["texte-fichier"]);
  const published = opts.publier ? true : opts.depublier ? false : existing?.published === true;
  return {
    kind,
    title: localizedText(
      pick("titre", existing?.title?.fr),
      pick("titre-en", existing?.title?.en),
      pick("titre-he", existing?.title?.he),
    ),
    body: localizedText(
      texteFr !== undefined ? texteFr : existing?.body?.fr,
      pick("texte-en", existing?.body?.en),
      pick("texte-he", existing?.body?.he),
    ),
    link: pick("lien", existing?.link?.url),
    linkLabel: localizedText(pick("lien-texte", existing?.link?.label?.fr)),
    version: pick("version", existing?.version),
    fixedIn: pick("corrige-dans", existing?.fixedIn),
    resolved: opts.resolu ? true : opts["en-cours"] ? false : existing?.resolved === true,
    poll:
      kind === "question"
        ? pollFields(
            {
              choices: opts.choix,
              choicesEn: opts["choix-en"],
              choicesHe: opts["choix-he"],
              multiple: opts["choix-multiples"] ? true : opts["choix-unique"] ? false : undefined,
              closed: opts["sondage-clos"] ? true : opts["sondage-ouvert"] ? false : undefined,
              remove: opts["sans-sondage"] === true,
            },
            existing?.poll ?? null,
          )
        : null,
    published,
    notify: opts.notifier === true || existing?.notify === true,
  };
}

/**
 * `--date` : la date de publication à poser au lieu de maintenant, pour
 * reprendre un historique (les notes des versions passées). Une date à venir
 * est refusée : l'information serait cachée sous les autres jusque-là.
 */
function publicationDate() {
  if (!opts.date) return null;
  const date = new Date(opts.date);
  if (Number.isNaN(date.getTime()))
    fail(`--date illisible : ${opts.date} (AAAA-MM-JJ ou date ISO).`);
  if (date.getTime() > Date.now()) fail("--date ne peut pas être dans le futur.");
  // Une information antidatée est de l'historique : elle ne réveille personne.
  if (opts.notifier)
    fail("--date et --notifier ne vont pas ensemble : on ne notifie pas un historique.");
  return date;
}

/**
 * Écrit une information comme le backoffice (adminService.saveAnnouncement) :
 * `publishedAt` posé à la première publication seulement (ou, avec --date,
 * à la date donnée), `notifiedAt` jamais touché (il appartient à la Cloud
 * Function onAnnouncementWritten).
 */
async function saveAnnouncement(id, fields, existing) {
  const { db, FieldValue, Timestamp } = firebase();
  const date = publicationDate();
  const publishedAt = date ? Timestamp.fromDate(date) : FieldValue.serverTimestamp();
  // L'identifiant d'une nouvelle information est tiré d'avance : les images
  // du sondage se rangent sous lui, et le lien de sa page de vote en dépend.
  const ref = id ? db.collection("announcements").doc(id) : db.collection("announcements").doc();
  const uploaded = fields.poll ? await uploadPollImages(ref.id, fields.poll) : null;
  // Les identifiants des choix, contre lesquels les règles vérifient chaque
  // vote (comme pollToStore dans src/services/announcements.ts).
  const poll = uploaded ? { ...uploaded, optionIds: uploaded.options.map((o) => o.id) } : null;
  const data = {
    ...fields,
    poll,
    link: linkWithPollPage(ref.id, fields.link, poll),
    updatedAt: FieldValue.serverTimestamp(),
    updatedVia: VIA,
    ...(fields.published && (date || !existing?.publishedAt) ? { publishedAt } : {}),
  };
  if (existing) {
    await ref.update(data);
  } else {
    await ref.set({
      ...data,
      publishedAt: fields.published ? publishedAt : null,
      notifiedAt: null,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  // Ce qui est écrit, et non ce qui a été saisi : le lien de la page de vote,
  // les adresses des images envoyées.
  return { id: ref.id, poll: data.poll, link: data.link };
}

const IMAGE_CONTENT_TYPES = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

/** Les images locales des choix (`{ file }`), envoyées dans Storage comme le backoffice. */
async function uploadPollImages(id, poll) {
  const { bucket } = firebase();
  const options = [];
  for (const option of poll.options) {
    if (!option.image || typeof option.image === "string") {
      options.push(option);
      continue;
    }
    const file = option.image.file;
    const ext = file.split(".").pop()?.toLowerCase() ?? "";
    const destination = `announcements/${id}/${option.id}-${Date.now()}.${ext}`;
    const token = randomUUID();
    await bucket.upload(file, {
      destination,
      metadata: {
        contentType: IMAGE_CONTENT_TYPES[ext],
        cacheControl: "public, max-age=31536000, immutable",
        metadata: { firebaseStorageDownloadTokens: token },
      },
    });
    const image = downloadUrl(
      bucket.name,
      destination,
      token,
      process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? null,
    );
    options.push({ ...option, image });
  }
  return { ...poll, options };
}

/** Une image locale de choix : présente, d'un format servi, 5 Mo au plus. */
function checkPollImages(poll) {
  for (const option of poll?.options ?? []) {
    const file = option.image?.file;
    if (!file) continue;
    if (!existsSync(file)) fail(`image introuvable : ${file}`);
    const ext = file.split(".").pop()?.toLowerCase() ?? "";
    if (!IMAGE_CONTENT_TYPES[ext]) {
      fail(
        `format d'image non pris en charge (.${ext}) : ${Object.keys(IMAGE_CONTENT_TYPES).join(", ")}.`,
      );
    }
    if (statSync(file).size > 5 * 1024 * 1024) fail(`image trop lourde (5 Mo au plus) : ${file}`);
  }
}

/** Le sondage en clair, pour le résumé d'un essai. */
function pollNote(poll) {
  if (!poll) return "";
  const choices = poll.options
    .map(
      (o) =>
        `« ${o.label.fr} »${o.image ? (o.image.file ? ` + ${basename(o.image.file)}` : " + image") : ""}`,
    )
    .join(", ");
  return ` Sondage${poll.multiple ? " à choix multiples" : ""}${poll.closed ? " (clos)" : ""} : ${choices}.`;
}

/** « , datée du 2026-07-21 » dans le résumé d'un essai, si --date est passé. */
function dateNote() {
  const date = publicationDate();
  return date ? `, datée du ${date.toISOString().slice(0, 16).replace("T", " ")}` : "";
}

/** Ce que l'écriture déclenchera : la même règle que la Cloud Function. */
function notifyNote(fields, existing) {
  const sends =
    fields.published &&
    fields.notify &&
    !existing?.notifiedAt &&
    !(existing?.published === true && existing?.notify === true);
  return sends
    ? "UNE NOTIFICATION PARTIRA vers tous les appareils abonnés."
    : "Aucune notification ne partira.";
}

async function getAnnouncement(id) {
  const snap = await firebase().db.collection("announcements").doc(id).get();
  if (!snap.exists) fail(`information introuvable : ${id}`);
  return snap.data();
}

function describeAnnouncement(id, a) {
  const state = a.published ? "publiée" : "brouillon";
  const extra = [
    a.kind === "incident" ? (a.resolved ? "résolu" : "EN COURS") : null,
    a.version ? `v${a.version}` : null,
    a.fixedIn ? `corrigé en v${a.fixedIn}` : null,
    a.poll ? `sondage${a.poll.closed ? " clos" : ""}, ${a.poll.options?.length ?? 0} choix` : null,
    a.notifiedAt ? `notifiée ${day(a.notifiedAt)}` : null,
  ]
    .filter(Boolean)
    .join(", ");
  return `${id}  [${a.kind}, ${state}${extra ? `, ${extra}` : ""}]  ${day(a.publishedAt)}  ${a.title?.fr ?? ""}`;
}

const commands = {};

commands["info:liste"] = async () => {
  const snap = await firebase().db.collection("announcements").get();
  const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  docs.sort(
    (a, b) => (b.publishedAt?.toMillis?.() ?? Infinity) - (a.publishedAt?.toMillis?.() ?? Infinity),
  );
  out(docs.length ? docs.map((a) => describeAnnouncement(a.id, a)) : ["Aucune information."], docs);
};

commands["info:voir"] = async ([id]) => {
  if (!id) fail("usage : info:voir <id>");
  const a = await getAnnouncement(id);
  out(
    [
      describeAnnouncement(id, a),
      "",
      a.body?.fr ?? "",
      ...(a.poll
        ? [
            "",
            ...(a.poll.options ?? []).map(
              (o, i) =>
                `Choix ${i + 1} [${o.id}] : ${o.label?.fr ?? ""}${o.image ? " (image)" : ""}`,
            ),
          ]
        : []),
      ...(a.link ? ["", `Lien : ${a.link.url}`] : []),
      ...(a.title?.en ? ["", `EN : ${a.title.en}`] : []),
      ...(a.title?.he ? [`HE : ${a.title.he}`] : []),
    ],
    { id, ...a },
  );
};

commands["info:creer"] = async () => {
  const fields = announcementFields(announcementInput());
  checkPollImages(fields.poll);
  const summary = `Créer l'information « ${fields.title.fr} » (${fields.kind}, ${fields.published ? "publiée" : "brouillon"}${dateNote()}).${pollNote(fields.poll)} ${notifyNote(fields, null)}`;
  let saved = null;
  if (await write(summary, async () => (saved = await saveAnnouncement(null, fields, null)))) {
    out([`Information créée : ${saved.id}`, notifyNote(fields, null)], { ...fields, ...saved });
  }
};

commands["info:modifier"] = async ([id]) => {
  if (!id) fail("usage : info:modifier <id> [options]");
  const existing = await getAnnouncement(id);
  const fields = announcementFields(announcementInput(existing));
  checkPollImages(fields.poll);
  const summary = `Modifier ${id} (« ${fields.title.fr} », ${fields.published ? "publiée" : "brouillon"}).${pollNote(fields.poll)} ${notifyNote(fields, existing)}`;
  let saved = null;
  if (await write(summary, async () => (saved = await saveAnnouncement(id, fields, existing)))) {
    out([`Information modifiée : ${id}`, notifyNote(fields, existing)], { ...fields, ...saved });
  }
};

commands["info:resoudre"] = async ([id]) => {
  if (!id) fail("usage : info:resoudre <id>");
  const existing = await getAnnouncement(id);
  if (existing.kind !== "incident") fail(`${id} n'est pas un incident.`);
  const { db, FieldValue } = firebase();
  if (
    await write(`Marquer l'incident ${id} résolu (« ${existing.title?.fr} »).`, () =>
      db
        .collection("announcements")
        .doc(id)
        .update({ resolved: true, updatedAt: FieldValue.serverTimestamp(), updatedVia: VIA }),
    )
  ) {
    out([`Incident résolu : ${id}`], { id, resolved: true });
  }
};

/** Les réponses à un sondage : un appareil, une voix, son dernier vote. */
commands["info:resultats"] = async ([id]) => {
  if (!id) fail("usage : info:resultats <id>");
  const a = await getAnnouncement(id);
  if (!a.poll?.options?.length) fail(`${id} n'a pas de sondage.`);
  const votes = firebase().db.collection("announcements").doc(id).collection("votes");
  const total = (await votes.count().get()).data().count;
  const rows = await Promise.all(
    a.poll.options.map(async (option) => ({
      id: option.id,
      label: option.label?.fr ?? "",
      count: (await votes.where("choices", "array-contains", option.id).count().get()).data().count,
    })),
  );

  const percent = (n) => (total ? Math.round((n / total) * 100) : 0);
  out(
    [
      `« ${a.title?.fr ?? ""} » : ${total} réponse${total > 1 ? "s" : ""}${a.poll.closed ? " (sondage clos)" : ""}`,
      ...rows.map(
        (r) =>
          `  ${String(r.count).padStart(5)}  ${String(percent(r.count)).padStart(3)} %  ${r.label}`,
      ),
    ],
    { id, total, closed: a.poll.closed === true, options: rows },
  );
};

commands["info:supprimer"] = async ([id]) => {
  if (!id) fail("usage : info:supprimer <id>");
  const existing = await getAnnouncement(id);
  if (
    await write(
      `Supprimer définitivement ${id} (« ${existing.title?.fr} »)${existing.poll ? ", et les images de son sondage" : ""}.`,
      async () => {
        // Les images des choix, servies publiquement, ne survivent pas à
        // l'information (comme adminService.deleteAnnouncement). D'abord
        // elles : si leur suppression échoue, l'information est encore là et
        // la commande se relance.
        await firebase().bucket.deleteFiles({ prefix: `announcements/${id}/` });
        await firebase().db.collection("announcements").doc(id).delete();
      },
    )
  ) {
    out([`Information supprimée : ${id}`], { id, deleted: true });
  }
};

/**
 * Un GET HTTP par curl, qui suit le relais réseau de la machine
 * (HTTPS_PROXY) : le `fetch` de Node l'ignore, et dans une session cloud de
 * Claude il sort alors en direct, depuis une adresse partagée dont le quota
 * GitHub anonyme est épuisé (403). `fetch` seulement si curl manque.
 * Rend { status, text }, status 0 si rien n'a répondu.
 */
async function httpGet(url, headers) {
  const args = ["-s", "-L", "-w", "\n%{http_code}"];
  for (const [name, value] of Object.entries(headers)) args.push("-H", `${name}: ${value}`);
  try {
    const raw = execFileSync("curl", [...args, url], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 10 * 1024 * 1024,
    });
    const cut = raw.lastIndexOf("\n");
    return { status: Number(raw.slice(cut + 1)) || 0, text: raw.slice(0, cut) };
  } catch (error) {
    if (error?.code !== "ENOENT") return { status: 0, text: "" };
  }
  const response = await fetch(url, { headers }).catch(() => null);
  return response
    ? { status: response.status, text: await response.text() }
    : { status: 0, text: "" };
}

/**
 * Le texte de la release GitHub d'une version : par `gh` s'il est là (CI,
 * poste), sinon par l'API REST de GitHub, que le dépôt public ouvre sans
 * jeton (une session cloud de Claude n'a pas `gh`). GH_TOKEN est passé s'il
 * existe, pour la limite de requêtes.
 */
async function releaseBody(version) {
  const path = `repos/${REPO}/releases/tags/v${version}`;
  try {
    return execFileSync("gh", ["api", path, "--jq", '.body // ""'], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch (error) {
    if (error?.code !== "ENOENT") fail(`release GitHub v${version} introuvable (gh api).`);
  }
  const url = `https://api.github.com/${path}`;
  const accept = { Accept: "application/vnd.github+json" };
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  let response = await httpGet(
    url,
    token ? { ...accept, Authorization: `Bearer ${token}` } : accept,
  );
  // Un jeton refusé : en session cloud, GH_TOKEN vaut « proxy-injected », une
  // valeur que seul le relais GitHub de la session remplace. Le dépôt étant
  // public, on relit sans jeton.
  if (token && (response.status === 401 || response.status === 403)) {
    response = await httpGet(url, accept);
  }
  if (response.status === 0) fail("api.github.com injoignable.");
  if (response.status === 404) fail(`release GitHub v${version} introuvable.`);
  if (response.status !== 200) {
    const reason = /rate limit/i.test(response.text) ? " (quota de requêtes GitHub épuisé)" : "";
    fail(`api.github.com a répondu ${response.status}${reason}.`);
  }
  return JSON.parse(response.text).body ?? "";
}

/**
 * La note de version d'un tag en information « Mise à jour ». Idempotent :
 * l'information s'appelle `release-vX.Y.Z`, une release modifiée la met à
 * jour (texte, traductions) sans toucher à sa date ni à sa publication.
 */
commands["info:depuis-release"] = async () => {
  const version = versionOf(opts.tag ?? opts.version);
  if (!version) fail("--tag vX.Y.Z (ou --version X.Y.Z avec --fichier) requis.");
  let body = "";
  if (opts.fichier) {
    body = readFileSync(opts.fichier, "utf8");
  } else {
    body = await releaseBody(version);
  }
  const input = releaseAnnouncement(version, body);
  if (!input) {
    out([`La release v${version} n'a pas de texte français : pas d'information.`], {
      skipped: true,
      version,
    });
    return;
  }
  const id = releaseAnnouncementId(version);
  const snap = await firebase().db.collection("announcements").doc(id).get();
  const existing = snap.exists ? snap.data() : null;
  const fields = announcementFields({
    ...input,
    linkLabel: { fr: "" },
    published: existing ? existing.published === true : opts.brouillon !== true,
    notify: opts.notifier === true || existing?.notify === true,
  });
  const verb = existing ? "Mettre à jour" : "Créer";
  const summary = `${verb} l'information ${id} (« ${fields.title.fr} », ${fields.published ? "publiée" : "brouillon"}${dateNote()}, langues : ${Object.keys(fields.body).join(", ")}). ${notifyNote(fields, existing)}`;
  if (await write(summary, () => saveAnnouncement(id, fields, existing))) {
    out([`${existing ? "Mise à jour" : "Créée"} : ${id}`, notifyNote(fields, existing)], {
      id,
      ...fields,
    });
  }
};

// ---- Chiourim ------------------------------------------------------------------

let storeCache = null;
function lessons() {
  const { db, bucket, FieldValue } = firebase();
  storeCache ??= lessonStore({ db, bucket, serverTimestamp: () => FieldValue.serverTimestamp() });
  return storeCache;
}

/** A lesson, draft or published, with its views (see allChiourim). */
async function getChiour(slug) {
  const [lesson, views] = await Promise.all([
    lessons().find(slug),
    firebase().db.collection("chiourViews").doc(slug).get(),
  ]);
  if (!lesson) fail(`chiour introuvable : ${slug}`);
  return { ...lesson.data, views: (lesson.data.views ?? 0) + (views.data()?.views ?? 0) };
}

/**
 * Every lesson, drafts included. The views are counted apart from the lessons;
 * those the released apps add on the lesson itself are added up.
 */
async function allChiourim() {
  const { db } = firebase();
  const [open, drafts, views] = await Promise.all([
    db.collection(PUBLISHED).get(),
    db.collection(DRAFTS).get(),
    db.collection("chiourViews").get(),
  ]);
  const counted = new Map(views.docs.map((d) => [d.id, d.data().views ?? 0]));
  return [...open.docs, ...drafts.docs].map((d) => {
    const c = d.data();
    return { ...c, views: (c.views ?? 0) + (counted.get(d.id) ?? 0) };
  });
}

async function getAuteur(auteurId) {
  const snap = await firebase().db.collection("auteurs").doc(auteurId).get();
  if (!snap.exists) fail(`auteur introuvable : ${auteurId} (voir auteur:liste)`);
  return { id: snap.id, ...snap.data() };
}

async function checkSerie(serieId, auteurId) {
  const snap = await firebase().db.collection("series").doc(serieId).get();
  if (!snap.exists) fail(`série introuvable : ${serieId} (voir auteur:voir ${auteurId})`);
  if (snap.data().auteurId !== auteurId) fail(`la série ${serieId} n'est pas de ${auteurId}.`);
}

/** Le catalogue de la bibliothèque (les livres auxquels rattacher un chiour). */
let catalogCache = null;
function catalog() {
  catalogCache ??= JSON.parse(
    readFileSync(new URL("../src/datas/textStudies.json", import.meta.url), "utf8"),
  ).textStudies;
  return catalogCache;
}

/** « Livre : 404 שער הבטחון (Chaar Habita'hon), chapitre 4 », ou rien. */
function describeTexte(c) {
  if (typeof c.texteId !== "number") return "Livre : -";
  const entry = catalog().find((e) => Number(e.id) === c.texteId);
  const name = entry ? entry.name : "inconnu du catalogue";
  const chapitre = typeof c.texteChapitre === "number" ? `, chapitre ${c.texteChapitre}` : "";
  return `Livre : ${c.texteId} ${name}${chapitre}`;
}

function describeChiour(c) {
  const minutes = c.duration ? `${Math.round(c.duration / 60)} min` : "?";
  return `${c.slug}  [${c.published ? "publié" : "brouillon"}]  ${c.auteur ?? "sans auteur"}  ${minutes}  ${c.views ?? 0} vues  ${c.name}`;
}

commands["chiour:liste"] = async () => {
  let list = await allChiourim();
  const filters = {
    brouillons: (c) => !c.published,
    publies: (c) => c.published,
    "sans-auteur": (c) => !c.auteurId,
    "sans-serie": (c) => !c.serieId,
    "sans-livre": (c) => typeof c.texteId !== "number",
  };
  if (opts.filtre) {
    if (!filters[opts.filtre]) fail(`--filtre : ${Object.keys(filters).join(", ")}`);
    list = list.filter(filters[opts.filtre]);
  }
  if (opts.auteur) list = list.filter((c) => c.auteurId === opts.auteur);
  if (opts.recherche) {
    const term = opts.recherche.toLowerCase();
    list = list.filter((c) => `${c.name} ${c.auteur ?? ""}`.toLowerCase().includes(term));
  }
  list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  out(list.length ? list.map(describeChiour) : ["Aucun chiour."], list);
};

commands["chiour:voir"] = async ([slug]) => {
  if (!slug) fail("usage : chiour:voir <slug>");
  const c = await getChiour(slug);
  out(
    [
      describeChiour(c),
      `Série : ${c.serieId ?? "-"}${c.episode ? ` (épisode ${c.episode})` : ""}`,
      describeTexte(c),
      `Catégories : ${(c.categories ?? []).join(", ") || "-"}`,
      `Audio : ${c.mediaUrl ?? "-"}`,
      "",
      c.description ?? "",
    ],
    c,
  );
};

const MOVE_ERRORS = {
  "audio-missing": "pas de fichier audio, non publié",
  "audio-left": "dépublié, mais son audio est encore public : relancer la même commande",
  "already-exists": "ce slug est déjà pris de l'autre côté",
  busy: "en cours de modification, relancer dans deux minutes",
};

/**
 * The document changes collection, and its audio folder: a draft is private.
 * One lesson that cannot move does not hold back the others; both lists are
 * given back, and the command ends in error.
 */
async function movePublished(slugs, published) {
  const moved = [];
  const failed = [];
  for (const slug of slugs) {
    try {
      if (published) await lessons().publish(slug, { updatedVia: VIA });
      else await lessons().unpublish(slug, { updatedVia: VIA });
      moved.push(slug);
    } catch (error) {
      failed.push({ slug, reason: MOVE_ERRORS[error.code] ?? String(error.message ?? error) });
    }
  }
  if (failed.length) process.exitCode = 1;
  return { moved, failed };
}

/** What moved, then what did not and why. */
function moveReport(label, { moved, failed }) {
  return [
    ...(moved.length ? [`${label} : ${moved.join(", ")}`] : []),
    ...failed.map((f) => `ÉCHEC ${f.slug} : ${f.reason}`),
  ];
}

async function setPublished(slugs, published) {
  if (slugs.length === 0) fail(`usage : chiour:${published ? "publier" : "depublier"} <slug>…`);
  const docs = await Promise.all(slugs.map(getChiour));
  const names = docs.map((c) => `« ${c.name} »`).join(", ");
  let result;
  if (
    await write(
      `${published ? "Publier" : "Dépublier"} ${slugs.length} chiour(im) : ${names}.`,
      async () => {
        result = await movePublished(slugs, published);
      },
    )
  ) {
    out(moveReport(published ? "Publié(s)" : "Dépublié(s)", result), {
      slugs: result.moved,
      failed: result.failed,
      published,
    });
  }
}

commands["chiour:publier"] = (slugs) => setPublished(slugs, true);
commands["chiour:depublier"] = (slugs) => setPublished(slugs, false);

commands["chiour:modifier"] = async ([slug]) => {
  if (!slug) fail("usage : chiour:modifier <slug> [options]");
  const c = await getChiour(slug);
  const fields = {};
  if (opts.titre !== undefined) fields.name = opts.titre.trim();
  if (opts.description !== undefined) fields.description = opts.description.trim();
  if (opts.categories !== undefined) fields.categories = parseList(opts.categories);
  if (opts.niveau !== undefined) fields.niveau = opts.niveau.trim() || null;
  if (opts.episode !== undefined) fields.episode = episodeOf(opts.episode);
  const auteurId = opts.auteur ?? c.auteurId ?? null;
  if (opts.auteur) {
    const auteur = await getAuteur(opts.auteur);
    fields.auteurId = auteur.id;
    fields.auteur = auteur.name;
  }
  if (opts["sans-serie"]) {
    fields.serieId = null;
    fields.episode = null;
  } else if (opts.serie) {
    await checkSerie(opts.serie, auteurId);
    fields.serieId = opts.serie;
  }
  Object.assign(fields, texteFields({ livre: opts.livre, chapitre: opts.chapitre }, catalog(), c));
  const published = opts.publier ? true : opts.depublier ? false : undefined;
  if (fields.name === "") fail("le titre ne peut pas être vide.");
  if (Object.keys(fields).length === 0 && published === undefined)
    fail("rien à modifier (voir `aide`).");
  const { FieldValue } = firebase();
  const changes = { ...fields, ...(published === undefined ? {} : { published }) };
  let failed = [];
  if (
    await write(`Modifier ${slug} : ${JSON.stringify(changes)}.`, async () => {
      const lesson = await lessons().find(slug);
      await lesson.ref.update({
        ...fields,
        updatedAt: FieldValue.serverTimestamp(),
        updatedVia: VIA,
      });
      // Last: it goes online with its corrections, not before them.
      if (published !== undefined) failed = (await movePublished([slug], published)).failed;
    })
  ) {
    out([`Chiour modifié : ${slug}`, ...moveReport("", { moved: [], failed })], {
      slug,
      ...changes,
      failed,
    });
  }
};

/** La durée d'un fichier audio en secondes, par ffprobe s'il est installé. */
function probeDuration(path) {
  try {
    const raw = execFileSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
      { encoding: "utf8" },
    );
    const seconds = Number.parseFloat(raw.trim());
    return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : null;
  } catch {
    return null;
  }
}

/**
 * Adds a lesson with its audio, as an author's studio does
 * (functions/src/studio.ts, studioSubmitChiour): the draft first, which
 * reserves the slug, then its audio next to it, and online with --publier.
 */
commands["chiour:ajouter"] = async ([file]) => {
  if (!file || !existsSync(file))
    fail("usage : chiour:ajouter <fichier audio> --titre … --auteur <id>");
  const ext = audioExtension(file);
  const name = opts.titre?.trim();
  if (!name) fail("--titre requis.");
  if (!opts.auteur) fail("--auteur <id> requis (voir auteur:liste).");
  const auteur = await getAuteur(opts.auteur);
  if (opts.serie) await checkSerie(opts.serie, auteur.id);
  const texte = texteFields({ livre: opts.livre, chapitre: opts.chapitre }, catalog());
  const base = slugify(name);
  if (!base) fail("titre invalide.");
  const { bucket, FieldValue } = firebase();
  const taken = await lessons().find(base);
  let slug = base;
  const duration = opts.duree ? Math.round(Number(opts.duree)) : probeDuration(file);
  const fileSize = statSync(file).size;
  const published = opts.publier === true;
  let failed = [];
  const summary = `Ajouter le chiour ${base}${taken ? " (titre déjà pris : numéroté à la suite)" : ""} (« ${name} », ${auteur.name}, ${duration ? `${Math.round(duration / 60)} min` : "durée inconnue"}, ${(fileSize / 1048576).toFixed(1)} Mo, ${published ? "publié" : "brouillon"}) : envoi de ${basename(file)}.`;
  const done = await write(summary, async () => {
    const fields = {
      name,
      description: opts.description?.trim() ?? "",
      auteur: auteur.name,
      auteurId: auteur.id,
      categories: parseList(opts.categories),
      niveau: opts.niveau?.trim() || null,
      serieId: opts.serie ?? null,
      episode: episodeOf(opts.episode),
      texteId: texte.texteId ?? null,
      texteChapitre: texte.texteChapitre ?? null,
      duration,
      updatedVia: VIA,
    };
    slug = await lessons().reserve(base, () => fields);
    try {
      const audioPath = `${DRAFTS}/${slug}/audio.${ext}`;
      await bucket.upload(file, {
        destination: audioPath,
        metadata: { contentType: AUDIO_CONTENT_TYPES[ext] },
      });
      const lesson = await lessons().find(slug);
      await lesson.ref.update({
        ...(await lessons().audioFields(audioPath)),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } catch (error) {
      // Nothing half done stays under this title.
      await lessons().discard(slug);
      throw error;
    }
    if (published) failed = (await movePublished([slug], true)).failed;
  });
  if (done) {
    out(
      [
        `Chiour ajouté${failed.length ? " en brouillon" : ""} : ${slug}`,
        ...moveReport("", { moved: [], failed }),
        `Fiche : https://petite-jerusalem.fr/admin/chiourim/${slug}`,
      ],
      { slug, published: published && !failed.length },
    );
  }
};

/**
 * One-time: takes the drafts made before the private collection existed out of
 * the public one, audio included. They keep their slug, and nobody who knew
 * their address can open them any more.
 */
commands["chiour:ranger-brouillons"] = async () => {
  const { db } = firebase();
  const old = await db.collection(PUBLISHED).where("published", "==", false).get();
  if (old.empty) {
    out(["Aucun brouillon dans la collection publique."], { moved: [] });
    return;
  }
  const names = old.docs.map((d) => `« ${d.data().name} » (${d.id})`).join(", ");
  let result;
  const done = await write(
    `Déplacer ${old.size} brouillon(s) et leur audio hors de la collection publique : ${names}.`,
    async () => {
      result = await movePublished(
        old.docs.map((d) => d.id),
        false,
      );
    },
  );
  if (done) out(moveReport("Déplacé(s)", result), result);
};

// ---- Livres de la bibliothèque ----------------------------------------------------

commands["livre:liste"] = async () => {
  const found = searchCatalog(catalog(), opts.recherche ?? "");
  const lines = found.map(
    (e) =>
      `${e.id}  ${e.type}  ${e.name}  (${e.livre}${e.totalSections > 1 ? `, ${e.totalSections} sections` : ""})`,
  );
  out(lines.length ? lines : ["Aucun livre."], found);
};

// ---- Auteurs et séries ---------------------------------------------------------

commands["auteur:liste"] = async () => {
  const { db } = firebase();
  const [auteurs, tokens, chiourim] = await Promise.all([
    db.collection("auteurs").get(),
    db.collection("studioTokens").where("active", "==", true).get(),
    allChiourim(),
  ]);
  const linked = authorsLinked(tokens);
  const rows = auteurs.docs
    .map((d) => {
      const own = chiourim.filter((c) => c.auteurId === d.id);
      return {
        id: d.id,
        name: d.data().name,
        published: own.filter((c) => c.published).length,
        drafts: own.filter((c) => !c.published).length,
        studioLink: linked.has(d.id),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
  out(
    rows.length
      ? rows.map(
          (a) =>
            `${a.id}  ${a.name}  ${a.published} publié(s), ${a.drafts} brouillon(s)  ${a.studioLink ? "lien studio actif" : "SANS lien studio"}`,
        )
      : ["Aucun auteur."],
    rows,
  );
};

commands["auteur:voir"] = async ([auteurId]) => {
  if (!auteurId) fail("usage : auteur:voir <id>");
  const auteur = await getAuteur(auteurId);
  const series = await firebase().db.collection("series").where("auteurId", "==", auteurId).get();
  out(
    [
      `${auteur.id}  ${auteur.name}`,
      "Séries :",
      ...(series.empty ? ["  (aucune)"] : series.docs.map((d) => `  ${d.id}  ${d.data().name}`)),
    ],
    { ...auteur, series: series.docs.map((d) => ({ id: d.id, ...d.data() })) },
  );
};

/** The authors whose link still opens the studio. */
function authorsLinked(tokens) {
  return new Set(
    tokens.docs
      .map((d) => d.data())
      .filter((link) => isWorkingLink(link))
      .map((link) => link.auteurId),
  );
}

/** A new studio link: 32 random bytes, the document IS the secret. */
async function createStudioToken(auteurId, auteurName) {
  const { db, FieldValue, Timestamp } = firebase();
  const token = randomBytes(32).toString("hex");
  await db
    .collection("studioTokens")
    .doc(token)
    .set({
      auteurId,
      auteurName,
      active: true,
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromDate(studioLinkExpiry()),
    });
  return token;
}

commands["auteur:creer"] = async (words) => {
  const name = words.join(" ").trim();
  if (!name) fail('usage : auteur:creer "Nom de l\'auteur"');
  const slug = slugify(name);
  const { db, FieldValue } = firebase();
  if ((await db.collection("auteurs").doc(slug).get()).exists)
    fail(`l'auteur ${slug} existe déjà.`);
  let token = null;
  const done = await write(`Créer l'auteur ${slug} (« ${name} ») et son lien studio.`, async () => {
    await db.collection("auteurs").doc(slug).set({
      name,
      slug,
      bio: "",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    token = await createStudioToken(slug, name);
  });
  if (done) {
    const bot = await telegramBot();
    out(
      [
        `Auteur créé : ${slug}`,
        `Lien studio (à transmettre à l'auteur, il ne se remontre pas) : ${studioLink(token)}`,
        ...(bot ? [`Lien Telegram (même secret) : ${telegramLink(bot, token)}`] : []),
      ],
      {
        id: slug,
        name,
        studioLink: studioLink(token),
        telegramLink: bot ? telegramLink(bot, token) : null,
      },
    );
  }
};

/**
 * Replaces an author's studio link: the old one stops working. With
 * --prolonger, the same link gets another year instead.
 */
commands["auteur:lien"] = async ([auteurId]) => {
  if (!auteurId) fail("usage : auteur:lien <id> [--prolonger]");
  const auteur = await getAuteur(auteurId);
  const { db, Timestamp } = firebase();
  const existing = await db.collection("studioTokens").where("auteurId", "==", auteurId).get();
  if (opts.prolonger) {
    const active = existing.docs.filter((d) => d.data().active === true);
    if (active.length === 0) fail(`${auteur.name} n'a pas de lien studio actif à prolonger.`);
    const expiresAt = studioLinkExpiry();
    const until = expiresAt.toLocaleDateString("fr-FR");
    const extended = await write(
      `Prolonger ${active.length} lien(s) studio de ${auteur.name} jusqu'au ${until}, sans le(s) changer.`,
      async () => {
        const batch = db.batch();
        active.forEach((d) => batch.update(d.ref, { expiresAt: Timestamp.fromDate(expiresAt) }));
        await batch.commit();
      },
    );
    if (extended) out([`Prolongé jusqu'au ${until}.`], { expiresAt: expiresAt.toISOString() });
    return;
  }
  let token = null;
  const done = await write(
    `Nouveau lien studio pour ${auteur.name} (${existing.size} ancien(s) lien(s) supprimé(s)).`,
    async () => {
      const batch = db.batch();
      existing.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      token = await createStudioToken(auteur.id, auteur.name);
    },
  );
  if (done) {
    const bot = await telegramBot();
    out(
      [
        `Nouveau lien studio : ${studioLink(token)}`,
        ...(bot ? [`Lien Telegram (même secret) : ${telegramLink(bot, token)}`] : []),
      ],
      { studioLink: studioLink(token), telegramLink: bot ? telegramLink(bot, token) : null },
    );
  }
};

/**
 * An author's Telegram link, taken from their active studio link (the same
 * secret: revoking one cuts the other). Nothing is written.
 */
commands["auteur:telegram"] = async ([auteurId]) => {
  if (!auteurId) fail("usage : auteur:telegram <id>");
  const auteur = await getAuteur(auteurId);
  const bot = await telegramBot();
  if (!bot)
    fail("le bot Telegram n'est pas installé : voir telegram:installer (docs/telegram.md).");
  const { db } = firebase();
  const [tokens, linkedChats] = await Promise.all([
    db
      .collection("studioTokens")
      .where("auteurId", "==", auteurId)
      .where("active", "==", true)
      .get(),
    db.collection("telegramChats").where("auteurId", "==", auteurId).get(),
  ]);
  const working = tokens.docs.filter((d) => isWorkingLink(d.data()));
  if (working.length === 0) {
    fail(`${auteur.name} n'a pas de lien studio actif : en créer un avec auteur:lien ${auteurId}.`);
  }
  const links = working.map((d) => telegramLink(bot, d.id));
  const people = linkedChats.docs.map((d) => {
    const user = d.data().telegramUser ?? {};
    return user.username ? `@${user.username}` : (user.firstName ?? d.id);
  });
  out(
    [
      `Lien Telegram de ${auteur.name} (à lui transmettre ; il ouvre la conversation avec le bot) :`,
      ...links.map((l) => `  ${l}`),
      people.length
        ? `Déjà relié depuis Telegram : ${people.join(", ")}`
        : "Pas encore relié depuis Telegram.",
    ],
    { telegramLinks: links, linkedChats: linkedChats.docs.map((d) => d.id) },
  );
};

commands["serie:creer"] = async ([auteurId, ...words]) => {
  const name = words.join(" ").trim();
  if (!auteurId || !name) fail('usage : serie:creer <auteurId> "Nom de la série"');
  await getAuteur(auteurId);
  const serieId = `${auteurId}--${slugify(name)}`;
  const { db, FieldValue } = firebase();
  if ((await db.collection("series").doc(serieId).get()).exists)
    fail(`la série ${serieId} existe déjà.`);
  if (
    await write(`Créer la série ${serieId} (« ${name} »).`, () =>
      db.collection("series").doc(serieId).set({
        name,
        slug: serieId,
        auteurId,
        description: "",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }),
    )
  ) {
    out([`Série créée : ${serieId}`], { id: serieId, name });
  }
};

// ---- Telegram bot (docs/telegram.md) -------------------------------------------

/** Telegram's hosted Bot API, until the bot moves to our own server (`--serveur`). */
const TELEGRAM_HOSTED_API = "https://api.telegram.org";

/** What telegram:installer saved in `config/telegram`; {} until it is installed. */
async function telegramConfig() {
  const snap = await firebase().db.collection("config").doc("telegram").get();
  return snap.exists ? snap.data() : {};
}

/** The bot's username, saved by telegram:installer; null until it is installed. */
async function telegramBot() {
  return (await telegramConfig()).botUsername ?? null;
}

/** The Bot API the bot answers through: ours if `config/telegram` names it, else Telegram's. */
function telegramApiBase(config) {
  return config.apiBase || TELEGRAM_HOSTED_API;
}

/**
 * `--serveur`: "cloud" for Telegram's servers, else the https address of
 * ours, possibly under a path when it shares a domain with other services
 * (https://cloudixel.phenixel.fr/telegram-bot-api). No trailing slash: the
 * functions append `/bot<token>/...`.
 */
function parseApiServer(value) {
  if (value === "cloud") return TELEGRAM_HOSTED_API;
  let url;
  try {
    url = new URL(value);
  } catch {
    url = null;
  }
  if (url?.protocol !== "https:" || url.search || url.hash) {
    fail(
      `--serveur attend « cloud » ou l'adresse https du serveur Bot API (https://cloudixel.phenixel.fr/telegram-bot-api), pas « ${value} ».`,
    );
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/** The bot token BotFather gives: from the environment, never as an argument. */
function botToken() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    fail(
      "TELEGRAM_BOT_TOKEN requis dans l'environnement : le jeton que BotFather a donné (voir docs/telegram.md).",
    );
  }
  return token;
}

/** A Bot API call; with `optional`, a refusal returns null instead of stopping. */
async function telegramApi(
  token,
  method,
  params = {},
  base = TELEGRAM_HOSTED_API,
  optional = false,
) {
  const response = await fetch(`${base}/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const body = response ? await response.json().catch(() => null) : null;
  if (body?.ok) return body.result;
  if (optional) return null;
  if (!response)
    fail(`${base} injoignable (réseau filtré ? serveur arrêté ?) : lancer depuis le poste.`);
  fail(`Telegram refuse ${method} (${base}) : ${body?.description ?? response.status}.`);
}

// What Telegram shows of the bot, in French (non-breaking spaces included).
const BOT_COMMANDS = [
  { command: "aide", description: "Comment déposer un cours" },
  { command: "passer", description: "Sauter une question facultative" },
  { command: "annuler", description: "Abandonner le cours en cours" },
];
const BOT_DESCRIPTION =
  "Déposez vos cours pour Petite Jérusalem\u00a0: envoyez l'audio, répondez à quelques questions (titre, description, série), et l'équipe le relit avant de le publier.\n\nPour commencer, ouvrez le lien Telegram que l'équipe vous a transmis.";
const BOT_SHORT_DESCRIPTION = "Le dépôt des cours des auteurs de Petite Jérusalem.";

/**
 * Ties the bot to its Cloud Function: webhook (with its secret), commands,
 * description, and its username in `config/telegram` for the authors' links.
 * `--serveur` moves the bot to our own Bot API server (or back with
 * « cloud »): logged out of the old one, then set up on the new one, whose
 * address the functions read in `config/telegram`.
 */
commands["telegram:installer"] = async () => {
  const token = botToken();
  const url = opts.url ?? TELEGRAM_WEBHOOK_URL;
  const from = telegramApiBase(await telegramConfig());
  const to = opts.serveur ? parseApiServer(opts.serveur) : from;
  const moving = from !== to;
  // Already logged out of the old server (a move that stopped halfway): ask the new one.
  const me =
    (moving && (await telegramApi(token, "getMe", {}, from, true))) ||
    (await telegramApi(token, "getMe", {}, to));
  const { db, FieldValue } = firebase();
  const done = await write(
    [
      ...(moving ? [`Déconnecter le bot de ${from} (logOut) pour le passer sur ${to}.`] : []),
      `Relier le bot @${me.username} au webhook ${url} par ${to}, poser ses commandes et sa description, et l'enregistrer dans config/telegram.`,
    ].join(" "),
    async () => {
      if (moving) await telegramApi(token, "logOut", {}, from, true);
      await telegramApi(
        token,
        "setWebhook",
        {
          url,
          secret_token: telegramWebhookSecret(token),
          allowed_updates: ["message", "callback_query"],
          max_connections: 10,
        },
        to,
      );
      await telegramApi(token, "setMyCommands", { commands: BOT_COMMANDS }, to);
      await telegramApi(token, "setMyDescription", { description: BOT_DESCRIPTION }, to);
      await telegramApi(
        token,
        "setMyShortDescription",
        {
          short_description: BOT_SHORT_DESCRIPTION,
        },
        to,
      );
      await db
        .collection("config")
        .doc("telegram")
        .set({
          botUsername: me.username,
          webhookUrl: url,
          apiBase: to === TELEGRAM_HOSTED_API ? null : to,
          updatedAt: FieldValue.serverTimestamp(),
          updatedVia: VIA,
        });
    },
  );
  if (done) {
    out(
      [
        `Bot @${me.username} installé, webhook ${url}, serveur Bot API ${to}.`,
        "Lien d'un auteur : node scripts/admin.mjs auteur:telegram <auteurId>",
      ],
      { botUsername: me.username, webhookUrl: url, apiBase: to },
    );
  }
};

/** The bot seen from here: linked chats, latest submissions, and the webhook when the token is given. */
commands["telegram:etat"] = async () => {
  const { db } = firebase();
  const [config, linkedChats, recent] = await Promise.all([
    telegramConfig(),
    db.collection("telegramChats").get(),
    db.collection("telegramSubmissions").orderBy("createdAt", "desc").limit(15).get(),
  ]);
  const bot = config.botUsername ?? null;
  const apiBase = telegramApiBase(config);
  const webhook = process.env.TELEGRAM_BOT_TOKEN?.trim()
    ? await telegramApi(botToken(), "getWebhookInfo", {}, apiBase)
    : null;
  const chatsRows = linkedChats.docs.map((d) => {
    const c = d.data();
    const user = c.telegramUser ?? {};
    return {
      chatId: d.id,
      auteurId: c.auteurId,
      who: user.username ? `@${user.username}` : (user.firstName ?? "?"),
      draft: c.state?.draft?.name ?? (c.state?.draft ? "(titre à venir)" : null),
      queued: c.state?.queue?.length ?? 0,
    };
  });
  const subs = recent.docs.map((d) => {
    const s = d.data();
    return {
      id: d.id,
      createdAt: day(s.createdAt),
      auteurId: s.auteurId,
      name: s.draft?.name ?? "",
      status: s.status,
      slug: s.slug ?? null,
      error: s.error ?? null,
    };
  });
  out(
    [
      `Bot : ${bot ? `@${bot}` : "pas installé (telegram:installer)"}`,
      `Serveur Bot API : ${apiBase}${apiBase === TELEGRAM_HOSTED_API ? " (celui de Telegram, 20 Mo par fichier)" : " (le nôtre, 200 Mo par fichier)"}`,
      ...(webhook
        ? [
            `Webhook : ${webhook.url || "(aucun)"}, ${webhook.pending_update_count} message(s) en attente` +
              (webhook.last_error_message
                ? `, dernière erreur ${new Date(webhook.last_error_date * 1000).toISOString().slice(0, 16)} : ${webhook.last_error_message}`
                : ", pas d'erreur"),
          ]
        : ["Webhook : passer TELEGRAM_BOT_TOKEN pour le voir."]),
      `Conversations reliées : ${chatsRows.length}`,
      ...chatsRows.map(
        (c) =>
          `  ${c.who} (${c.auteurId})${c.draft ? `, cours en cours « ${c.draft} »` : ""}${c.queued ? `, ${c.queued} audio(s) en attente` : ""}`,
      ),
      "Derniers dépôts :",
      ...(subs.length
        ? subs.map(
            (s) =>
              `  ${s.createdAt}  ${s.status}  ${s.auteurId}  « ${s.name} »${s.slug ? `  → ${s.slug}` : ""}${s.error ? `  (${s.error})` : ""}`,
          )
        : ["  (aucun)"]),
    ],
    { bot, apiBase, webhook, chats: chatsRows, submissions: subs },
  );
};

// ---- Sessions (modération) -----------------------------------------------------

async function openReports(sessionId = null) {
  let query = firebase().db.collection("reports").where("status", "==", "open");
  if (sessionId) query = query.where("sessionId", "==", sessionId);
  return (await query.get()).docs;
}

/**
 * What the admin has to look at: the sessions with open reports, and those
 * hidden on their own, first, whose reports may have been resolved since.
 * `session:masquer` confirms a hiding, `session:demasquer` lifts it.
 */
commands["session:signalements"] = async () => {
  const { db } = firebase();
  const [reports, autoHidden] = await Promise.all([
    openReports(),
    db
      .collection("sessions")
      .where("hiddenReason", "==", "reports")
      .where("hidden", "==", true)
      .select("name", "hidden", "hiddenReason", "hiddenAt")
      .get(),
  ]);
  const sessions = new Map(autoHidden.docs.map((d) => [d.id, d.data()]));
  const bySession = new Map(autoHidden.docs.map((d) => [d.id, []]));
  for (const r of reports) {
    const data = r.data();
    const list = bySession.get(data.sessionId) ?? [];
    list.push({ id: r.id, ...data });
    bySession.set(data.sessionId, list);
  }
  const lines = [];
  const missing = [...bySession.keys()].filter((id) => !sessions.has(id));
  if (missing.length) {
    const snaps = await db.getAll(...missing.map((id) => db.collection("sessions").doc(id)), {
      fieldMask: ["name", "hidden", "hiddenReason"],
    });
    for (const snap of snaps) if (snap.exists) sessions.set(snap.id, snap.data());
  }
  for (const [sessionId, list] of bySession) {
    const session = sessions.get(sessionId);
    const accounts = new Set(list.map((r) => r.reporterId).filter(Boolean)).size;
    lines.push(
      `${sessionId}  « ${session?.name ?? list[0]?.sessionName ?? ""} »  ${list.length} signalement(s), ${accounts} compte(s)`,
    );
    if (!session) lines.push("    session supprimée");
    else if (session.hidden === true && session.hiddenReason === "reports") {
      lines.push(
        "    MASQUÉE AUTOMATIQUEMENT : session:masquer pour confirmer, session:demasquer pour la rendre",
      );
    } else if (session.hidden === true) lines.push("    masquée par l'admin");
    else if (accounts >= 3) {
      lines.push("    visible : comptes trop récents ou non vérifiés, à regarder");
    }
    for (const r of list) lines.push(`    ${r.reason}${r.details ? ` : ${r.details}` : ""}`);
  }
  out(lines.length ? lines : ["Aucun signalement ouvert."], Object.fromEntries(bySession));
};

commands["session:masquer"] = async ([sessionId]) => {
  if (!sessionId) fail("usage : session:masquer <id>");
  const { db, FieldValue } = firebase();
  const snap = await db.collection("sessions").doc(sessionId).get();
  if (!snap.exists) fail(`session introuvable : ${sessionId}`);
  if (
    await write(`Masquer la session ${sessionId} (« ${snap.data().name} »).`, () =>
      snap.ref.update({
        hidden: true,
        hiddenAt: FieldValue.serverTimestamp(),
        hiddenReason: "admin",
      }),
    )
  ) {
    out([`Session masquée : ${sessionId}`], { sessionId, hidden: true });
  }
};

/** Démasque et résout ses signalements ouverts, comme adminService.unhideSession. */
commands["session:demasquer"] = async ([sessionId]) => {
  if (!sessionId) fail("usage : session:demasquer <id>");
  const { db } = firebase();
  const snap = await db.collection("sessions").doc(sessionId).get();
  if (!snap.exists) fail(`session introuvable : ${sessionId}`);
  const reports = await openReports(sessionId);
  if (
    await write(
      `Démasquer la session ${sessionId} (« ${snap.data().name} ») et résoudre ${reports.length} signalement(s).`,
      async () => {
        const batch = db.batch();
        batch.update(snap.ref, { hidden: false, reportsCount: 0 });
        reports.forEach((r) => batch.update(r.ref, { status: "resolved" }));
        await batch.commit();
      },
    )
  ) {
    out([`Session démasquée : ${sessionId}`], { sessionId, hidden: false });
  }
};

/** The contacts of a session, oldest first: the first one wins. */
async function guestContactsOf(ref, reader) {
  const query = ref.collection("guestContacts");
  const snap = reader ? await reader.get(query) : await query.get();
  return snap.docs
    .map((d) => ({ ref: d.ref, ...d.data() }))
    .sort((a, b) => millis(a.createdAt) - millis(b.createdAt));
}

/**
 * Takes the guests' emails out of the public sessions, into the contacts only
 * the chain's owner reads (docs/chaines-reservations.md), and removes the
 * contacts of deleted sessions. Prints counts, never an email. Older versions
 * of the app keep writing emails: to be run again until they are gone.
 */
commands["session:emails-invites"] = async () => {
  const { db, FieldValue } = firebase();
  const newGuestId = () => `guest-${randomUUID()}`;
  const [sessions, contacts] = await Promise.all([
    db.collection("sessions").select("reservations").get(),
    db.collectionGroup("guestContacts").select().get(),
  ]);
  const existing = new Set(sessions.docs.map((d) => d.id));
  const orphans = contacts.docs.filter((d) => !existing.has(d.ref.parent.parent.id));
  const todo = sessions.docs
    .map((d) => ({ ref: d.ref, plan: cleanGuestEmails(d.data().reservations, [], newGuestId) }))
    .filter(({ plan }) => plan !== null);
  const bookings = todo.reduce((sum, { plan }) => sum + plan.cleaned, 0);

  const lines = [
    ...todo.map(
      ({ ref, plan }) =>
        `${ref.id}  ${plan.cleaned} réservation(s), ${plan.contacts.length} invité(s)`,
    ),
    `${todo.length} session(s) à nettoyer sur ${sessions.size}, ${bookings} réservation(s) ; ${orphans.length} contact(s) sans session`,
  ];
  if (todo.length === 0 && orphans.length === 0) {
    out(["Aucun email d'invité dans les sessions."], { sessions: 0, bookings: 0, orphans: 0 });
    return;
  }
  // Which sessions, on the dry run as on the real one; on stderr, so that
  // --json stays readable.
  for (const line of lines) console.error(line);
  if (
    await write(
      `Remplacer ${bookings} email(s) d'invités dans ${todo.length} session(s), supprimer ${orphans.length} contact(s) orphelin(s).`,
      async () => {
        for (const { ref } of todo) {
          // Read again in the transaction: someone may be booking meanwhile.
          await db.runTransaction(async (transaction) => {
            const snap = await transaction.get(ref);
            if (!snap.exists) return;
            const known = await guestContactsOf(ref, transaction);
            const plan = cleanGuestEmails(snap.data().reservations, known, newGuestId);
            if (!plan) return;
            // `updatedAt` tells the guards of the functions this is no reader.
            transaction.update(ref, {
              reservations: plan.reservations,
              updatedAt: FieldValue.serverTimestamp(),
            });
            for (const contact of plan.contacts) {
              transaction.set(ref.collection("guestContacts").doc(contact.guestId), {
                ...contact,
                ownerId: String(snap.data().personId ?? ""),
                createdAt: FieldValue.serverTimestamp(),
              });
            }
          });
        }
        for (const orphan of orphans) await orphan.ref.delete();
      },
    )
  ) {
    out([`${todo.length} session(s) nettoyée(s).`], {
      sessions: todo.length,
      bookings,
      orphans: orphans.length,
    });
  }
};

// ---- Nous écrire (voir docs/feedback.md) -------------------------------------------

const SUPPORT_FILTERS = {
  "a-traiter": (s) => s === "new",
  ouverts: (s) => s === "new" || s === "in_progress",
  "en-cours": (s) => s === "in_progress",
  repondus: (s) => s === "answered",
  termines: (s) => s === "done",
  tous: () => true,
};

const millis = (value) => value?.toMillis?.() ?? (value instanceof Date ? value.getTime() : 0);

function describeThread(id, th) {
  const first = String(th.messages?.[0]?.text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  const who = th.accountEmail || th.contact || (th.guestKeyHash ? "app sans compte" : "anonyme");
  return `${id}  [${supportStatusLabel(th.status)}] ${th.kind}  ${day(th.updatedAt)}  ${who}  « ${first.slice(0, 80)}${first.length > 80 ? "…" : ""} »`;
}

async function getThread(id) {
  if (!id) fail("identifiant du message requis (les identifiants : support:liste)");
  const snap = await firebase().db.collection("support").doc(id).get();
  if (!snap.exists) fail(`message introuvable : ${id}`);
  return snap;
}

commands["support:liste"] = async () => {
  const name = opts.filtre ?? "ouverts";
  const keep = SUPPORT_FILTERS[name];
  if (!keep) fail(`--filtre : ${Object.keys(SUPPORT_FILTERS).join(", ")}`);
  const snap = await firebase().db.collection("support").get();
  const rank = { new: 0, in_progress: 1, answered: 2, done: 3 };
  const list = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((th) => keep(th.status))
    .sort(
      (a, b) =>
        (rank[a.status] ?? 0) - (rank[b.status] ?? 0) || millis(b.updatedAt) - millis(a.updatedAt),
    );
  out(
    list.length ? list.map((th) => describeThread(th.id, th)) : ["Aucun message."],
    list.map((th) => ({ ...th, guestKeyHash: undefined, pushTokens: undefined })),
  );
};

commands["support:voir"] = async ([id]) => {
  const snap = await getThread(id);
  const th = snap.data();
  const lines = [
    describeThread(id, th),
    `De : ${[th.accountName, th.accountEmail].filter(Boolean).join(" · ") || (th.guestKeyHash ? "app sans compte" : "anonyme")}${th.contact ? `  (contact : ${th.contact})` : ""}`,
    `Depuis : ${th.support} ${th.platform} ${th.version ?? ""}${th.page ? `  page ${th.page}` : ""}  langue ${th.locale ?? "fr"}`,
    ...(th.note ? [`Note : ${th.note}`] : []),
    "",
    ...(th.messages ?? []).flatMap((m) => [
      `${m.from === "team" ? "Équipe" : "Personne"}, ${day(m.at)} :`,
      ...String(m.text ?? "")
        .split("\n")
        .map((l) => `    ${l}`),
    ]),
  ];
  out(lines, { id, ...th, guestKeyHash: undefined, pushTokens: undefined });
};

/**
 * La réponse de l'équipe, comme depuis le backoffice : elle s'ajoute au fil,
 * qui passe « répondu » (« terminé » avec --clore), et la Cloud Function
 * onSupportThreadWritten prévient les appareils de la personne, elle seule.
 */
commands["support:repondre"] = async ([id]) => {
  const text = supportReplyText(readText(opts.texte, opts["texte-fichier"]));
  const snap = await getThread(id);
  const { Timestamp, FieldValue } = firebase();
  const status = opts.clore ? "done" : "answered";
  const th = snap.data();
  const reach =
    th.uid || th.guestKeyHash
      ? "dans l'app ou sur le site de la personne"
      : "nulle part dans l'app (ancienne version, sans compte) : répondre par email";
  if (
    await write(
      `Répondre au message ${id} (statut ${supportStatusLabel(status)}), réponse visible ${reach} :\n${text}`,
      () =>
        snap.ref.update({
          messages: FieldValue.arrayUnion({ from: "team", text, at: Timestamp.now() }),
          status,
          lastFrom: "team",
          unreadByUser: true,
          updatedAt: FieldValue.serverTimestamp(),
        }),
    )
  ) {
    out([`Réponse envoyée : ${id}`], { id, status, replied: true });
  }
};

commands["support:statut"] = async ([id, value]) => {
  const status = parseSupportStatus(value);
  if (!status) fail("usage : support:statut <id> a-traiter|en-cours|repondu|termine");
  const snap = await getThread(id);
  if (
    await write(`Passer le message ${id} en « ${supportStatusLabel(status)} ».`, () =>
      snap.ref.update({ status }),
    )
  ) {
    out([`Statut changé : ${id} → ${supportStatusLabel(status)}`], { id, status });
  }
};

async function listTopics() {
  const snap = await firebase().db.collection("supportTopics").get();
  return snap.docs.map((d) => ({
    id: d.id,
    title: String(d.data().title ?? ""),
    createdAt: millis(d.data().createdAt),
    closedAt: millis(d.data().closedAt),
  }));
}

/** Files messages under a topic, by its id or its title (created if new). */
commands["support:classer"] = async (ids) => {
  const wanted = opts.sujet?.trim();
  if (!ids.length || !!wanted === !!opts["sans-sujet"]) {
    fail('usage : support:classer <id>… --sujet <id|"Titre">   ou   --sans-sujet');
  }
  const { db, FieldValue } = firebase();
  const threads = await Promise.all(ids.map(getThread));
  const topic = wanted ? findTopic(await listTopics(), wanted) : null;
  const newTopic = wanted && !topic ? db.collection("supportTopics").doc() : null;
  const topicId = topic?.id ?? newTopic?.id ?? null;
  const title = topic?.title ?? wanted;
  const where = topicId ? `sous « ${title} »${newTopic ? " (nouveau sujet)" : ""}` : "sans sujet";
  if (
    await write(`Classer ${ids.length} message(s) ${where}.`, async () => {
      const batch = db.batch();
      if (newTopic) {
        batch.set(newTopic, { title, createdAt: FieldValue.serverTimestamp(), closedAt: null });
      }
      threads.forEach((snap) => batch.update(snap.ref, { topicId }));
      await batch.commit();
    })
  ) {
    out([`Classé(s) ${where} : ${ids.join(", ")}`], { topicId, ids });
  }
};

commands["sujet:liste"] = async () => {
  const [topics, threads] = await Promise.all([
    listTopics(),
    firebase().db.collection("support").get(),
  ]);
  const list = topicSummaries(
    topics,
    threads.docs.map((d) => ({ ...d.data(), id: d.id, createdAt: millis(d.data().createdAt) })),
  );
  out(
    list.length
      ? list.map(
          (s) =>
            `${s.id}  [${s.cameBack ? "signalé à nouveau" : s.closed ? "réglé" : "en cours"}] ${s.people} personne(s), ${s.threadIds.length} message(s)  « ${s.title} »`,
        )
      : ["Aucun sujet."],
    list,
  );
};

async function getTopic(id) {
  if (!id) fail("identifiant du sujet requis (les identifiants : sujet:liste)");
  const snap = await firebase().db.collection("supportTopics").doc(id).get();
  if (!snap.exists) fail(`sujet introuvable : ${id}`);
  return snap;
}

/** Marks a topic solved and its waiting messages done; nobody is notified. */
commands["sujet:clore"] = async ([id]) => {
  const { db, FieldValue } = firebase();
  const snap = await getTopic(id);
  const threads = await db.collection("support").where("topicId", "==", id).get();
  const waiting = threads.docs.filter((d) => SUPPORT_FILTERS.ouverts(d.data().status));
  if (
    await write(
      `Marquer réglé le sujet « ${snap.data().title} » et terminer ses ${waiting.length} message(s) ouvert(s), sans prévenir personne.`,
      async () => {
        const batch = db.batch();
        batch.update(snap.ref, { closedAt: FieldValue.serverTimestamp() });
        waiting.forEach((d) => batch.update(d.ref, { status: "done" }));
        await batch.commit();
      },
    )
  ) {
    out([`Sujet réglé : ${id}`], { id, closed: true, done: waiting.map((d) => d.id) });
  }
};

commands["sujet:rouvrir"] = async ([id]) => {
  const snap = await getTopic(id);
  if (
    await write(`Rouvrir le sujet « ${snap.data().title} ».`, () =>
      snap.ref.update({ closedAt: null }),
    )
  ) {
    out([`Sujet rouvert : ${id}`], { id, closed: false });
  }
};

// ---- Chaîne perpétuelle (voir docs/chaine-perpetuelle.md) ------------------------

function perpetualRef() {
  return firebase().db.collection("sessions").doc(PERPETUAL_SESSION_ID);
}

commands["chaine:creer"] = async () => {
  const ref = perpetualRef();
  const snap = await ref.get();
  if (snap.exists) {
    fail(
      `la chaîne perpétuelle existe déjà : ${PERPETUAL_SESSION_ID} (tour ${snap.data().cycle ?? 1})`,
    );
  }
  const catalog = JSON.parse(
    readFileSync(new URL("../src/datas/textStudies.json", import.meta.url), "utf8"),
  );
  const fields = perpetualChainSession(catalog.textStudies, new Date());
  if (
    await write(
      `Créer la chaîne perpétuelle ${PERPETUAL_SESSION_ID} (« ${fields.name} », ${fields.slotCount} places).`,
      () => ref.set(fields),
    )
  ) {
    out([`Chaîne créée : /share-reading/session/${PERPETUAL_SESSION_ID}`], {
      id: PERPETUAL_SESSION_ID,
      slotCount: fields.slotCount,
    });
  }
};

commands["chaine:noms"] = async () => {
  const ref = perpetualRef();
  const [snap, names] = await Promise.all([ref.get(), ref.collection("names").get()]);
  if (!snap.exists) fail("la chaîne perpétuelle n'existe pas encore : chaine:creer");
  const chain = snap.data();
  const lines = [
    `Tour ${chain.cycle ?? 1}, ${chain.completedCycles ?? 0} tour(s) terminé(s), ${names.size} nom(s)`,
    ...names.docs.map((d) => describePrayerName(d.id, d.data())),
  ];
  out(lines, {
    cycle: chain.cycle ?? 1,
    completedCycles: chain.completedCycles ?? 0,
    names: names.docs.map((d) => ({ id: d.id, ...d.data() })),
  });
};

/** Retire un nom signalé : seul l'admin le peut, en plus de son auteur. */
commands["chaine:retirer-nom"] = async ([nameId]) => {
  if (!nameId) fail("usage : chaine:retirer-nom <id>   (les identifiants : chaine:noms)");
  const ref = perpetualRef().collection("names").doc(nameId);
  const snap = await ref.get();
  if (!snap.exists) fail(`nom introuvable : ${nameId}`);
  if (await write(`Retirer ${describePrayerName(nameId, snap.data())}.`, () => ref.delete())) {
    out([`Nom retiré : ${nameId}`], { id: nameId, removed: true });
  }
};

const COPY_KINDS = {
  hourly: "copie de l'heure",
  closed: "tour terminé",
  discarded: "tour écarté",
  replaced: "remplacé par une restauration",
};

function describeRound(id, copy) {
  return `${id}  ${COPY_KINDS[copy.kind] ?? copy.kind}  ${day(copy.savedAt)}  tour ${copy.counters?.cycle ?? "?"}, ${copy.read} lu(s), ${copy.readers} lecteur(s)`;
}

/** The copies of the chain's rounds, or one of them with its readers. */
commands["chaine:tours"] = async ([copyId]) => {
  const { db } = firebase();
  const rounds = db.collection("perpetualRounds");
  if (copyId) {
    const snap = await rounds.doc(copyId).get();
    if (!snap.exists) fail(`copie introuvable : ${copyId}`);
    const readers = roundReaders(snap.data().reservations);
    out(
      [
        describeRound(copyId, snap.data()),
        ...readers.map((r) => `    ${r.key}  « ${r.name} »  ${r.read} lu(s) sur ${r.held}`),
      ],
      { id: copyId, readers },
    );
    return;
  }
  const snap = await rounds.orderBy("savedAt", "desc").limit(50).get();
  out(
    snap.empty ? ["Aucune copie."] : snap.docs.map((d) => describeRound(d.id, d.data())),
    snap.docs.map((d) => ({ id: d.id, ...d.data(), reservations: undefined })),
  );
};

/**
 * Puts a copy back in place of the current round, which is copied first.
 * `--sans` leaves a reader out (the keys: chaine:tours <id>): a complete round
 * put back whole would close again at once.
 */
commands["chaine:restaurer"] = async ([copyId]) => {
  if (!copyId) fail("usage : chaine:restaurer <id> [--sans <lecteur>]…   (chaine:tours)");
  const { db, Timestamp } = firebase();
  const ref = perpetualRef();
  const [copySnap, chainSnap] = await Promise.all([
    db.collection("perpetualRounds").doc(copyId).get(),
    ref.get(),
  ]);
  if (!copySnap.exists) fail(`copie introuvable : ${copyId}`);
  if (!chainSnap.exists) fail("la chaîne perpétuelle n'existe pas encore : chaine:creer");
  const copy = copySnap.data();
  const without = opts.sans ?? [];
  const kept = roundToRestore(copy.reservations, without);
  const read = kept.filter((r) => r.isCompleted === true).length;
  if (read >= chainSnap.data().slotCount) {
    fail(
      "cette copie est un tour entier : la remettre le terminerait aussitôt. --sans <lecteur> retire quelqu'un, ou choisir une copie de l'heure.",
    );
  }
  // A copy may hold the emails of older apps' guests: they do not go back
  // into the public document.
  const clean = cleanGuestEmails(kept, [], () => `guest-${randomUUID()}`);
  if (
    await write(
      `Remettre la chaîne à ${describeRound(copyId, copy)}${without.length ? `, sans ${without.join(", ")}` : ""} : ${read} lu(s). Le tour en cours est copié avant.`,
      () =>
        db.runTransaction(async (transaction) => {
          const chain = (await transaction.get(ref)).data();
          const now = Timestamp.now();
          const reservations = Array.isArray(chain.reservations) ? chain.reservations : [];
          transaction.set(db.collection("perpetualRounds").doc(`${ref.id}-${now.toMillis()}`), {
            sessionId: ref.id,
            kind: "replaced",
            savedAt: now,
            expiresAt: Timestamp.fromMillis(now.toMillis() + 90 * 24 * 60 * 60 * 1000),
            counters: Object.fromEntries(
              Object.keys(copy.counters ?? {})
                .filter((key) => chain[key] !== undefined)
                .map((key) => [key, chain[key]]),
            ),
            readers: roundReaders(reservations).length,
            read: reservations.filter((r) => r?.isCompleted === true).length,
            reservations: reservations.slice(0, 300),
          });
          transaction.update(ref, {
            ...copy.counters,
            reservations: clean?.reservations ?? kept,
            updatedAt: now,
          });
        }),
    )
  ) {
    out([`Chaîne remise à la copie ${copyId}.`], { id: copyId, read });
  }
};

// ---- Connexions MCP (docs/mcp.md) ----------------------------------------------

/**
 * The live connections of the MCP server: the tokens of one approval share a
 * `connection`, the older ones only their client. A token's document id is
 * never shown: it is the hash of the token.
 */
async function mcpConnections() {
  const { db } = firebase();
  const { docs } = await db.collection("mcpTokens").get();
  const byId = new Map();
  for (const doc of docs) {
    const token = doc.data();
    const expiresAt =
      typeof token.expiresAt === "number" ? token.expiresAt : millis(token.expiresAt);
    if (expiresAt < Date.now()) continue;
    const id = token.connection ?? token.clientId;
    const known = byId.get(id);
    if (known) {
      known.expiresAt = Math.max(known.expiresAt, expiresAt);
      known.refs.push(doc.ref);
      continue;
    }
    const client = await db.collection("mcpClients").doc(token.clientId).get();
    byId.set(id, {
      id,
      // The name the client gave itself: anything, control characters included.
      client: String(client.get("client_name") ?? "")
        .replace(/\p{C}+/gu, " ")
        .slice(0, 80),
      scopes: Array.isArray(token.scopes) ? token.scopes : [],
      approvedAt: token.approvedAt ?? null,
      expiresAt,
      refs: [doc.ref],
    });
  }
  return [...byId.values()].sort((a, b) => b.expiresAt - a.expiresAt);
}

commands["mcp:connexions"] = async () => {
  const at = (ms) => (ms ? new Date(ms).toISOString().slice(0, 16).replace("T", " ") : "?");
  const list = await mcpConnections();
  out(
    list.length
      ? list.map(
          (c) =>
            `${c.id}  ${c.client}  ${c.scopes.join(" ")}  accordée ${at(c.approvedAt)}, expire ${at(c.expiresAt)}`,
        )
      : ["Aucune connexion."],
    list.map(({ refs, ...c }) => ({ ...c, tokens: refs.length })),
  );
};

commands["mcp:couper"] = async ([id]) => {
  if (!id) fail("usage : mcp:couper <id>   (les identifiants : mcp:connexions)");
  const found = (await mcpConnections()).find((c) => c.id === id);
  if (!found) fail(`connexion introuvable : ${id}`);
  if (
    await write(`Couper la connexion de ${found.client || id}.`, () =>
      Promise.all(found.refs.map((ref) => ref.delete())),
    )
  ) {
    out([`Connexion coupée : ${id}`], { id, cut: true });
  }
};

// ---- État ----------------------------------------------------------------------

/** Ce que la vue d'ensemble du backoffice met dans « À traiter ». */
commands.etat = async () => {
  const { db } = firebase();
  const [list, reports, announcements, tokens, auteurs, support, sent] = await Promise.all([
    allChiourim(),
    db.collection("reports").where("status", "==", "open").get(),
    db.collection("announcements").get(),
    db.collection("studioTokens").where("active", "==", true).get(),
    db.collection("auteurs").get(),
    db.collection("support").where("status", "==", "new").get(),
    db.collection("telegramSubmissions").where("status", "in", ["pending", "processing"]).get(),
  ]);
  const anns = announcements.docs.map((d) => ({ id: d.id, ...d.data() }));
  const incidents = anns.filter((a) => a.kind === "incident" && a.published && !a.resolved);
  const linked = authorsLinked(tokens);
  // The bot takes a lesson up again by itself for a day (telegramQueue.ts).
  const dayAgo = Date.now() - 24 * 60 * 60_000;
  const stuck = sent.docs.filter((d) => (d.data().createdAt?.toMillis?.() ?? 0) < dayAgo);
  const state = {
    chiourimPublished: list.filter((c) => c.published).length,
    chiourimDrafts: list.filter((c) => !c.published).map((c) => c.slug),
    chiourimWithoutAuthor: list.filter((c) => !c.auteurId).map((c) => c.slug),
    reportedSessions: [...new Set(reports.docs.map((r) => r.data().sessionId))],
    ongoingIncidents: incidents.map((a) => a.id),
    announcementDrafts: anns.filter((a) => !a.published).map((a) => a.id),
    authorsWithoutStudioLink: auteurs.docs.filter((d) => !linked.has(d.id)).map((d) => d.id),
    supportToHandle: support.docs.map((d) => d.id),
    telegramStuck: stuck.map((d) => d.id),
  };
  out(
    [
      `Cible : ${target}`,
      `Chiourim en ligne : ${state.chiourimPublished}`,
      `À relire : ${state.chiourimDrafts.length}${state.chiourimDrafts.length ? `  (${state.chiourimDrafts.join(", ")})` : ""}`,
      `Sans auteur : ${state.chiourimWithoutAuthor.length}`,
      `Sessions signalées : ${state.reportedSessions.length}`,
      `Incidents en cours : ${incidents.length ? incidents.map((a) => `${a.id} « ${a.title?.fr} »`).join(", ") : "aucun"}`,
      `Informations en brouillon : ${state.announcementDrafts.length}`,
      `Auteurs sans lien studio : ${state.authorsWithoutStudioLink.length}`,
      `Messages à traiter : ${state.supportToHandle.length}`,
      `Cours restés bloqués sur Telegram : ${stuck.length}${stuck.length ? `  (${stuck.map((d) => `${d.data().auteurId ?? "?"}, ${d.id}`).join(" ; ")})` : ""}`,
    ],
    state,
  );
};

// ---- Aide ----------------------------------------------------------------------

commands.aide = () => {
  console.log(`Backoffice en ligne de commande (voir docs/backoffice-cli.md).

  node scripts/admin.mjs <commande> [arguments] [options]

Une commande qui écrit n'est qu'un essai sans --confirmer.
--emulateur vise les émulateurs locaux ; --json pour une sortie lisible par un script.
--compte <email> : le compte gcloud à employer (par défaut admin@phenixel.fr s'il est connecté).

État
  etat

Informations
  info:liste
  info:voir <id>
  info:creer --type nouveaute|mise-a-jour|incident|question --titre … --texte …
             [--texte-fichier f.md] [--titre-en … --texte-en …] [--titre-he … --texte-he …]
             [--lien /page|https://… --lien-texte …]
             [--version X.Y.Z] (mise à jour : la version décrite)
             [--corrige-dans X.Y.Z] (incident : la version qui le corrige)
             [--choix "Libellé[|image.jpg|https://…]" …] [--choix-en … --choix-he …]
             [--choix-multiples] (question : un sondage, de 2 à 8 choix)
             [--publier] [--notifier] [--date AAAA-MM-JJ]
  info:modifier <id> [mêmes options] [--publier|--depublier] [--resolu|--en-cours] [--notifier]
                [--choix-unique] [--sondage-clos|--sondage-ouvert] [--sans-sondage]
  info:resoudre <id>
  info:resultats <id>        (les réponses à un sondage)
  info:supprimer <id>
  info:depuis-release --tag vX.Y.Z [--brouillon] [--notifier] [--date …]
  info:depuis-release --version X.Y.Z --fichier note.md

Chiourim
  chiour:liste [--filtre brouillons|publies|sans-auteur|sans-serie|sans-livre] [--auteur <id>]
               [--recherche …]
  chiour:voir <slug>
  chiour:publier <slug>…     chiour:depublier <slug>…
  chiour:modifier <slug> [--titre … --description … --auteur <id> --serie <id>|--sans-serie
                  --episode N --categories a,b --niveau … --livre <id>|aucun --chapitre N|aucun
                  --publier|--depublier]
  chiour:ranger-brouillons   (une seule fois : sort les anciens brouillons de la collection publique)
  chiour:ajouter <fichier.mp3> --titre … --auteur <id> [--description … --categories a,b
                 --serie <id> --episode N --niveau … --livre <id> --chapitre N
                 --duree <secondes> --publier]

Livres de la bibliothèque (pour --livre)
  livre:liste [--recherche …]

Auteurs et séries
  auteur:liste
  auteur:voir <id>
  auteur:creer "Nom"
  auteur:lien <id>           (nouveau lien studio, valable un an ; l'ancien cesse de marcher)
  auteur:lien <id> --prolonger   (garde le même lien, un an de plus)
  auteur:telegram <id>       (son lien vers le bot Telegram, tiré du lien studio)
  serie:creer <auteurId> "Nom de la série"

Bot Telegram (docs/telegram.md)
  telegram:installer [--url …] [--serveur https://…|cloud]   (TELEGRAM_BOT_TOKEN dans l'environnement)
  telegram:etat

Sessions
  session:signalements
  session:masquer <id>       session:demasquer <id>
  session:emails-invites     (sort les emails des invités des sessions publiques)

Nous écrire (messages des utilisateurs)
  support:liste [--filtre ouverts|a-traiter|en-cours|repondus|termines|tous]
  support:voir <id>
  support:repondre <id> --texte … [--texte-fichier f.md] [--clore]
  support:statut <id> a-traiter|en-cours|repondu|termine
  support:classer <id>… --sujet <id|"Titre">   (ou --sans-sujet)
  sujet:liste       sujet:clore <id>       sujet:rouvrir <id>

Chaîne perpétuelle
  chaine:creer
  chaine:noms
  chaine:retirer-nom <id>
  chaine:tours [<id>]        (les copies des tours, ou les lecteurs de l'une)
  chaine:restaurer <id> [--sans <lecteur>]…

Assistants connectés (docs/mcp.md)
  mcp:connexions
  mcp:couper <id>`);
};

// ---- Lancement -----------------------------------------------------------------

const run = commands[command];
if (!run || opts.aide) {
  commands.aide();
  process.exit(run || opts.aide ? 0 : 1);
}
try {
  await run(args);
} catch (error) {
  if (error instanceof BackofficeInputError) fail(error.message);
  const message = String(error?.message ?? error);
  // Identifiants valides mais sans les droits : un rôle manquant, ou tout
  // juste accordé (Google met quelques minutes à l'appliquer).
  if (error?.code === 7 || /PERMISSION_DENIED|insufficient permissions/i.test(message)) {
    fail(
      `accès refusé : le compte utilisé (${admin?.account ?? "celui de l'ADC"}) n'a pas les droits (roles/datastore.user, et roles/storage.objectAdmin pour les audios). Un rôle tout juste accordé met quelques minutes à s'appliquer ; --compte ${ADMIN_ACCOUNT} choisit le compte gcloud (voir docs/backoffice-cli.md).`,
    );
  }
  // Firestore injoignable : émulateurs éteints, ou réseau filtré (une
  // session cloud de Claude Code qui n'autorise pas *.googleapis.com).
  if (error?.code === 14 || /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|UNAVAILABLE/.test(message)) {
    fail(
      opts.emulateur
        ? "émulateurs injoignables : lancer `npm run dev:local` (ou `npm run emulators`)."
        : "Firestore injoignable : pas de réseau, ou accès à *.googleapis.com bloqué (session cloud : voir docs/backoffice-cli.md).",
    );
  }
  if (/Could not load the default credentials|invalid_grant|reauth/i.test(message)) {
    fail(
      process.env.PJ_ADMIN_SERVICE_ACCOUNT
        ? "la clé PJ_ADMIN_SERVICE_ACCOUNT est refusée (révoquée ou sans les droits ?), voir docs/backoffice-cli.md."
        : "identifiants Google absents ou expirés : `gcloud auth application-default login` avec admin@phenixel.fr, ou PJ_ADMIN_SERVICE_ACCOUNT (voir docs/backoffice-cli.md).",
    );
  }
  throw error;
}
