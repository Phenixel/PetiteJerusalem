import { ref } from "vue";
import { Capacitor, CapacitorHttp, type HttpResponse } from "@capacitor/core";
import { FileTransfer } from "@capacitor/file-transfer";
import { Preferences } from "@capacitor/preferences";
import bundledTexts from "../datas/bundledTexts.json";
import { BUNDLED_TEXT_PATHS } from "./bundledTextPaths";
import { APP_SITE_URL } from "../config/environment";
import { deleteTextFile, readTextFile, receiveTextFile, textsAreGone } from "./offlineTextFiles";
import { withTimeout } from "./withTimeout";

/**
 * Stockage local des fichiers de textes (`/texts/**`).
 *
 * L'app native n'embarque pas les corpus volumineux (talmud, mishna, tanakh
 * retirés du bundle par `scripts/prune-native-bundle.mjs`) : ils se
 * téléchargent à la demande depuis le site, ce qui garde le binaire léger
 * pendant que la bibliothèque grandit. Ce qu'elle embarque est listé dans
 * `src/datas/bundledTexts.json`, en deux familles (voir `fetchTextResponse`).
 *
 * Deux backends selon la plateforme :
 * - natif : fichiers sur le disque du téléphone (voir offlineTextFiles.ts :
 *   téléchargés via FileTransfer, relus par la webview via `convertFileSrc`,
 *   jamais en base64, les fichiers font jusqu'à ~2 Mo) ;
 * - web : Cache Storage API (accélère la lecture, et prépare un futur
 *   service worker pour l'offline navigateur).
 *
 * L'index des téléchargements (manifest) vit dans Preferences.
 *
 * Ce qui est téléchargé doit rester ce que le site sert : voir les empreintes
 * plus bas (`loadRemoteHashes`, `outdatedDownloads`), sans quoi une correction
 * apportée à un texte n'atteindrait jamais qui l'a déjà sur son appareil.
 */

/**
 * Origine du site, seule source des textes quand l'app native ne les embarque
 * pas : celui de son environnement (l'app de staging lit le site de staging).
 */
const REMOTE_TEXTS_BASE = APP_SITE_URL;
const MANIFEST_KEY = "offline-texts:manifest";
const WEB_CACHE_NAME = "pj-texts-v1";

/**
 * Textes embarqués que le site peut corriger : le Sidour (les trois offices,
 * le Kaddich, le Chema du coucher, le tikoun 'hatsot, la havdala).
 *
 * La copie du binaire s'ouvre tout de suite, sans rien attendre du réseau :
 * dans une synagogue en sous-sol, il répond mal plutôt que pas du tout, et
 * l'attendre, c'est rater le début de l'office. Derrière, l'app demande au
 * site s'il sert une autre version (une correction de tefila n'attend pas
 * une version de l'app) et la télécharge : copie à jour, c'est elle qui
 * s'ouvrira la fois suivante, et la synchronisation la tiendra à jour.
 *
 * Les autres fichiers embarqués (Tehilim, découpage du Talmud) sont lus dans
 * le binaire, qui fait foi pour eux.
 */
const BUNDLED_REVALIDATED = new Set(bundledTexts.revalidated);

/**
 * Version des données `/texts/**` : à incrémenter quand le format des fichiers
 * change (ex. v2 : montées + targoum des parachiot). Les fichiers sont servis
 * avec un cache HTTP d'une semaine ; le paramètre de version invalide ce cache
 * immédiatement. Les clés locales (manifest, disque, Cache API) restent le
 * chemin nu, mais chaque téléchargement enregistre sa version dans le
 * manifest : un fichier d'une version antérieure est considéré périmé, servi
 * seulement en dernier recours (hors ligne) et re-téléchargé par
 * syncDailyReadingDownloads.
 */
const TEXTS_VERSION = "2";

/**
 * L'URL d'un fichier de textes. La version invalide le cache HTTP d'une
 * semaine quand le format change ; l'empreinte, quand c'est le contenu du
 * fichier qui change, ce qu'aucune version globale ne saurait dire.
 */
function versionedUrl(url: string, hash?: string): string {
  const separateur = url.includes("?") ? "&" : "?";
  return `${url}${separateur}v=${TEXTS_VERSION}${hash ? `&h=${hash}` : ""}`;
}

interface DownloadedFile {
  /** Taille en octets, mesurée après téléchargement. */
  size: number;
  downloadedAt: string;
  /** Version des données au téléchargement. Absente : fichier d'avant v2. */
  version?: string;
  /**
   * Empreinte du contenu au téléchargement, telle que la donne le manifeste du
   * site (scripts/texts-manifest.mjs). Absente : copie d'avant les empreintes,
   * que la première synchronisation hache pour savoir quoi en faire.
   */
  hash?: string;
}

interface DownloadManifest {
  files: Record<string, DownloadedFile>;
}

const isNative = Capacitor.isNativePlatform();

/**
 * How long the site may stay silent. Unbounded, the native HTTP layer waits
 * ten minutes on iOS (the default of CapacitorHttp): in a basement with one
 * bar of signal, a book stayed on its skeleton.
 */
const HASHES_TIMEOUT_MS = 10_000;
const TEXT_TIMEOUT_MS = 20_000;

/** A slow transfer that still moves forward has more time than a silent one. */
const SLOW_TRANSFER_FACTOR = 4;

/**
 * With an older copy on the device, the network has this long to do better:
 * past it, the copy opens.
 */
const PATIENCE_WITH_A_COPY_MS = 2_500;

/**
 * On the site, how long a text waits for the fingerprints before being asked
 * for without its own (the HTTP cache may then serve a version up to a week
 * old, better than nothing at all).
 */
const HASHES_PATIENCE_MS = 3_000;

/**
 * Le code du refus de la permission de stockage par `@capacitor/file-transfer`.
 * Sous Android 10 et moins, le plugin la demande avant tout transfert, même
 * vers l'espace privé de l'app (voir docs/app-native.md) ; refusée, il rejette
 * avec ce code.
 */
export const STORAGE_PERMISSION_DENIED = "OS-PLUG-FLTR-0006";

/** Le téléchargement a-t-il échoué parce que la permission de stockage est refusée ? */
export function isStoragePermissionDenied(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return (
    code === STORAGE_PERMISSION_DENIED ||
    (typeof message === "string" && message.includes("user denied permission request"))
  );
}

/** La version majeure d'Android lue dans l'agent utilisateur, null ailleurs. */
export function androidMajorVersion(userAgent: string): number | null {
  const match = /Android (\d+)/.exec(userAgent);
  return match ? Number(match[1]) : null;
}

/**
 * L'agent utilisateur réduit des webviews récentes : « Android 10; K », quel
 * que soit l'appareil et sa version d'Android. La vraie version ne se lit
 * alors que dans les indications du client (`userAgentData`).
 */
const REDUCED_ANDROID_UA = /Android 10; K[;)]/;

type ClientHints = {
  getHighEntropyValues?(hints: string[]): Promise<{ platformVersion?: string }>;
};

/**
 * La version majeure d'Android de l'appareil, null si elle ne se lit pas.
 *
 * Les indications du client d'abord. L'agent utilisateur seul ne suffit
 * plus : réduit, il annonce Android 10 sur un téléphone récent, où la
 * permission de stockage ne peut jamais être accordée (le manifeste la borne
 * au SDK 29). S'y fier coupait pour de bon les mises à jour de fond sur ces
 * appareils. Réduit et sans indications, la version est tenue pour inconnue.
 */
export async function deviceAndroidMajor(userAgent: string): Promise<number | null> {
  const hints =
    typeof navigator === "undefined"
      ? undefined
      : (navigator as Navigator & { userAgentData?: ClientHints }).userAgentData;
  try {
    const version = (await hints?.getHighEntropyValues?.(["platformVersion"]))?.platformVersion;
    const major = version ? Number.parseInt(version, 10) : NaN;
    if (Number.isFinite(major) && major > 0) return major;
  } catch {
    // Indications refusées : l'agent utilisateur reste le repli.
  }
  if (REDUCED_ANDROID_UA.test(userAgent)) return null;
  return androidMajorVersion(userAgent);
}

/**
 * Une tâche de fond (mise à jour d'un texte embarqué ou téléchargé) peut-elle
 * télécharger sans faire surgir le dialogue de permission ? Sous Android 10
 * et moins, `@capacitor/file-transfer` demande la permission de stockage
 * avant tout transfert : sans elle déjà accordée, une mise à jour silencieuse
 * l'aurait demandée à l'ouverture d'un office, sans que personne n'ait rien
 * demandé. Elle attend alors un téléchargement voulu, qui la demandera.
 *
 * Au-delà d'Android 10, le plugin ne la consulte plus : rien à vérifier, et
 * surtout rien à attendre, la permission n'y étant jamais accordée. La
 * version vient de deviceAndroidMajor ; inconnue, la tâche part comme avant.
 */
export async function backgroundDownloadAllowed(
  userAgent: string = typeof navigator === "undefined" ? "" : navigator.userAgent,
): Promise<boolean> {
  if (!isNative || Capacitor.getPlatform() !== "android") return true;
  const major = await deviceAndroidMajor(userAgent);
  if (major === null || major > 10) return true;
  try {
    // checkPermissions vient de Capacitor, pour tout plugin qui déclare des
    // permissions : il lit l'état sans rien demander.
    const plugin = FileTransfer as unknown as {
      checkPermissions(): Promise<Record<string, string>>;
    };
    const states = await plugin.checkPermissions();
    return states.publicStorage === "granted";
  } catch {
    return false;
  }
}

/** Manifest réactif : l'UI (page Téléchargements, boutons) s'y abonne. */
export const downloadManifest = ref<DownloadManifest>({ files: {} });

let manifestLoaded: Promise<void> | null = null;

export function ensureManifestLoaded(): Promise<void> {
  if (!manifestLoaded) {
    manifestLoaded = Preferences.get({ key: MANIFEST_KEY })
      .then(async ({ value }) => {
        if (!value) return;
        let index: DownloadManifest;
        try {
          index = JSON.parse(value) as DownloadManifest;
        } catch {
          // Manifest corrompu : on repart d'un index vide, les fichiers
          // seront simplement re-téléchargeables.
          return;
        }
        // A phone restored from a backup: the index came back, not the texts
        // (kept out of it, they download again). Listed all the same, they
        // passed for readable offline and opened on nothing.
        if (isNative && Object.keys(index.files).length > 0 && (await textsAreGone())) {
          await saveManifest();
          return;
        }
        downloadManifest.value = index;
      })
      .catch(() => {
        // Stockage inaccessible (sur le web, données de site bloquées : le
        // plugin lit localStorage, qui lève) : un index vide, et la lecture
        // passe par le réseau. Sans ce filet, la promesse rejetée restait en
        // place pour la session, et plus aucun texte ne se chargeait.
      });
  }
  return manifestLoaded;
}

/** Batches under way (see batchIndexWrites). */
let batches = 0;
let filesSinceSave = 0;

/** In a batch, the index is written once every this many files. */
const FILES_PER_SAVE = 20;

async function saveManifest(): Promise<void> {
  filesSinceSave = 0;
  await Preferences.set({ key: MANIFEST_KEY, value: JSON.stringify(downloadManifest.value) });
}

/** After a file has arrived: at once, or every FILES_PER_SAVE files in a batch. */
async function saveArrival(): Promise<void> {
  filesSinceSave++;
  if (batches === 0 || filesSinceSave >= FILES_PER_SAVE) await saveManifest();
}

/**
 * Several downloads in a row: the index is written every few files, and at
 * the end. It lists every downloaded file: rewritten whole after each one,
 * « Tout télécharger » wrote tens of megabytes to say what fits in ninety
 * kilobytes. Closed halfway, the app forgets a few files at most, which the
 * next batch downloads again.
 */
export async function batchIndexWrites<T>(work: () => Promise<T>): Promise<T> {
  batches++;
  try {
    return await work();
  } finally {
    batches--;
    if (filesSinceSave > 0) await saveManifest();
  }
}

function remoteUrl(webPath: string): string {
  return isNative ? `${REMOTE_TEXTS_BASE}${webPath}` : webPath;
}

export function isDownloaded(webPath: string): boolean {
  return webPath in downloadManifest.value.files;
}

/**
 * Can this file be read with no connection right now? Always on the web,
 * where nothing is promised offline and the site answers or not. In the app,
 * only while the device is offline, and then only a file it carries (in its
 * binary or downloaded): what the reader offers offline, it can open.
 */
export function readableNow(webPath: string): boolean {
  if (!isNative) return true;
  if (typeof navigator === "undefined" || navigator.onLine !== false) return true;
  return BUNDLED_TEXT_PATHS.has(webPath) || isDownloaded(webPath);
}

/** Le manifeste du site : chemin d'un texte, empreinte de son contenu. */
const HASHES_PATH = "/texts/manifest.json";
let remoteHashes: Record<string, string> | null = null;
let remoteHashesLoading: Promise<void> | null = null;

/**
 * A GET through the native layer, bounded on both sides: by the layer itself,
 * which gives the connection back, and here, whatever it does.
 */
function httpGetText(url: string, timeoutMs: number): Promise<HttpResponse> {
  return withTimeout(
    CapacitorHttp.get({
      url,
      responseType: "text",
      headers: { Accept: "application/json" },
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    }),
    timeoutMs * SLOW_TRANSFER_FACTOR,
    new URL(url).pathname,
  );
}

async function fetchRemoteHashes(): Promise<Record<string, string>> {
  const url = remoteUrl(HASHES_PATH);
  if (isNative) {
    // Même raison qu'ailleurs : l'origine de l'app n'est pas la nôtre, une
    // fetch de la webview serait refusée par CORS.
    const res = await httpGetText(url, HASHES_TIMEOUT_MS);
    if (res.status < 200 || res.status >= 300)
      throw new Error(`Manifeste indisponible (${res.status})`);
    const data = typeof res.data === "string" ? JSON.parse(res.data) : res.data;
    return (data?.files ?? {}) as Record<string, string>;
  }
  // `no-cache` : le manifeste dit ce que le site sert maintenant, une réponse
  // gardée en cache dirait ce qu'il servait.
  const res = await withTimeout(
    fetch(HASHES_PATH, { cache: "no-cache" }),
    HASHES_TIMEOUT_MS,
    HASHES_PATH,
  );
  if (!res.ok) throw new Error(`Manifeste indisponible (${res.status})`);
  return ((await res.json())?.files ?? {}) as Record<string, string>;
}

/**
 * Charge les empreintes du site. Une fois suffit pour lire et télécharger,
 * mais pas pour vérifier : une app native vit des jours en arrière-plan, et
 * la resynchronisation au retour du réseau doit voir ce que le site sert à cet
 * instant, pas ce qu'il servait au lancement. `force` la lui redemande.
 *
 * Silencieux en cas d'échec (hors ligne, site injoignable) : sans elles, les
 * copies locales sont servies telles quelles, comme avant, plutôt qu'un texte
 * refusé. Un échec n'efface pas non plus les empreintes déjà connues.
 */
function loadRemoteHashes(force = false): Promise<void> {
  if (force) remoteHashesLoading = null;
  if (!remoteHashesLoading) {
    remoteHashesLoading = fetchRemoteHashes()
      .then((hashes) => {
        remoteHashes = hashes;
      })
      .catch(() => {
        remoteHashesLoading = null;
      });
  }
  return remoteHashesLoading;
}

/**
 * Copie locale encore bonne à servir : au format courant, et telle que le site
 * la sert aujourd'hui quand on sait le dire. Une copie d'avant les empreintes
 * (`hash` absent) passe pour bonne : c'est la synchronisation qui la vérifie,
 * une lecture ne doit pas attendre le réseau pour ouvrir un texte.
 */
export function isDownloadCurrent(webPath: string): boolean {
  const file = downloadManifest.value.files[webPath];
  if (file?.version !== TEXTS_VERSION) return false;
  const attendu = remoteHashes?.[webPath];
  if (!attendu || !file.hash) return true;
  return file.hash === attendu;
}

/**
 * Empreinte d'un contenu, dans le format du manifeste du site (les fichiers
 * sont en UTF-8 sans BOM : les octets encodés ici sont les siens). Null là où
 * Web Crypto manque (contexte non sécurisé) : on ne conclut alors rien, ni
 * « à jour » ni « périmé », plutôt que de trancher à pile ou face.
 */
async function hashOf(contenu: string): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(contenu));
  return [...new Uint8Array(digest)]
    .map((octet) => octet.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 12);
}

/**
 * Les textes gardés sur l'appareil qui ne sont plus ceux du site, à
 * retélécharger.
 *
 * Les copies d'avant les empreintes sont hachées une fois, ici, plutôt que
 * retéléchargées d'office : la plupart n'ont pas changé, et le Talmud entier
 * pèse une trentaine de mégaoctets qu'il serait malvenu de reprendre sur un
 * forfait mobile pour rien. Celles qui se révèlent identiques adoptent
 * l'empreinte du site, et la question ne se repose plus.
 *
 * Renvoie une liste vide quand le site est injoignable : on ne décide de rien
 * sans savoir.
 */
export async function outdatedDownloads(): Promise<string[]> {
  await ensureManifestLoaded();
  // Rien sur l'appareil : rien à comparer, et surtout pas de manifeste à aller
  // chercher. C'est le cas de tout visiteur du site, qui n'a rien demandé.
  if (Object.keys(downloadManifest.value.files).length === 0) return [];
  await loadRemoteHashes(true);
  if (!remoteHashes) return [];

  const perimes: string[] = [];
  const adoptees: Record<string, string> = {};
  for (const [webPath, file] of Object.entries(downloadManifest.value.files)) {
    const attendu = remoteHashes[webPath];
    if (!attendu) continue; // Fichier que le site ne sert plus, ou pas encore.
    if (file.version !== TEXTS_VERSION) {
      perimes.push(webPath);
    } else if (file.hash) {
      if (file.hash !== attendu) perimes.push(webPath);
    } else {
      const local = await readLocalCopy(webPath);
      const contenu = local ? await local.text().catch(() => null) : null;
      if (contenu === null) {
        // L'index annonce une copie que l'appareil n'a plus, ou ne sait plus
        // lire : elle est à reprendre, comme une copie périmée.
        perimes.push(webPath);
        continue;
      }
      const empreinte = await hashOf(contenu);
      // Empreinte impossible à calculer : on laisse la copie telle quelle,
      // sans rien inscrire. La question se reposera, elle ne se perdra pas.
      if (empreinte === null) continue;
      if (empreinte === attendu) adoptees[webPath] = attendu;
      else perimes.push(webPath);
    }
  }

  if (Object.keys(adoptees).length > 0) {
    const files = { ...downloadManifest.value.files };
    for (const [webPath, hash] of Object.entries(adoptees)) {
      files[webPath] = { ...files[webPath], hash };
    }
    downloadManifest.value = { files };
    await saveManifest();
  }
  return perimes;
}

async function webCache(): Promise<Cache | null> {
  // Absente en contexte non sécurisé ou environnement de test.
  if (typeof caches === "undefined") return null;
  return caches.open(WEB_CACHE_NAME);
}

/**
 * Réponse pour un fichier de texte : copie locale d'abord, réseau sinon.
 * Renvoie une `Response` pour que l'appelant garde la même gestion
 * ok/status qu'avec un `fetch` direct.
 */
/** Copie locale téléchargée (disque natif / Cache API), null si illisible. */
async function readLocalCopy(webPath: string): Promise<Response | null> {
  try {
    if (isNative) return await readTextFile(webPath);
    const cache = await webCache();
    return (await cache?.match(webPath)) ?? null;
  } catch {
    return null;
  }
}

/** Copie embarquée dans le binaire natif, null si le fichier n'y est pas. */
async function readBundledCopy(webPath: string): Promise<Response | null> {
  try {
    const res = await fetch(webPath);
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

/** Empreintes des copies embarquées, calculées une fois par lancement. */
const bundledHashes = new Map<string, Promise<string | null>>();

/** Les vérifications en cours : une seule par texte, même ouvert deux fois. */
const revalidating = new Set<string>();

/**
 * Le site sert-il une autre version que la copie embarquée ? Alors on la
 * télécharge, pour la prochaine ouverture (voir BUNDLED_REVALIDATED).
 *
 * Tâche de fond, et silencieuse : injoignable, le site ne décide de rien, et
 * la copie embarquée reste ce qu'on lit. Ce qui arrive est vérifié à
 * l'empreinte par downloadFile : un portail captif qui répond par sa page de
 * connexion laisse une copie « périmée », que la lecture ne sert jamais.
 */
async function revalidateBundled(webPath: string, bundledText: Promise<string>): Promise<void> {
  if (revalidating.has(webPath)) return;
  revalidating.add(webPath);
  try {
    await loadRemoteHashes();
    const attendue = remoteHashes?.[webPath];
    if (!attendue) return;
    if (!bundledHashes.has(webPath)) {
      bundledHashes.set(
        webPath,
        bundledText.then(hashOf).catch(() => null),
      );
    }
    const embarquee = await bundledHashes.get(webPath);
    if (embarquee === null || embarquee === attendue) return;
    if (isDownloaded(webPath) && isDownloadCurrent(webPath)) return;
    // Personne n'a rien demandé : pas de dialogue de permission pour cela.
    if (!(await backgroundDownloadAllowed())) return;
    await downloadFile(webPath);
  } catch (error) {
    console.warn(`Vérification de ${webPath} impossible:`, error);
  } finally {
    revalidating.delete(webPath);
  }
}

/** An older copy, even in an older format (degraded but readable), beats an error. */
async function staleCopy(webPath: string): Promise<Response | null> {
  return isDownloaded(webPath) ? await readLocalCopy(webPath) : null;
}

/**
 * What comes with a text (the translation of a commentary), when the text can
 * do without. With the text on the device and not this, the network has as
 * long as it has to beat an older copy: past it, the text is read alone.
 */
export async function fetchCompanionResponse(webPath: string, of: string): Promise<Response> {
  await ensureManifestLoaded();
  const asked = fetchTextResponse(webPath);
  return isDownloaded(of) && !isDownloaded(webPath)
    ? withTimeout(asked, PATIENCE_WITH_A_COPY_MS, webPath)
    : asked;
}

export async function fetchTextResponse(webPath: string): Promise<Response> {
  await ensureManifestLoaded();

  // Copie locale à jour : on la sert directement. Une copie d'une version
  // antérieure (format différent) ne sert que de secours hors ligne.
  if (isDownloaded(webPath) && isDownloadCurrent(webPath)) {
    const local = await readLocalCopy(webPath);
    if (local) return local;
  }

  if (isNative) {
    // Les petits fichiers et le Sidour voyagent dans le binaire : on tente
    // d'abord l'asset local, puis le site. Le Sidour se vérifie ensuite
    // auprès du site, sans faire attendre la lecture.
    const bundled = await readBundledCopy(webPath);
    if (bundled) {
      if (BUNDLED_REVALIDATED.has(webPath)) {
        void revalidateBundled(webPath, bundled.clone().text());
      }
      return bundled;
    }
  }

  // An older copy is only read when the network does not do better in time:
  // refused, silent, or dragging.
  const online = fetchFromSite(webPath);
  if (!isDownloaded(webPath)) return online;
  try {
    const res = await withTimeout(online, PATIENCE_WITH_A_COPY_MS, webPath);
    return res.ok ? res : ((await staleCopy(webPath)) ?? res);
  } catch {
    // The copy may be gone from the disk: what the site says then stands.
    return (await staleCopy(webPath)) ?? online;
  }
}

/** The text as the site serves it now. */
async function fetchFromSite(webPath: string): Promise<Response> {
  if (isNative) {
    // HTTP natif (pas la fetch de la webview) : l'origine de l'app
    // (https://localhost) n'est pas autorisée par CORS sur le site, une
    // fetch JS serait bloquée alors que l'appareil est bien en ligne.
    const res = await httpGetText(
      versionedUrl(remoteUrl(webPath), remoteHashes?.[webPath]),
      TEXT_TIMEOUT_MS,
    );
    const body = typeof res.data === "string" ? res.data : JSON.stringify(res.data);
    return new Response(body, {
      status: res.status,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Le site sert /texts/** avec sept jours de cache : sans l'empreinte dans
  // l'URL, un texte corrigé restait faux une semaine chez tout lecteur web.
  // Le manifeste (no-cache, 12 Ko) se charge une fois par session.
  if (!remoteHashes) {
    await withTimeout(loadRemoteHashes(), HASHES_PATIENCE_MS, HASHES_PATH).catch(() => {});
  }
  return fetch(versionedUrl(webPath, remoteHashes?.[webPath]));
}

/**
 * What arrived is the text the site publishes?
 *
 * A captive portal (hotel, train) answers 200 with its sign-in page, and a
 * file missing from the site answers with the shell of the app, 200 too: kept,
 * the book passed for readable offline, and reading failed the day it was
 * needed. So a text must read as JSON, and carry the fingerprint the site
 * announces for it.
 *
 * Returns the fingerprint to write in the index. Without Web Crypto nothing
 * can be checked: the site's is written then, or the file would never be
 * compared again and its corrections would never reach it.
 */
async function checkedHash(webPath: string, text: string | null): Promise<string | undefined> {
  if (text === null || (webPath.endsWith(".json") && !isJson(text))) {
    throw new Error(`Téléchargement illisible : ${webPath}`);
  }
  const received = await hashOf(text);
  if (received === null) return remoteHashes?.[webPath];
  if (remoteHashes?.[webPath] && remoteHashes[webPath] !== received) {
    // The fingerprints are those of the launch, days ago perhaps: the site
    // may have been published since. Asked again before refusing.
    await loadRemoteHashes(true);
    if (remoteHashes[webPath] && remoteHashes[webPath] !== received) {
      throw new Error(`Téléchargement inattendu : ${webPath}`);
    }
  }
  return received;
}

/**
 * Télécharge un fichier et l'enregistre localement (natif : disque, web :
 * Cache API). The previous copy stays readable until the new one has been
 * checked, and stays for good when it is refused.
 */
export async function downloadFile(webPath: string): Promise<void> {
  const removalsAtStart = removals.get(webPath) ?? 0;
  const removed = () => (removals.get(webPath) ?? 0) !== removalsAtStart;
  await ensureManifestLoaded();
  // L'empreinte sert deux fois : dans l'URL, pour qu'aucun cache HTTP ne
  // rende l'ancien fichier, et dans l'index, pour reconnaître plus tard que
  // le site en sert un autre.
  await loadRemoteHashes();
  const url = versionedUrl(remoteUrl(webPath), remoteHashes?.[webPath]);
  let size: number;
  let hash: string | undefined;

  if (isNative) {
    const file = await receiveTextFile(webPath, url);
    try {
      hash = await checkedHash(webPath, file.text);
      size = file.size;
      if (removed()) return await file.drop();
      await file.keep();
    } catch (error) {
      await file.drop();
      throw error;
    }
  } else {
    const cache = await webCache();
    if (!cache) throw new Error("Cache Storage indisponible dans ce navigateur");
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Téléchargement échoué (${res.status})`);
    const text = await res.clone().text();
    hash = await checkedHash(webPath, text);
    size = new TextEncoder().encode(text).length;
    if (removed()) return;
    await cache.put(webPath, res);
  }

  // Retiré pendant le téléchargement (la mise à jour de fond reprend un livre
  // que l'on supprime au même moment) : la suppression est la dernière
  // volonté, la copie qui vient d'arriver s'en va et n'est pas inscrite.
  // Sans cela, le livre réapparaissait comme téléchargé.
  if (removed()) {
    await discardLocalCopy(webPath);
    return;
  }

  downloadManifest.value = {
    files: {
      ...downloadManifest.value.files,
      [webPath]: { size, downloadedAt: new Date().toISOString(), version: TEXTS_VERSION, hash },
    },
  };
  await saveArrival();
}

/**
 * Suppressions demandées, par chemin : un téléchargement en cours les compare
 * à son départ pour savoir qu'il a été désavoué entre-temps.
 */
const removals = new Map<string, number>();

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** Supprime la copie locale d'un fichier. */
export async function removeFile(webPath: string): Promise<void> {
  removals.set(webPath, (removals.get(webPath) ?? 0) + 1);
  await ensureManifestLoaded();
  await discardLocalCopy(webPath);

  const files = { ...downloadManifest.value.files };
  delete files[webPath];
  downloadManifest.value = { files };
  await saveManifest();
}

async function discardLocalCopy(webPath: string): Promise<void> {
  if (isNative) {
    await deleteTextFile(webPath);
  } else {
    const cache = await webCache();
    await cache?.delete(webPath);
  }
}
