import { computed, ref, shallowRef } from "vue";
import { isNativeApp } from "./useNativeApp";
import {
  dependsOnVersion,
  homeHighlights,
  homeOutcome,
  isOngoingIncident,
  type Announcement,
  type HomeOutcome,
} from "../services/announcements";
import { isUnconfirmed, readHomeMemory, writeHomeMemory } from "../services/announcementsMemory";
import { isOutdated } from "../services/appUpdateService";

/**
 * L'état partagé des informations de l'équipe : la liste, ce qui est nouveau
 * pour cet appareil, et ce que l'accueil met en avant.
 *
 * « Nouveau » se compte depuis la dernière visite de la liste, gardée sur
 * l'appareil : il n'y a pas besoin de compte pour savoir ce qu'on a déjà vu,
 * et un invité est prévenu comme un inscrit.
 */

const SEEN_KEY = "pj_announcements_seen";
/** La version de l'app installée lors de la dernière visite de la liste. */
const SEEN_VERSION_KEY = "pj_announcements_seen_version";
/** Les réponses de l'appareil aux sondages : { [id d'information]: choix }. */
const POLL_VOTES_KEY = "pj_poll_votes";
/** L'identifiant tiré au hasard sous lequel l'appareil vote. */
const POLL_VOTER_KEY = "pj_poll_voter";

function readSeen(): number | null {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    const value = raw === null ? NaN : Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function readSeenVersion(): string | null {
  try {
    return localStorage.getItem(SEEN_VERSION_KEY);
  } catch {
    return null;
  }
}

function readVotes(): Record<string, string[]> {
  try {
    const raw = JSON.parse(localStorage.getItem(POLL_VOTES_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw as Record<string, unknown>).filter(
        (entry): entry is [string, string[]] =>
          Array.isArray(entry[1]) && entry[1].every((c) => typeof c === "string"),
      ),
    );
  } catch {
    return {};
  }
}

/**
 * L'identifiant de vote de l'appareil, créé au premier vote. Sans stockage,
 * un identifiant neuf à chaque vote : le vote compte, il ne se remplace pas.
 */
function voterId(): string {
  const fresh = () =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  try {
    const known = localStorage.getItem(POLL_VOTER_KEY);
    if (known && /^[\w-]{8,64}$/.test(known)) return known;
    const id = fresh();
    localStorage.setItem(POLL_VOTER_KEY, id);
    return id;
  } catch {
    return fresh();
  }
}

const items = ref<Announcement[]>([]);
const status = ref<"idle" | "loading" | "ready" | "error">("idle");
const seenAt = ref<number | null>(readSeen());
const seenVersion = ref<string | null>(readSeenVersion());
/** Version de l'app installée (notes de version), nulle sur le site. */
const installed = ref<string | null>(null);
/** Ce que l'appareil a répondu aux sondages. */
const votes = ref<Record<string, string[]>>(readVotes());
const answered = computed(() => new Set(Object.keys(votes.value)));

let loading: Promise<void> | null = null;

async function readInstalledVersion(): Promise<string | null> {
  if (!isNativeApp) return null;
  try {
    const { App } = await import("@capacitor/app");
    return (await App.getInfo()).version;
  } catch {
    return null;
  }
}

let readingVersion: Promise<void> | null = null;

/** Reads the version installed, once: the home page is told as well. */
function learnVersion(): Promise<void> {
  if (!isNativeApp || installed.value !== null) return Promise.resolve();
  readingVersion ??= readInstalledVersion().then((version) => {
    readingVersion = null;
    installed.value = version;
    receiveHome({ version, versionKnown: true });
  });
  return readingVersion;
}

/**
 * Charge la liste (Firestore arrive avec, à la demande). `force` repart du
 * serveur, pour le tirer-pour-rafraîchir et le retour sur la page.
 */
function load(force = false): Promise<void> {
  if (loading) return loading;
  if (status.value === "loading") return Promise.resolve();
  if (status.value !== "ready") status.value = "loading";
  loading = (async () => {
    try {
      const [{ announcementService }] = await Promise.all([
        import("../services/announcementService"),
        learnVersion(),
      ]);
      if (force) announcementService.invalidate();
      const list = await announcementService.getAll();
      items.value = list;
      status.value = "ready";
      receiveAnswer(list);
    } catch (error) {
      console.warn("Informations indisponibles:", error);
      // Une liste déjà affichée le reste : hors ligne, mieux vaut l'ancienne.
      if (status.value !== "ready") status.value = "error";
    } finally {
      loading = null;
    }
  })();
  return loading;
}

let loadingHome: Promise<void> | null = null;

/** What the home page draws from. */
interface HomeState {
  items: readonly Announcement[];
  /** The version installed, null on the site. */
  version: string | null;
  /** False in the app until the phone has said which version it runs. */
  versionKnown: boolean;
}

/** What the device kept from the last answer (see announcementsMemory). */
const remembered = readHomeMemory();
/** Has the server ever answered this device? */
let answeredOnce = remembered !== null;
const home = shallowRef<HomeState>({
  items: remembered ?? [],
  version: null,
  versionKnown: !isNativeApp,
});

/**
 * Release notes and incidents already fixed by some version wait for the
 * version installed: shown before, they would come in at each launch and leave
 * a moment later.
 */
function showable({ items: all, versionKnown }: HomeState): Announcement[] {
  return all.filter((a) => versionKnown || !dependsOnVersion(a));
}

/**
 * The home page is on screen: what it shows of the announcements is settled.
 * A card that came in or left would move everything under it while it is
 * being read, so what the network brings waits (`waiting`) until the page is
 * left or the app is put aside. An ongoing incident does not wait: it may
 * explain what does not work just below. And a card that no longer tells the
 * truth keeps its place but says so (`homeOutcomes`).
 */
let onScreen = false;
let waiting: HomeState | null = null;
const homeOutcomes = shallowRef<ReadonlyMap<string, HomeOutcome>>(new Map());

function ongoingIncidents(state: HomeState): Set<string> {
  return new Set(
    showable(state)
      .filter((a) => isOngoingIncident(a, state.version))
      .map((a) => a.id),
  );
}

function bringsIncident(next: HomeState): boolean {
  const shown = ongoingIncidents(home.value);
  return [...ongoingIncidents(next)].some((id) => !shown.has(id));
}

function outcomesIn(next: HomeState): Map<string, HomeOutcome> {
  const fresh = new Map(next.items.map((a) => [a.id, a]));
  const outcomes = new Map<string, HomeOutcome>();
  for (const a of home.value.items) {
    const outcome = homeOutcome(a, fresh.get(a.id), next.version);
    if (outcome) outcomes.set(a.id, outcome);
  }
  return outcomes;
}

function showHome(next: HomeState): void {
  waiting = null;
  homeOutcomes.value = new Map();
  home.value = next;
}

function receiveHome(change: Partial<HomeState>): void {
  const next = { ...(waiting ?? home.value), ...change };
  if (onScreen && !document.hidden && !bringsIncident(next)) {
    waiting = next;
    homeOutcomes.value = outcomesIn(next);
  } else showHome(next);
}

/**
 * An answer to a request. One the server did not confirm teaches nothing to a
 * device that already had one: what is shown and remembered stays.
 */
function receiveAnswer(list: readonly Announcement[]): void {
  if (isUnconfirmed(list)) {
    if (!answeredOnce) receiveHome({ items: list });
    return;
  }
  answeredOnce = true;
  writeHomeMemory(list);
  receiveHome({ items: list });
}

function flushWaiting(): void {
  if (waiting) showHome(waiting);
}

function onHidden(): void {
  if (document.hidden) flushWaiting();
}

/** The home page appears or goes away (AnnouncementsBanner). */
function setHomeOnScreen(value: boolean): void {
  if (value === onScreen) return;
  onScreen = value;
  if (value) document.addEventListener("visibilitychange", onHidden);
  else {
    document.removeEventListener("visibilitychange", onHidden);
    flushWaiting();
  }
}

/**
 * Loads what the home page can show, without the whole list. A failure
 * keeps what is shown: the home page simply says nothing.
 */
function loadHome(): Promise<void> {
  if (loadingHome) return loadingHome;
  loadingHome = (async () => {
    try {
      const [{ announcementService }] = await Promise.all([
        import("../services/announcementService"),
        learnVersion(),
      ]);
      receiveAnswer(await announcementService.getHome());
    } catch (error) {
      console.warn("Informations indisponibles:", error);
    } finally {
      loadingHome = null;
    }
  })();
  return loadingHome;
}

/** How long the first display of the home page waits for the announcements. */
const HOME_GRACE_MS = 800;
/** And for the version installed: the phone answers in a few milliseconds. */
const VERSION_GRACE_MS = 300;
let graceGiven = false;

/**
 * Before the home page is drawn (see loadHomePage): the announcements are
 * asked for, and the first display gives them a short moment to arrive, so
 * that they are in the first frame. The app does not wait for the network when
 * it remembers what it showed last: its launch comes first, and offline the
 * answer would never come. It only waits for its own version, asked of the
 * phone at each launch and never remembered: an app just updated would go by
 * the version before.
 */
async function prepareHome(): Promise<void> {
  const request = loadHome();
  if (graceGiven) return;
  graceGiven = true;
  const [awaited, grace] =
    isNativeApp && remembered !== null
      ? [learnVersion(), VERSION_GRACE_MS]
      : [request, HOME_GRACE_MS];
  await Promise.race([awaited, new Promise<void>((resolve) => setTimeout(resolve, grace))]);
}

function saveSeen(time: number): void {
  if (seenAt.value !== null && time <= seenAt.value) return;
  seenAt.value = time;
  try {
    localStorage.setItem(SEEN_KEY, String(time));
  } catch {
    // Stockage indisponible : le compteur reviendra, rien de plus grave.
  }
}

/**
 * La liste a été vue : plus rien n'est nouveau jusqu'à la prochaine annonce,
 * ou jusqu'à l'installation d'une version dont la note attendait (voir
 * unreadAnnouncements).
 */
function markAllSeen(): void {
  saveSeen(items.value.reduce((max, a) => Math.max(max, a.publishedAt?.getTime() ?? 0), 0));
  if (installed.value) saveSeenVersion(installed.value);
}

function saveSeenVersion(version: string): void {
  if (version === seenVersion.value) return;
  seenVersion.value = version;
  try {
    localStorage.setItem(SEEN_VERSION_KEY, version);
  } catch {
    // Stockage indisponible : la note reviendra, rien de plus grave.
  }
}

/**
 * Une annonce ouverte seule (depuis une notification, l'accueil) : elle et
 * les plus anciennes ne sont plus nouvelles. Un seul repère par appareil,
 * c'est le prix de la simplicité ; les plus anciennes ont eu leur tour.
 *
 * Une note de version lue avec sa version installée avance aussi le repère
 * de version : la date seule ne suffit plus à l'éteindre (voir
 * unreadAnnouncements), elle resterait « Nouveau » jusqu'à la prochaine
 * visite de la liste. Lue avant l'installation, elle reviendra, comme une
 * note vue dans la liste.
 */
async function markSeenUpTo(a: Announcement): Promise<void> {
  if (a.publishedAt) saveSeen(a.publishedAt.getTime());
  // Ouverte depuis une notification, la page arrive avant la liste : la
  // version installée n'a pas encore été lue. Elle dit aussi si un incident
  // est corrigé sur l'appareil (voir fixedOnDevice).
  await learnVersion();
  if (a.kind !== "release" || !a.version) return;
  if (!installed.value || isOutdated(installed.value, a.version)) return;
  if (seenVersion.value && isOutdated(seenVersion.value, a.version)) saveSeenVersion(a.version);
}

/**
 * Vote à un sondage, ou change son vote : un seul vote par appareil, le
 * dernier compte. Retenu sur l'appareil une fois accepté par le serveur ; le
 * sondage quitte alors l'accueil.
 */
async function answerPoll(a: Announcement, choices: string[]): Promise<void> {
  const { submitPollVote } = await import("../services/announcementService");
  await submitPollVote(a.id, voterId(), choices);
  votes.value = { ...votes.value, [a.id]: choices };
  try {
    localStorage.setItem(POLL_VOTES_KEY, JSON.stringify(votes.value));
  } catch {
    // Stockage indisponible : le vote est compté, l'appareil l'oubliera.
  }
}

export function useAnnouncements() {
  const highlights = computed(() =>
    homeHighlights(
      showable(home.value),
      seenAt.value,
      home.value.version,
      Date.now(),
      seenVersion.value,
      answered.value,
    ),
  );
  return {
    items,
    status,
    seenAt,
    seenVersion,
    installed,
    votes,
    highlights,
    homeOutcomes,
    load,
    loadHome,
    prepareHome,
    setHomeOnScreen,
    markAllSeen,
    markSeenUpTo,
    answerPoll,
  };
}
