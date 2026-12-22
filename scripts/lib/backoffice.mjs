/**
 * Le backoffice sans l'interface : la partie pure de scripts/admin.mjs
 * (validation, mise en forme des documents), sans dépendance à Firebase,
 * pour être tenue par les tests unitaires (src/__tests__/backofficeCli.test.ts).
 *
 * Les règles sont celles des pages /admin : une information écrite ici est
 * exactement celle qu'écrirait AdminAnnouncementEditPage, un chiour ajouté
 * ici est celui que déposerait le studio d'un auteur. Voir docs/backoffice-cli.md.
 */
import { createHmac } from "node:crypto";
import { splitReleaseNotes } from "../release-notes.mjs";

/** Les natures d'une information, et les mots acceptés pour chacune. */
export const ANNOUNCEMENT_KIND_ALIASES = {
  news: ["news", "nouveaute", "nouveauté"],
  release: ["release", "mise-a-jour", "mise-à-jour", "maj", "version"],
  incident: ["incident"],
  question: ["question"],
};

/** « mise-a-jour » → release ; null si le mot n'est pas reconnu. */
export function parseKind(value) {
  const word = String(value ?? "")
    .trim()
    .toLowerCase();
  for (const [kind, aliases] of Object.entries(ANNOUNCEMENT_KIND_ALIASES)) {
    if (aliases.includes(word)) return kind;
  }
  return null;
}

/** Une erreur de saisie : le CLI l'affiche telle quelle et sort en 1. */
export class BackofficeInputError extends Error {}

/**
 * Les statuts d'un message de Nous écrire (functions/src/support.ts), et les
 * mots qui les nomment au CLI : ceux du backoffice, sans accent ni espace.
 */
const SUPPORT_STATUS_ALIASES = {
  new: ["a-traiter", "nouveau", "new"],
  in_progress: ["en-cours", "in-progress", "in_progress"],
  answered: ["repondu", "answered"],
  done: ["termine", "clos", "done"],
};

/** Le statut d'un message à partir de son nom français ou anglais, ou null. */
export function parseSupportStatus(value) {
  const word = String(value ?? "")
    .trim()
    .toLowerCase();
  for (const [status, aliases] of Object.entries(SUPPORT_STATUS_ALIASES)) {
    if (aliases.includes(word)) return status;
  }
  return null;
}

/** Le nom français d'un statut, pour l'affichage du CLI. */
export function supportStatusLabel(status) {
  return SUPPORT_STATUS_ALIASES[status]?.[0] ?? status;
}

/** Une réponse de l'équipe : un texte non vide, 2000 caractères au plus (comme l'interface). */
export function supportReplyText(value) {
  const text = String(value ?? "").trim();
  if (!text) throw new BackofficeInputError("--texte requis : la réponse.");
  if (text.length > 2000) {
    throw new BackofficeInputError(
      `réponse trop longue (${text.length} caractères, 2000 au plus).`,
    );
  }
  return text;
}

const TOPIC_TITLE_MAX = 120;

/**
 * The topic that --sujet names, by its id or its title (whatever its capitals
 * and spaces), or null: a new one is then created under that title.
 *
 * @template {{ id: string, title: string }} T
 * @param {T[]} topics
 * @param {string} wanted
 * @returns {T | null}
 */
export function findTopic(topics, wanted) {
  const flat = (title) => title.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
  const found =
    topics.find((topic) => topic.id === wanted) ??
    topics.find((topic) => flat(topic.title) === flat(wanted));
  if (!found && wanted.length > TOPIC_TITLE_MAX) {
    throw new BackofficeInputError(
      `titre de sujet trop long (${wanted.length} caractères, ${TOPIC_TITLE_MAX} au plus).`,
    );
  }
  return found ?? null;
}

/**
 * The topics as the back office lists them (src/services/supportTopics.ts;
 * a test holds the two together): open ones first, by number of people, then
 * the latest reported.
 *
 * @param {{ id: string, title: string, createdAt: number, closedAt: number }[]} topics
 * @param {{ id: string, topicId?: string, uid?: string, guestKeyHash?: string,
 *   contact?: string, createdAt: number }[]} threads
 */
export function topicSummaries(topics, threads) {
  return topics
    .map(({ id, title, createdAt, closedAt }) => {
      const own = threads.filter((thread) => thread.topicId === id);
      const people = own.map((th) => th.uid || th.guestKeyHash || th.contact || th.id);
      const cameBack = closedAt > 0 && own.some((th) => th.createdAt > closedAt);
      return {
        id,
        title,
        closed: closedAt > 0 && !cameBack,
        cameBack,
        people: new Set(people).size,
        threadIds: own.map((th) => th.id),
        lastAt: Math.max(createdAt, ...own.map((th) => th.createdAt)),
      };
    })
    .sort(
      (a, b) => Number(a.closed) - Number(b.closed) || b.people - a.people || b.lastAt - a.lastAt,
    );
}

const TITLE_MAX = 120;
const BODY_MAX = 5000;

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Un texte par langue, les langues vides omises ; le français est exigé ailleurs.
 *
 * @returns {{ fr: string, en?: string, he?: string }}
 */
export function localizedText(fr, en, he) {
  /** @type {{ fr: string, en?: string, he?: string }} */
  const text = { fr: clean(fr) };
  if (clean(en)) text.en = clean(en);
  if (clean(he)) text.he = clean(he);
  return text;
}

/** Un lien d'annonce : une page de l'app (« /… ») ou une adresse https. */
export function isValidLink(url) {
  return url.startsWith("/") || /^https?:\/\//i.test(url);
}

/** Les bornes d'un sondage, celles de src/services/announcements.ts. */
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 8;

/**
 * La page du site où voter, pour les versions de l'app qui ne savent pas
 * afficher un sondage : la même que pollPageUrl (src/services/announcements.ts).
 */
export function pollPageUrl(id) {
  return `https://petite-jerusalem.fr/sondage/${id}`;
}

export const POLL_LINK_LABEL = { fr: "Voter", en: "Vote", he: "להצבעה" };

/**
 * Le lien à enregistrer, comme linkWithPollPage de l'app : un sondage sans
 * lien reçoit celui de sa page de vote ; ce lien retombe avec le sondage.
 */
export function linkWithPollPage(id, link, poll) {
  const own = link?.url === pollPageUrl(id);
  if (poll) return link && !own ? link : { url: pollPageUrl(id), label: POLL_LINK_LABEL };
  return own ? null : link;
}

/**
 * Un identifiant de choix, court, absent de `taken`.
 *
 * @param {Set<string>} taken
 */
function newOptionId(taken) {
  let id;
  do id = Math.random().toString(36).slice(2, 8);
  while (taken.has(id) || id.length < 4);
  taken.add(id);
  return id;
}

/**
 * Le sondage d'une question, depuis la ligne de commande.
 *
 * `input` : { choices?: string[] (« Libellé » ou « Libellé|image »),
 * choicesEn?, choicesHe? (alignés sur choices), multiple?, closed?, remove? }.
 * Sans `choices`, le sondage existant garde ses choix ; `multiple`, `closed`
 * et les traductions changent seuls. Un choix dont le libellé français ne
 * change pas garde son identifiant, donc ses votes, son image et ses
 * traductions si on ne les redonne pas.
 * L'image est une adresse https, ou un fichier local rendu sous la forme
 * `{ file }` : le CLI l'envoie dans Storage avant d'écrire.
 *
 * @typedef {{ fr: string, en?: string, he?: string }} CliText
 * @typedef {{ id: string, label: CliText, image: string | { file: string } | null }} CliPollOption
 * @typedef {{ options: CliPollOption[], multiple: boolean, closed: boolean }} CliPoll
 * @param {{ choices?: string[], choicesEn?: string[], choicesHe?: string[],
 *   multiple?: boolean, closed?: boolean, remove?: boolean }} input
 * @param {CliPoll | null} existing
 * @returns {CliPoll | null}
 */
export function pollFields(input, existing) {
  if (input.remove) return null;
  const multiple = input.multiple ?? existing?.multiple === true;
  const closed = input.closed ?? existing?.closed === true;
  if (!input.choices?.length) {
    if (!existing) {
      if (
        input.multiple !== undefined ||
        input.closed !== undefined ||
        input.choicesEn?.length ||
        input.choicesHe?.length
      ) {
        throw new BackofficeInputError("Pas de sondage à régler : ajoutez d'abord des --choix.");
      }
      return null;
    }
    // --choix-en / --choix-he seuls traduisent les choix existants, dans l'ordre.
    const options = existing.options.map((o, index) => ({
      ...o,
      label: localizedText(
        o.label.fr,
        input.choicesEn?.[index] || o.label.en,
        input.choicesHe?.[index] || o.label.he,
      ),
    }));
    return { options, multiple, closed };
  }
  if (input.choices.length < POLL_MIN_OPTIONS || input.choices.length > POLL_MAX_OPTIONS) {
    throw new BackofficeInputError(
      `Un sondage propose de ${POLL_MIN_OPTIONS} à ${POLL_MAX_OPTIONS} choix (--choix, une fois par choix).`,
    );
  }
  const known = new Map((existing?.options ?? []).map((o) => [o.label?.fr, o]));
  const taken = new Set((existing?.options ?? []).map((o) => o.id));
  const options = input.choices.map((raw, index) => {
    const [labelPart, ...rest] = String(raw).split("|");
    const fr = clean(labelPart);
    const imagePart = clean(rest.join("|"));
    if (!fr) throw new BackofficeInputError(`Choix ${index + 1} sans libellé.`);
    if (fr.length > TITLE_MAX) {
      throw new BackofficeInputError(
        `Choix ${index + 1} trop long : ${TITLE_MAX} caractères au plus.`,
      );
    }
    const previous = known.get(fr);
    known.delete(fr);
    let image = previous?.image ?? null;
    if (imagePart) image = /^https:\/\//i.test(imagePart) ? imagePart : { file: imagePart };
    return {
      id: previous?.id ?? newOptionId(taken),
      // Une traduction non redonnée reste celle du choix, s'il ne change pas.
      label: localizedText(
        fr,
        input.choicesEn?.[index] || previous?.label?.en,
        input.choicesHe?.[index] || previous?.label?.he,
      ),
      image,
    };
  });
  return { options, multiple, closed };
}

/**
 * Les champs d'une information à écrire, validés comme le fait le formulaire
 * du backoffice. `input` : { kind, title{fr,en,he}, body{…}, link, linkLabel{…},
 * version, fixedIn, resolved, poll, published, notify }.
 */
export function announcementFields(input) {
  const kind = input.kind;
  if (!ANNOUNCEMENT_KIND_ALIASES[kind]) throw new BackofficeInputError(`Type inconnu : ${kind}.`);
  const title = input.title;
  const body = input.body;
  if (!title?.fr) throw new BackofficeInputError("Le titre en français est obligatoire.");
  if (!body?.fr) throw new BackofficeInputError("Le texte en français est obligatoire.");
  for (const [lang, value] of Object.entries(title)) {
    if (value.length > TITLE_MAX) {
      throw new BackofficeInputError(
        `Titre (${lang}) trop long : ${TITLE_MAX} caractères au plus.`,
      );
    }
  }
  for (const [lang, value] of Object.entries(body)) {
    if (value.length > BODY_MAX) {
      throw new BackofficeInputError(`Texte (${lang}) trop long : ${BODY_MAX} caractères au plus.`);
    }
  }
  const url = clean(input.link);
  if (url && !isValidLink(url)) {
    throw new BackofficeInputError(
      "Le lien doit commencer par « / » (une page de l'app) ou par https://.",
    );
  }
  const fixedIn = kind === "incident" && clean(input.fixedIn) ? versionOf(input.fixedIn) : null;
  if (kind === "incident" && clean(input.fixedIn) && !fixedIn) {
    throw new BackofficeInputError(`--corrige-dans attend une version X.Y.Z : ${input.fixedIn}.`);
  }
  return {
    kind,
    title,
    body,
    link: url ? { url, label: input.linkLabel ?? { fr: "" } } : null,
    // Les notes d'une version : la version qu'elles décrivent.
    version: kind === "release" && clean(input.version) ? clean(input.version) : null,
    // Un incident : la version qui le corrige (champ à part, voir docs/informations.md).
    fixedIn,
    resolved: kind === "incident" ? input.resolved === true : false,
    poll: kind === "question" ? (input.poll ?? null) : null,
    published: input.published === true,
    notify: input.notify === true,
  };
}

/** « v3.11.0 » ou « 3.11.0 » → « 3.11.0 » ; null si ce n'est pas une version. */
export function versionOf(tag) {
  const match = /^v?(\d+\.\d+\.\d+)$/.exec(String(tag ?? "").trim());
  return match ? match[1] : null;
}

/** L'identifiant d'une information de version : stable, pour la mettre à jour. */
export function releaseAnnouncementId(version) {
  return `release-v${version}`;
}

const RELEASE_TITLES = {
  fr: (v) => `Version ${v} : les nouveautés`,
  en: (v) => `Version ${v}: what's new`,
  he: (v) => `גרסה ${v}: מה חדש`,
};

/**
 * L'information « Mise à jour » d'une version, depuis le texte de sa release
 * GitHub (trois sections ## Français, ## English, ## עברית, voir
 * docs/notes-de-version.md). null si la release n'a pas de texte français :
 * on n'annonce pas une version avec la phrase par défaut des stores.
 */
export function releaseAnnouncement(version, releaseBody) {
  const notes = splitReleaseNotes(releaseBody ?? "");
  if (!notes.fr) return null;
  /** @type {{ fr: string, en?: string, he?: string }} */
  const title = { fr: RELEASE_TITLES.fr(version) };
  /** @type {{ fr: string, en?: string, he?: string }} */
  const body = { fr: notes.fr };
  for (const lang of ["en", "he"]) {
    if (notes[lang]) {
      title[lang] = RELEASE_TITLES[lang](version);
      body[lang] = notes[lang];
    }
  }
  return { kind: "release", title, body, version, link: "", resolved: false };
}

/** Les formats audio acceptés, ceux du studio des auteurs. */
export const AUDIO_EXTENSIONS = ["mp3", "m4a", "wav", "ogg", "aac"];

export const AUDIO_CONTENT_TYPES = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  aac: "audio/aac",
};

/** L'extension d'un fichier audio accepté, sinon une erreur. */
export function audioExtension(path) {
  const ext = String(path).split(".").pop()?.toLowerCase() ?? "";
  if (!AUDIO_EXTENSIONS.includes(ext)) {
    throw new BackofficeInputError(
      `Format audio non pris en charge (.${ext}) : ${AUDIO_EXTENSIONS.join(", ")}.`,
    );
  }
  return ext;
}

/**
 * Le slug d'un chiour ou d'un auteur : la même règle que le studio
 * (functions/src/studio.ts) et que chiourService, sans quoi l'adresse de la
 * page ne retrouverait pas le document.
 */
export function slugify(name) {
  return String(name)
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[/'"“”‘’`?#]/g, "");
}

/** « a, b ,c » → ["a", "b", "c"]. */
export function parseList(value) {
  return String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

// ---- Le texte d'un chiour (voir src/services/chiourTexte.ts) ----------------------

/** Le plus grand numéro de chapitre accepté (le Pélé Yoets compte ses sujets jusqu'à 391). */
export const CHAPITRE_MAX = 10000;

/**
 * Les textes dont on ne précise pas de chapitre : un psaume, une tefila. Même
 * règle que `hasChapitres` dans src/services/chiourTexte.ts.
 */
const TYPES_SANS_CHAPITRE = new Set(["Tehilim", "Sidour", "Brahot", "Moadim"]);

const SANS = new Set(["", "aucun", "aucune", "-"]);

/**
 * `--livre` et `--chapitre` en champs `texteId` / `texteChapitre`, ceux-là
 * seulement qui changent. Changer de texte oublie le chapitre de l'ancien ;
 * `--livre aucun` retire les deux. Le chapitre se compte comme la
 * bibliothèque (l'index de la section, 0 pour l'introduction d'une porte de
 * 'Hovot Halévavot, le numéro du sujet du Pélé Yoets, le rang du bloc d'un
 * texte d'une page) : il n'est vérifié qu'en bornes, le catalogue ne dit pas
 * comment chaque fichier se découpe.
 *
 * @param {{ livre?: string, chapitre?: string }} input
 * @param {{ id: number | string, type: string }[]} catalog
 * @param {{ texteId?: number | null, texteChapitre?: number | null }} [current]
 * @returns {{ texteId?: number | null, texteChapitre?: number | null }}
 */
export function texteFields(input, catalog, current = {}) {
  const fields = {};
  let texteId = typeof current.texteId === "number" ? current.texteId : null;
  if (input.livre !== undefined) {
    const raw = String(input.livre).trim().toLowerCase();
    if (SANS.has(raw)) {
      return { texteId: null, texteChapitre: null };
    }
    const id = Number(raw);
    if (!Number.isInteger(id) || !catalog.some((entry) => Number(entry.id) === id)) {
      throw new BackofficeInputError(
        `Livre inconnu : ${input.livre} (voir livre:liste --recherche …).`,
      );
    }
    if (id !== texteId) fields.texteChapitre = null;
    fields.texteId = id;
    texteId = id;
  }
  if (input.chapitre !== undefined) {
    const raw = String(input.chapitre).trim().toLowerCase();
    if (SANS.has(raw)) {
      fields.texteChapitre = null;
      return fields;
    }
    if (texteId === null) throw new BackofficeInputError("--chapitre demande un --livre.");
    const entry = catalog.find((e) => Number(e.id) === texteId);
    if (entry && TYPES_SANS_CHAPITRE.has(entry.type)) {
      throw new BackofficeInputError(`Ce texte (${entry.type}) ne se découpe pas en chapitres.`);
    }
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > CHAPITRE_MAX) {
      throw new BackofficeInputError(`Chapitre invalide : ${input.chapitre}.`);
    }
    fields.texteChapitre = n;
  }
  return fields;
}

/**
 * Un nom réduit à sa prononciation approchée, pour que les graphies d'un même
 * nom se rejoignent : accents, apostrophes, espaces et tirets ôtés, puis
 * « tz », « z » et « ts » confondus, comme « ch », « kh », « sh » et « h ».
 * Ainsi « Vayetse » trouve « Vayetze », « Chaar Habitahon » trouve « Chaar
 * Habita'hon », « Berachot » trouve « Berakhot ».
 *
 * @param {unknown} value
 */
export function foldTransliteration(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "")
    .replace(/tz|ts|z/g, "s")
    .replace(/[cks]h/g, "h");
}

/**
 * Les textes du catalogue dont le nom ou le livre contient le terme, quelle
 * que soit sa graphie (voir foldTransliteration) : de quoi trouver
 * l'identifiant à passer à --livre.
 *
 * @template {{ name: string, livre: string }} T
 * @param {T[]} catalog
 * @param {string} term
 * @returns {T[]}
 */
export function searchCatalog(catalog, term) {
  const needle = foldTransliteration(term ?? "");
  if (!needle) return catalog;
  return catalog.filter((entry) =>
    foldTransliteration(`${entry.name} ${entry.livre}`).includes(needle),
  );
}

/** L'adresse publique du studio d'un auteur, pour un lien secret. */
export function studioLink(token) {
  return `https://petite-jerusalem.fr/studio/${token}`;
}

/**
 * The link that ties an author to the Telegram bot: their studio link's
 * token passed to /start (64 hex characters, the most Telegram forwards).
 * See docs/telegram.md.
 */
export function telegramLink(botUsername, token) {
  return `https://t.me/${botUsername}?start=${token}`;
}

/**
 * The Telegram webhook secret, derived from the bot token. The same
 * derivation lives in functions/src/telegramFlow.ts (webhookSecret), which
 * checks it on each call; src/__tests__/telegramFlow.test.ts keeps both in
 * agreement.
 */
export function telegramWebhookSecret(botToken) {
  return createHmac("sha256", "petite-jerusalem/telegram-webhook").update(botToken).digest("hex");
}

/** How long a studio link opens: as in the back office (adminService.ts). */
const STUDIO_LINK_DAYS = 365;

/** The end of a studio link made or extended now. */
export function studioLinkExpiry(now = Date.now()) {
  return new Date(now + STUDIO_LINK_DAYS * 86_400_000);
}

/**
 * Whether a link (`studioTokens/{token}`) still opens the studio. Those made
 * before the expiry existed have no date, and open until they are renewed.
 *
 * @param {{ active?: boolean, expiresAt?: { toMillis(): number } }} link
 */
export function isWorkingLink(link, now = Date.now()) {
  return link.active === true && (!link.expiresAt || link.expiresAt.toMillis() > now);
}

/**
 * L'adresse de téléchargement permanente d'un fichier de Storage.
 *
 * @param {string} bucketName
 * @param {string} path
 * @param {string} token
 * @param {string | null} [emulatorHost]
 */
export function downloadUrl(bucketName, path, token, emulatorHost = null) {
  const base = emulatorHost ? `http://${emulatorHost}` : "https://firebasestorage.googleapis.com";
  return `${base}/v0/b/${bucketName}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

// ---- Chaîne perpétuelle (voir docs/chaine-perpetuelle.md) ------------------------

/** L'identifiant de la chaîne perpétuelle, qui est aussi son slug, donc son adresse. */
export const PERPETUAL_SESSION_ID = "chaine-perpetuelle";

/**
 * La date limite que liront les versions de l'app qui ne connaissent pas la
 * chaîne perpétuelle : assez lointaine pour qu'elle ne s'y ferme jamais.
 */
export const PERPETUAL_DATE_LIMIT = new Date("2100-01-01T00:00:00Z");

/**
 * Le document de la chaîne, tel que `chaine:creer` l'écrit : une session de
 * Tehilim ordinaire pour les anciennes versions, plus ce que la Cloud
 * Function onPerpetualSessionUpdated lit (`perpetual`, `slotCount`).
 *
 * Un tour finit quand chaque texte a une réservation lue (perpetualRound.ts) :
 * cela ne vaut que pour des textes d'une seule section, ce que les Tehilim
 * sont tous. Un catalogue qui changerait ce fait doit d'abord changer la règle.
 *
 * @param {{ type: string, totalSections: number }[]} textStudies
 * @param {Date} now
 */
export function perpetualChainSession(textStudies, now) {
  const tehilim = textStudies.filter((text) => text.type === "Tehilim");
  if (tehilim.length === 0) {
    throw new BackofficeInputError("aucun Tehilim dans src/datas/textStudies.json");
  }
  if (tehilim.some((text) => text.totalSections !== 1)) {
    throw new BackofficeInputError(
      "un Tehilim du catalogue a plusieurs sections : la règle du tour ne le compterait pas",
    );
  }
  return {
    name: "Chaîne perpétuelle de Tehilim",
    description: `Les ${tehilim.length} Tehilim, lus à plusieurs pour ceux qui en ont besoin. Quand le dernier est lu, la chaîne repart du premier.`,
    type: "Tehilim",
    dateLimit: PERPETUAL_DATE_LIMIT,
    createdAt: now,
    updatedAt: now,
    // Aucun compte ne la possède : l'admin la tient par ce script et le backoffice.
    personId: "petite-jerusalem",
    creatorName: "Petite Jérusalem",
    slug: PERPETUAL_SESSION_ID,
    reservations: [],
    guestEmailRequired: false,
    perpetual: true,
    slotCount: tehilim.length,
    cycle: 1,
    completedCycles: 0,
    cycleStartedAt: now,
  };
}

const dayOf = (value) => {
  const date = value?.toDate?.() ?? (value instanceof Date ? value : null);
  return date ? date.toISOString().slice(0, 10) : "-";
};

/**
 * Une ligne de `chaine:noms` : de quoi reconnaître un nom signalé et le
 * retirer par son identifiant.
 *
 * @param {string} id
 * @param {Record<string, any>} data
 */
export function describePrayerName(id, data) {
  const connector = data.gender === "female" ? "bat" : "ben";
  const kind = data.kind === "leilouy" ? "leilouy nichmat" : "refoua chelema";
  const timing =
    data.deathDay && data.deathMonth
      ? `chaque année, décès le ${data.deathDay} du mois ${data.deathMonth}`
      : `jusqu'au ${dayOf(data.expiresAt)}`;
  return `${id}  ${data.firstName} ${connector} ${data.motherName}  ${kind}, ${timing}  (compte ${data.ownerId})`;
}
