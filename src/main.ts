import "./assets/main.css";

import { createApp, watch } from "vue";
import App from "./App.vue";
import { isWarming } from "./components/pageParts";
import router from "./router";
import { preloadAuthPopup } from "./firebase/core";
import { readPendingVerification } from "./services/emailVerificationMark";
import i18n, { localeReady, waitsForLocale } from "./i18n";
import { appPlatform, isNativeApp } from "./composables/useNativeApp";
import { closeTopOverlay } from "./composables/useOverlayStack";
import {
  chunkNameFrom,
  hrefWithoutReloadParam,
  isChunkLoadError,
  reloadUrlFor,
} from "./config/chunkErrors";
import { keepReadingPlaceAcrossWidths } from "./composables/readingPlace";

// App native : à faire de façon SYNCHRONE avant le premier rendu.
// - viewport-fit=cover fait passer la webview en vrai edge-to-edge (Capacitor
//   lit ce meta au DOMContentLoaded) : le fond de l'app remplit les zones de
//   la barre d'état et de la barre de gestes, les safe-areas prennent le relais.
// - user-scalable=no coupe le zoom de la webview : il agrandit la page entière
//   (barres comprises), déborde du viewport et ne se remet jamais droit. Dans
//   les pages de texte, le pincement pilote à la place la taille de lecture
//   (useReadingPinch), le réflexe reste le bon, l'effet devient utile.
// - the native-app class turns on the styles kept for the app (main.css),
//   native-android those of Android alone.
if (isNativeApp) {
  document
    .querySelector('meta[name="viewport"]')
    ?.setAttribute(
      "content",
      "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover",
    );
  document.documentElement.classList.add("native-app");
  if (appPlatform === "android") document.documentElement.classList.add("native-android");
}

// A pressed style (`:active`: the button or card that sinks, the row that
// tints under the finger) needs a touch listener somewhere on the page for
// WebKit on iOS to apply it; an empty one is enough. A precaution: not
// measured on a device for this app, it is the long-standing behavior of
// Safari on iPhone. Passive, so it never delays scrolling.
if (typeof document !== "undefined") {
  document.addEventListener("touchstart", () => {}, { passive: true });
}

// Opening or closing a foldable, or turning the phone, wraps the reading
// text again: the place being read is kept (readingPlace.ts).
keepReadingPlaceAcrossWidths();

// Après un déploiement, les chunks lazy-loadés changent de hash : un onglet
// resté ouvert sur l'ancienne version obtient un 404 en naviguant (« Failed to
// fetch dynamically imported module ») et la navigation échoue, page blanche à
// la clé. On recharge une seule fois (garde sessionStorage pour ne pas boucler
// si le réseau est vraiment en panne) : le HTML frais référence les nouveaux
// chunks.
//
// Quatre sources d'écoute, parce qu'elles ne se recouvrent pas :
//  - vite:preloadError, échec du PRÉchargement des dépendances d'un chunk ;
//  - router.onError, échec de l'import() du composant de route lui-même, qui
//    ne déclenche aucun vite:preloadError. C'est le cas réellement observé en
//    production, et il n'était pas rattrapé ;
//  - unhandledrejection, les import() hors routeur (services, composants) ;
//  - le gestionnaire d'erreurs de Vue, quand l'import() rate à l'intérieur
//    d'un composant : l'erreur ne ressort ni en rejet non géré ni au routeur,
//    Vue l'a déjà interceptée.
//
// Les messages reconnus vivent dans config/chunkErrors.
const CHUNK_RELOAD_KEY = "pj_chunk_reload_at";

// The parameter that took the previous reload past the caches leaves the
// address before anything reads it: the router resolves the route, and the
// tracking its first $pageview, from the address cleaned here. Done with
// replaceState, so no entry is added to the history.
const cleanedHref =
  typeof window === "undefined" ? null : hrefWithoutReloadParam(window.location.href);
if (cleanedHref) window.history.replaceState(window.history.state, "", cleanedHref);

/**
 * Reloads the page so that no shared cache can answer in its place
 * (config/chunkErrors, CHUNK_RELOAD_PARAM). `replace` and not `reload`: the
 * broken page does not stay in the history, and going back does not return to
 * it.
 */
function reloadPastTheCaches(): void {
  const target = reloadUrlFor(window.location.href, Date.now());
  if (target) window.location.replace(target);
  else window.location.reload();
}

/** Un seul rechargement par minute et par onglet : sinon un vrai incident réseau boucle. */
function claimReload(): boolean {
  try {
    const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? 0);
    if (Date.now() - lastReload < 60_000) return false;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    // Stockage indisponible : on recharge quand même, sans garde.
  }
  return true;
}

/** Renvoie true si l'erreur est bien un chunk manquant ET qu'on recharge. */
function handleChunkLoadError(error: unknown, source: string): boolean {
  if (!isChunkLoadError(error)) return false;

  const reloading = claimReload();
  // Capture AVANT le rechargement : PostHog vide sa file en sendBeacon au
  // pagehide déclenché par reload(), l'événement n'est donc pas perdu.
  void import("./services/analyticsService")
    .then(({ analyticsService }) =>
      analyticsService.capture("chunk_load_error", {
        chunk: chunkNameFrom(error),
        route: window.location.pathname,
        source,
        reloaded: reloading,
      }),
    )
    .finally(() => {
      if (reloading) reloadPastTheCaches();
    });
  return reloading;
}

window.addEventListener("vite:preloadError", (event) => {
  // The parts of a page not asked for yet. A chunk really needed meanwhile
  // still comes back through one of the three others.
  if (isWarming()) return;
  // On n'étouffe l'erreur que si on la traite : au 2e échec d'affilée, elle
  // doit redevenir visible (Error tracking) plutôt que disparaître.
  if (handleChunkLoadError(event.payload, "vite_preload")) event.preventDefault();
});

window.addEventListener("unhandledrejection", (event) => {
  handleChunkLoadError(event.reason, "unhandled_rejection");
});

const app = createApp(App);

// Click outside directive for dropdowns
app.directive("click-outside", {
  mounted(el, binding) {
    el._clickOutside = (event: MouseEvent) => {
      if (!(el === event.target || el.contains(event.target as Node))) {
        binding.value(event);
      }
    };
    document.addEventListener("click", el._clickOutside);
  },
  unmounted(el) {
    document.removeEventListener("click", el._clickOutside);
  },
});

app.use(router);
app.use(i18n);

// Le composant de route est importé APRÈS les gardes et AVANT que l'URL ne
// change : quand son chunk a disparu (déploiement), l'échec remonte ici, pas
// dans vite:preloadError, et l'utilisateur reste bloqué sur la page de départ
// sans rien voir. C'est exactement ce qui s'est produit en prod le 28/07.
router.onError((error) => handleChunkLoadError(error, "router"));

// The only pages with a button that opens the Google popup (signing in, and
// confirming the deletion of the account): the popup gets ready there, and
// nowhere else (see src/firebase/authPieces.ts).
router.afterEach((to) => {
  if (to.name === "login" || to.name === "profile") preloadAuthPopup();
});

// Les erreurs de rendu/handlers Vue ne remontent pas jusqu'à window.onerror :
// sans ce handler, elles seraient invisibles dans l'Error tracking PostHog.
app.config.errorHandler = (err, _instance, info) => {
  // Un chunk manquant qui rate dans un composant (import() d'un service, d'une
  // vue enfant) arrive ici et nulle part ailleurs : il se répare d'un
  // rechargement, il n'a rien à faire dans les erreurs de rendu.
  if (handleChunkLoadError(err, "vue")) return;
  console.error("Erreur Vue non gérée:", err, info);
  void import("./services/analyticsService").then(({ analyticsService }) =>
    analyticsService.captureException(err, { vue_error_info: info }),
  );
};

// The first render waits for two things, one second at most: a slow network
// must not leave the page blank. Over a prerendered page there is nothing
// blank to fear: the page is already there to read, and drawing half of the
// app over it is what makes it jump, so the wait is longer.
//
//  - The first route. Every route but the home page is a chunk loaded on
//    demand: mounted before it arrived, the app drew the navbar over an empty
//    page, replaced the prerendered content with nothing, then pushed
//    everything down when the page came (a layout shift of 0.56 to 0.81 on
//    /horaires, /bibliotheque and the reader, measured in November 2026).
//    Until then the prerendered page, or the bare shell, stays as it is.
//  - Outside French, the messages of the language (a chunk of about 40 kB
//    gzip); the French fallback shows otherwise.
//
// A first navigation that fails (a chunk gone after a release) must not keep
// the app from mounting: router.onError above handles it.
const FIRST_RENDER_WAIT_MS = document.querySelector("#app")?.childElementCount ? 4_000 : 1_000;
const firstRoute = router.isReady().catch(() => undefined);
void Promise.race([
  waitsForLocale ? Promise.all([firstRoute, localeReady]) : firstRoute,
  new Promise<void>((resolve) => setTimeout(resolve, FIRST_RENDER_WAIT_MS)),
]).then(() => app.mount("#app"));

// Suivi produit + traque d'erreurs (PostHog, prod uniquement). Import
// dynamique et best-effort : jamais bloquant pour le démarrage.
void import("./services/analyticsService").then(({ analyticsService }) => analyticsService.init());

// Textes gardés sur l'appareil : si le site en sert une version plus récente
// (un passage ajouté, une correction), on la reprend en tâche de fond. Sans
// cela, un texte téléchargé une fois resterait celui de ce jour-là.
// App native seulement : le site n'a rien de téléchargé, et la chaîne tirait
// quand même le service, le catalogue et les shims Capacitor (sept requêtes,
// ~18 kB gzip) à chaque visite pour lire une clé vide.
if (isNativeApp) {
  import("./services/offlineLibraryService")
    .then(({ refreshStaleDownloads }) => refreshStaleDownloads())
    .catch(() => {
      // Module non chargé (hors ligne au lancement) : la lecture du jour et le
      // retour du réseau relancent la même synchronisation.
    });
}

/** Après le premier rendu, quand le navigateur n'a plus rien d'urgent. */
function whenIdle(task: () => void): void {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => task());
  else setTimeout(task, 1_500);
}

// An email to verify the address of the account was sent from here: its link
// may have been opened since. Nothing is loaded for anybody else.
if (readPendingVerification() !== null) {
  whenIdle(() => {
    void import("./services/emailVerificationService").then(({ resumeEmailVerification }) =>
      resumeEmailVerification(),
    );
  });
}

// App native uniquement, imports dynamiques pour ne rien ajouter au bundle
// initial du site web.
if (isNativeApp) {
  // Notifications push : deep-links au toucher + affichage en premier plan.
  void import("./services/pushService").then(({ pushService }) => pushService.init(router));
  // Widgets d'écran d'accueil : pousse les horaires et la lecture du jour au
  // natif (lancement, retour au premier plan, changement de lieu…). Lancé
  // après le premier rendu de la page et à l'heure creuse : la mise à jour
  // tire hebcal et le catalogue des textes, qui n'ont rien à faire avant le
  // premier écran, et les widgets attendent sans dommage une seconde de plus.
  void router.isReady().then(() =>
    whenIdle(() => {
      void import("./services/widgetService").then(({ widgetService }) => widgetService.init());
      // Rappels d'horaires posés depuis la page Horaires : programmés sur
      // l'appareil (aucun serveur), et replanifiés à chaque retour au premier
      // plan. Ils tirent le moteur d'horaires comme les widgets, ils partent
      // donc avec eux, après le premier rendu : l'événement du toucher d'une
      // notification est retenu par Capacitor jusqu'à ce qu'on l'écoute, un
      // lancement à froid depuis un rappel n'est donc pas perdu.
      void import("./services/zmanReminderService").then(({ zmanReminderService }) =>
        zmanReminderService.init(router),
      );
      // The reminders of Mon parcours: their touch opens the home page. The
      // plan itself is made by ParcoursReminderScheduler (App.vue).
      void import("./services/parcoursReminderService").then(({ parcoursReminderService }) =>
        parcoursReminderService.init(router),
      );
      // Informations de l'équipe : abonnement au canal de la langue, refait à
      // chaque lancement et à chaque changement de langue.
      void import("./services/announcementTopics").then(({ syncAnnouncementTopic }) => {
        const locale = i18n.global.locale as unknown as { value: string };
        void syncAnnouncementTopic(locale.value);
        watch(
          () => locale.value,
          (next) => void syncAnnouncementTopic(next),
        );
      });
    }),
  );
  // Bandeau de mise à jour : compare le binaire installé à la version publiée
  // sur le store (lancement, puis retour au premier plan).
  void import("./services/appUpdateService").then(({ appUpdateService }) =>
    appUpdateService.init(),
  );
  // La WebView Android applique l'échelle de police système (textZoom), ce qui
  // casse les mises en page (textes agrandis, débordements). On la neutralise :
  // la taille de lecture se règle dans l'app (useReadingSize).
  import("@capacitor/text-zoom")
    .then(({ TextZoom }) => TextZoom.set({ value: 1 }))
    .catch(() => {
      // Vieux binaire sans le plugin : sans gravité.
    });
  // Bouton retour matériel Android : sans listener, il quitte l'app au lieu
  // de revenir en arrière dans la navigation.
  void import("@capacitor/app").then(({ App: CapacitorApp }) => {
    // Deux façons d'entrer dans l'app par une URL, même traitement :
    //  - toucher un widget, dont l'intent porte une URL du site (https sur
    //    Android, scheme petitejerusalem:// sur iOS) ;
    //  - ouvrir un lien du site depuis un message ou un navigateur, quand le
    //    système a vérifié le domaine (App Links / Universal Links, voir
    //    docs/app-links.md) : le lien partagé arrive ici plutôt que dans le
    //    navigateur.
    // Seules ces URLs-là naviguent, tout autre lien délivré ici (callback
    // OAuth natif, intent tiers) doit laisser l'app où elle est, sous peine
    // d'arracher l'utilisateur vers une 404 en pleine connexion Google par
    // exemple.
    void CapacitorApp.addListener("appUrlOpen", ({ url }) => {
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        return; // URL illisible : on reste où on est.
      }
      // Le domaine du site, et celui de l'environnement pour l'app de
      // staging (ses liens d'app pointent vers son propre site).
      const hosts = ["petite-jerusalem.fr", new URL(__PJ_ENV__.siteUrl).hostname];
      if (!hosts.includes(parsed.hostname)) return;
      // Au démarrage à froid, l'événement (retenu par Capacitor) arrive
      // pendant la navigation initiale : attendre le router pour que le
      // deep-link ne soit pas écarté par elle.
      void router.isReady().then(() => router.push(parsed.pathname + parsed.search + parsed.hash));
    });
    void CapacitorApp.addListener("backButton", ({ canGoBack }) => {
      // Une surcouche ouverte (modale, menu, introduction) se ferme avant
      // toute navigation, comme Échap le fait : sans cela, le retour
      // naviguait sous la fenêtre, ou quittait l'app depuis l'introduction.
      if (closeTopOverlay()) return;
      if (canGoBack) {
        router.back();
      } else {
        // Sur la home : comportement Android standard, l'app passe en arrière-plan.
        void CapacitorApp.minimizeApp();
      }
    });
  });
}
