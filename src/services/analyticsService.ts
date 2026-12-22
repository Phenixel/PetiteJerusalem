import type { BeforeSendFn, PostHog, Properties } from "posthog-js";
import { watch } from "vue";
import { appPlatform, isNativeApp } from "../config/platform";
import { isDegradedRendering } from "../composables/useDevicePerf";
import { getConsentChoice, onConsentChange } from "../composables/useConsent";
import { resolveUserType } from "../config/analyticsAudience";
import { isIgnoredException } from "../config/ignoredExceptions";
import { i18n } from "../i18n";
import { redactSecrets } from "./secretLinks";
import type { User } from "../models/models";

/**
 * Suivi produit et traque d'erreurs via PostHog (instance EU).
 *
 * - Chargé uniquement sur les surfaces de production (voir isTrackedSurface),
 *   par import dynamique : le SDK ne rentre pas dans le bundle initial et ne
 *   bloque jamais le démarrage (même schéma que Firebase Analytics dans
 *   firebase.ts).
 * - La clé du projet est publique (elle part dans le bundle, comme la config
 *   Firebase) : ce n'est pas un secret.
 * - Tant que PostHog n'est pas chargé (dev, adblock, échec réseau), aucun
 *   appel ne doit jamais casser l'app : les événements métier attendent dans
 *   une file bornée (voir QUEUE_LIMIT) et partent au chargement, ou ne
 *   partent jamais.
 */

// Public key of the PostHog project (project settings, Project API key).
const POSTHOG_KEY = "phc_qV5GtjgB46gGmPGpXq8edRXRK94jmgGkiNLdFA6tyRSW";
/**
 * PostHog's managed reverse proxy, on our own domain: many ad blockers drop
 * every request to `*.posthog.com`, even from someone who accepted the
 * audience measurement. It serves the events, the flags and the scripts the
 * SDK loads on demand (session replay, web vitals...). The DNS record and how
 * to check it are in docs/tracking-plan.md ("The proxy").
 */
export const POSTHOG_HOST = "https://e.petite-jerusalem.fr";
/** PostHog's own interface: the SDK can no longer guess it from the host. */
export const POSTHOG_UI_HOST = "https://eu.posthog.com";

/**
 * Hôtes web considérés comme de la production. Tout le reste (localhost,
 * `npm run preview` sur :4173, canaux de preview Firebase en
 * `petite-jerusalem-dev--pr*.web.app`) envoyait ses événements dans le même
 * projet et faussait les stats : sur 14 jours, la preview d'une seule PR
 * pesait 184 événements, 4e hôte en volume.
 */
const PRODUCTION_HOSTS = ["petite-jerusalem.fr", "www.petite-jerusalem.fr"];

/**
 * Porte de sortie manuelle : `localStorage.setItem('ph_debug', '1')` force le
 * chargement de PostHog n'importe où (dev, preview), pour vérifier une
 * instrumentation avant de la déployer. Les événements partent alors avec
 * `env: 'preview'`, ce qui permet de les exclure de toutes les analyses.
 */
const DEBUG_STORAGE_KEY = "ph_debug";

function isDebugOverride(): boolean {
  try {
    return localStorage.getItem(DEBUG_STORAGE_KEY) === "1";
  } catch {
    // Stockage indisponible (mode restreint) : pas de débogage forcé.
    return false;
  }
}

/**
 * Vraie surface de production : le site public, ou l'app native.
 *
 * L'app ne peut pas être reconnue à son hôte : la webview Capacitor sert le
 * bundle depuis `https://localhost` (c'est `stampPlatform` qui réécrit ensuite
 * le `$host` des événements en `app.android` / `app.ios`). Le seul signal
 * fiable au moment de l'init est donc `isNativeApp`.
 */
function isProductionSurface(): boolean {
  // Le build de staging (app « PJ Staging » et son site) n'est jamais de la
  // production, même installé comme une vraie app (docs/staging.md).
  if (__PJ_ENV__.name !== "production") return false;
  return isNativeApp || PRODUCTION_HOSTS.includes(window.location.hostname);
}

function isTrackedSurface(): boolean {
  if (isDebugOverride()) return true;
  // `npm run dev` : jamais de suivi automatique, même sur un hôte de prod.
  if (!import.meta.env.PROD) return false;
  return isProductionSurface();
}

/** Super propriétés (A2) : contexte de release attaché à chaque événement. */
const APP_ENV = isProductionSurface()
  ? "production"
  : __PJ_ENV__.name === "staging"
    ? "staging"
    : "preview";
const APP_VERSION = __APP_VERSION__;

/**
 * Coût réel du session replay dans l'app : plutôt que de le couper sur une
 * intuition, on mesure. Chaque appareil natif tire une fois pour toutes sa
 * cohorte (replay actif ou non, tirage gardé sur l'appareil), et tous ses
 * événements la portent (`replay_cohort`) : les Web Vitals (INP surtout) se
 * comparent alors entre les deux moitiés dans PostHog. Sur le web, pas de
 * tirage (`web`) : le replay y reste soumis au seul rendu dégradé. Une fois
 * le verdict rendu, ce tirage disparaît : replay partout, ou nulle part.
 */
const REPLAY_COHORT_KEY = "pj_replay_cohort";

function replayCohort(): "web" | "on" | "off" {
  if (!isNativeApp) return "web";
  try {
    const stored = localStorage.getItem(REPLAY_COHORT_KEY);
    if (stored === "on" || stored === "off") return stored;
    const drawn = Math.random() < 0.5 ? "on" : "off";
    localStorage.setItem(REPLAY_COHORT_KEY, drawn);
    return drawn;
  } catch {
    return "on";
  }
}

const REPLAY_COHORT = replayCohort();

/**
 * What the session replay masks beyond the inputs: the text of every element
 * marked `data-ph-mask` in a template, and of what it contains. The clicks
 * there leave without their text either (`withoutMaskedText`).
 */
export const REPLAY_MASK_SELECTOR = "[data-ph-mask], [data-ph-mask] *";

/** `$elements_chain`: `button:nth-child="1"text="..."`, the target then its ancestors. */
const CHAIN_TEXT = /\b(text|attr__(?:aria-label|title|alt))="(?:\\"|[^"])*"/g;

/**
 * The automatic clicks carry the text of what was touched: a person's name on
 * their card. Under a `data-ph-mask`, they say what was touched, not its text.
 */
export function withoutMaskedText(bag: Properties): void {
  const chain: unknown = bag.$elements_chain;
  if (typeof chain !== "string" || !chain.includes("attr__data-ph-mask")) return;
  delete bag.$el_text;
  bag.$elements_chain = chain.replace(CHAIN_TEXT, '$1=""');
}

const SUPER_PROPERTIES = {
  env: APP_ENV,
  app_platform: appPlatform,
  app_version: APP_VERSION,
  replay_cohort: REPLAY_COHORT,
} as const;

/**
 * In the app, the Capacitor webview serves the bundle from `localhost`: events
 * arrive with the same URL as real local web traffic, and `$lib` is "web" (it
 * really is posthog-js running). The origin is therefore rewritten as
 * `app://android` / `app://ios` so the app can be told apart at a glance in
 * PostHog, without touching the path (per-page insights stay comparable
 * between the site and the app).
 *
 * The scheme differs from one platform to the other: Android serves from
 * `https://localhost`, iOS from `capacitor://localhost` (and Capacitor 2
 * served from `ionic://localhost`). Expecting only `http`/`https` left every
 * address of the iOS app as `capacitor://localhost/...`, outside the per-page
 * analyses of the Android app and the site. Any scheme is therefore accepted,
 * the `localhost` host being enough to recognize the webview (see
 * `analyticsNativeUrls.test.ts`).
 */
const NATIVE_ORIGIN = /^[a-z][a-z\d+.-]*:\/\/localhost(?::\d+)?/i;
const APP_ORIGIN = `app://${appPlatform}`;
const APP_HOST = `app.${appPlatform}`;
const URL_KEYS = ["$current_url", "$referrer", "$initial_current_url", "$initial_referrer"];
const HOST_KEYS = ["$host", "$initial_host", "$referring_domain", "$initial_referring_domain"];

function rewriteNativeUrls(bag: Properties | undefined): void {
  if (!bag) return;
  for (const key of URL_KEYS) {
    if (typeof bag[key] === "string") bag[key] = bag[key].replace(NATIVE_ORIGIN, APP_ORIGIN);
  }
  for (const key of HOST_KEYS) {
    if (typeof bag[key] === "string" && bag[key].startsWith("localhost")) bag[key] = APP_HOST;
  }
}

/**
 * Estampille chaque événement avec le contexte de release (env, plateforme,
 * version) et l'état de la session.
 *
 * Double ceinture avec le `posthog.register()` de load() : les super
 * propriétés ne couvrent ni le `$pageview` initial (capturé pendant `init()`,
 * donc avant que la ligne suivante ne s'exécute), ni les événements qui
 * suivent un `reset()` de déconnexion, qui vide la persistance. `before_send`
 * s'applique à tout, y compris aux `$exception` d'Error tracking. Les deux
 * écrivent les mêmes valeurs : aucun conflit possible.
 */
/**
 * Le backoffice admin et le studio auteurs sont des outils internes : leurs
 * événements pollueraient les stats produit (funnels, pageviews, replays).
 */
const INTERNAL_PATHS = /^\/(admin|studio)(\/|$)/;

function onInternalPage(): boolean {
  return INTERNAL_PATHS.test(window.location.pathname);
}

/**
 * Resolves once the visitor is on a page of the product. Nothing of the
 * internal pages is measured, so the SDK does not start there: at its start
 * it records the address in its persistence (`$initial_person_info`, the
 * session's entry address), then repeats it in the requests `before_send`
 * does not see, such as the feature flags. A studio address is a secret.
 */
async function publicPage(): Promise<void> {
  if (!onInternalPage()) return;
  const { default: router } = await import("../router");
  await new Promise<void>((resolve) => {
    const stop = router.afterEach(() => {
      if (onInternalPage()) return;
      stop();
      resolve();
    });
    if (!onInternalPage()) {
      stop();
      resolve();
    }
  });
}

/** Messages portés par un événement $exception (un par exception chaînée). */
function exceptionValues(bag: Properties | undefined): unknown[] {
  const list = bag?.$exception_list;
  return Array.isArray(list) ? list.map((item: { value?: unknown }) => item?.value) : [];
}

/**
 * Les paramètres d'adresse qui portent une donnée personnelle. L'invitation à
 * créer un compte ouvrait `/login?email=<l'adresse de l'invité>` : le
 * `$pageview` et chaque événement de la page l'emportaient dans
 * `$current_url`. L'adresse passe désormais par l'état de la navigation (voir
 * SignupPromptModal) ; ce filtre retire en plus le paramètre de toute URL
 * envoyée, site comme app, pour les liens anciens ou venus d'ailleurs.
 */
const PERSONAL_PARAMS = ["email"];
/**
 * Toutes les propriétés où posthog-js recopie une adresse. Celles de la
 * session (`$session_entry_*`) suivent chaque événement jusqu'à la fin de la
 * session, même émis depuis une autre page : une session ouverte sur un
 * ancien lien `/login?email=…` y gardait l'adresse.
 */
const PERSONAL_URL_KEYS = [...URL_KEYS, "$session_entry_url", "$session_entry_referrer"];

export function withoutPersonalParams(url: string): string {
  if (!PERSONAL_PARAMS.some((param) => url.includes(`${param}=`))) return url;
  try {
    const parsed = new URL(url);
    for (const param of PERSONAL_PARAMS) parsed.searchParams.delete(param);
    return parsed.toString();
  } catch {
    return url;
  }
}

function stripPersonalParams(bag: Properties | undefined): void {
  if (!bag) return;
  for (const key of PERSONAL_URL_KEYS) {
    if (typeof bag[key] === "string") bag[key] = withoutPersonalParams(bag[key]);
  }
}

const stampPlatform: BeforeSendFn = (event) => {
  if (!event) return event;
  if (onInternalPage()) return null;
  // Bruit connu et inactionnable (voir config/ignoredExceptions) : écarté ici
  // plutôt que supprimé côté PostHog, pour que la règle soit versionnée.
  if (event.event === "$exception" && isIgnoredException(exceptionValues(event.properties))) {
    return null;
  }
  Object.assign(event.properties, SUPER_PROPERTIES);
  // Segmentation anonyme/connecté et par langue sur tous les événements, y
  // compris les $pageview automatiques (mêmes raisons que app_platform).
  event.properties.is_logged_in = isLoggedIn;
  event.properties.locale = i18n.global.locale.value;
  withoutMaskedText(event.properties);
  stripPersonalParams(event.properties);
  stripPersonalParams(event.$set);
  stripPersonalParams(event.$set_once);
  // The studio links, wherever posthog-js copied an address: the entry page
  // of the session, the previous page, the referrer, the first page of a
  // profile, a clicked link, an error message.
  event.properties = redactSecrets(event.properties);
  if (event.$set) event.$set = redactSecrets(event.$set);
  if (event.$set_once) event.$set_once = redactSecrets(event.$set_once);
  if (isNativeApp) {
    rewriteNativeUrls(event.properties);
    rewriteNativeUrls(event.$set);
    rewriteNativeUrls(event.$set_once);
  }
  return event;
};

/**
 * A browser that opened a studio link before this version still holds its
 * address in the SDK's storage, which the requests outside `before_send`
 * repeat (feature flags). It is cleaned as soon as the SDK starts.
 */
const STORED_ADDRESS_KEYS = [
  "$initial_person_info",
  "$initial_referrer_info",
  "$client_session_props",
];

function cleanStoredAddresses(posthog: PostHog): void {
  for (const key of STORED_ADDRESS_KEYS) {
    const stored: unknown = posthog.get_property?.(key);
    const clean = redactSecrets(stored);
    if (clean !== stored) posthog.register({ [key]: clean });
  }
}

// Tenu à jour par l'abonnement auth de load() ; false tant que Firebase n'a
// pas restauré la session (les tout premiers événements d'un utilisateur
// connecté peuvent donc partir en anonyme, c'est assumé).
let isLoggedIn = false;

/**
 * Le chargement de PostHog est asynchrone (consentement, import du SDK) :
 * les tout premiers événements (`home_viewed`, le début de l'introduction)
 * partaient dans le vide. Ils attendent ici, avec leur heure, et sont rejoués
 * une fois le SDK prêt. Bornée : sans consentement, la file ne grossit pas
 * indéfiniment, les plus anciens cèdent la place.
 */
const QUEUE_LIMIT = 50;

interface QueuedEvent {
  event: string;
  properties?: Record<string, unknown>;
  timestamp: Date;
}

class AnalyticsService {
  private posthog: PostHog | null = null;
  private queue: QueuedEvent[] = [];
  private loading = false;

  /**
   * ePrivacy/RGPD : rien ne se charge tant que l'utilisateur n'a pas accepté
   * la mesure d'audience (bannière ConsentBanner). Un refus après coup coupe
   * la capture ; un nouvel accord la réactive.
   */
  init(): void {
    if (!POSTHOG_KEY || !isTrackedSurface()) return;
    if (getConsentChoice() === "granted") {
      void this.load();
    }
    onConsentChange((choice) => {
      if (choice === "granted") {
        if (this.posthog) {
          this.posthog.opt_in_capturing();
        } else {
          void this.load();
        }
      } else {
        // Refus : ce qui attendait ne partira pas.
        this.queue = [];
        this.posthog?.opt_out_capturing();
      }
    });
  }

  private async load(): Promise<void> {
    // The wait for a public page can be long: one load at a time.
    if (this.loading) return;
    this.loading = true;
    try {
      await publicPage();
      // Refused while waiting: nothing loads.
      if (getConsentChoice() !== "granted") return;
      const { default: posthog } = await import("posthog-js");
      posthog.init(POSTHOG_KEY, {
        api_host: POSTHOG_HOST,
        ui_host: POSTHOG_UI_HOST,
        // Active les comportements par défaut récents du SDK, dont la capture
        // automatique des pageviews SPA au changement d'historique (vue-router).
        defaults: "2026-05-30",
        // Pas de profil serveur pour les visiteurs anonymes : moins de données
        // personnelles stockées, et un coût par événement plus bas.
        person_profiles: "identified_only",
        // Erreurs JS non attrapées + promesses rejetées → produit Error tracking.
        capture_exceptions: true,
        // Core Web Vitals (LCP, INP, CLS, FCP) → onglet Web vitals de Web
        // analytics : mesure terrain des performances réelles, page par page.
        capture_performance: { web_vitals: true },
        // Clics morts ($dead_click) : un appui qui ne change rien à l'écran.
        // Ils montrent ce qu'on prend pour une commande et qui n'en est pas
        // une, ou une commande qui ne répond pas (voir
        // docs/audit-usage-posthog-2026-10.md, 5.8). Les corps de texte de la
        // lecture en sont exclus (`ph-no-deadclick`) : on y appuie sans rien
        // demander.
        capture_dead_clicks: true,
        // Session replay : les saisies sont masquées par défaut, on ne relâche
        // pas ce masquage (mots de passe, emails...). What is displayed and
        // private is masked too, wherever the template says so with
        // `data-ph-mask`: the messages written to the team, the account's
        // email, the whole back office. The selector names the descendants
        // as well: the recorder tests the element that holds each text.
        session_recording: {
          maskAllInputs: true,
          maskTextSelector: REPLAY_MASK_SELECTOR,
        },
        // L'enregistrement replay (rrweb) sérialise le DOM en continu : c'est
        // le seul poste du tracking qui coûte du CPU pendant toute la visite.
        // On l'épargne aux machines en rendu dégradé (peu de cœurs/RAM, rendu
        // logiciel, FPS mesuré mauvais, verdict persisté en localStorage) ;
        // leurs événements produit, Error tracking et Web Vitals restent actifs.
        // Dans l'app, la moitié des appareils enregistre (voir replayCohort).
        disable_session_recording: REPLAY_COHORT === "off" || isDegradedRendering.value,
        // Dans la webview Capacitor, les cookies sur https://localhost sont
        // fragiles : localStorage est le stockage fiable.
        persistence: isNativeApp ? "localStorage" : "localStorage+cookie",
        // Plateforme + URL lisible sur chaque événement (voir stampPlatform).
        before_send: stampPlatform,
      });
      // MÊME TICK que init(), impérativement : pas de useEffect, pas de
      // callback async, pas d'await entre les deux. Un register() différé
      // laisse partir les premiers événements sans les propriétés (écarts déjà
      // mesurés de 47 ms à 30 s, et des sessions courtes entièrement non
      // taguées). `stampPlatform` rattrape le reste, voir son commentaire.
      posthog.register(SUPER_PROPERTIES);
      cleanStoredAddresses(posthog);
      this.posthog = posthog;
      // On ne charge qu'après un accord. Un refus d'une session précédente
      // reste pourtant gardé par posthog-js (opt_out_capturing persiste) :
      // sans ceci, accepter de nouveau après avoir relancé l'app ne
      // rétablissait jamais la capture.
      if (posthog.has_opted_out_capturing()) posthog.opt_in_capturing();

      // Dégradation détectée APRÈS le chargement (sonde FPS de useDevicePerf) :
      // on arrête l'enregistrement en cours de session. Le verdict étant
      // persisté, les visites suivantes ne démarreront plus le replay du tout.
      watch(isDegradedRendering, (degraded) => {
        if (degraded) this.posthog?.stopSessionRecording();
      });

      // Rattache les événements au compte dès qu'une session existe (connexion
      // ou session restaurée au démarrage). Import dynamique pour ne pas tirer
      // Firebase dans le chemin de chargement de PostHog.
      const { authService } = await import("./authService");
      authService.onAuthChanged((user) => {
        isLoggedIn = user != null;
        // Avant le premier verdict de Firebase, onAuthChanged rejoue le
        // dernier compte connu : une session peut-être expirée, à ne pas
        // rattacher. L'identification attend le verdict, qui rappelle ici.
        if (user && authService.isAuthResolved()) this.identify(user);
      });
      this.flushQueue();
    } catch {
      // PostHog bloqué (adblock...) : sans impact sur l'app.
    } finally {
      this.loading = false;
    }
  }

  /** Rejoue, dans l'ordre et à leur heure, les événements capturés avant le chargement. */
  private flushQueue(): void {
    const pending = this.queue;
    this.queue = [];
    for (const { event, properties, timestamp } of pending) {
      this.posthog?.capture(event, properties, { timestamp });
    }
  }

  /** Événement métier nommé. Convention : snake_case, verbe au passé. */
  capture(event: string, properties?: Record<string, unknown>): void {
    // Queued on an internal page, an event would leave later from a public one.
    if (onInternalPage()) return;
    if (this.posthog) {
      this.posthog.capture(event, properties);
      return;
    }
    // Refus explicite : rien ne se garde pour plus tard. La file ne sert
    // qu'en attendant une réponse ou le chargement du SDK ; sans cette
    // garde, un accord donné ensuite envoyait ce qui avait été capturé
    // pendant le refus.
    if (getConsentChoice() === "denied") return;
    if (this.queue.length >= QUEUE_LIMIT) this.queue.shift();
    this.queue.push({ event, properties, timestamp: new Date() });
  }

  /**
   * Erreur attrapée dans un catch mais qu'on veut voir dans Error tracking
   * (échec de connexion Google, échec de réservation...). Le contexte passé en
   * propriétés permet de trier sans avoir les logs de l'appareil.
   */
  captureException(error: unknown, properties?: Record<string, unknown>): void {
    this.posthog?.captureException(error, properties);
  }

  /** À la connexion : rattache les événements au compte (id Firebase). */
  identify(user: User): void {
    if (!this.posthog) return;
    this.posthog.identify(user.id, { email: user.email, name: user.name });
    // Segmentation interne / testeur / vrai utilisateur (voir la liste dans
    // config/analyticsAudience.ts). Posée à chaque identification, pas
    // seulement à la création du profil : une liste éditée doit se propager
    // aux comptes déjà connus dès leur prochaine session.
    void resolveUserType(user.email).then((user_type) =>
      this.posthog?.setPersonProperties({ user_type }),
    );
  }

  /**
   * À la déconnexion explicite uniquement (pas au simple démarrage sans
   * session) : repart sur un visiteur anonyme neuf.
   */
  reset(): void {
    this.posthog?.reset();
  }
}

export const analyticsService = new AnalyticsService();
