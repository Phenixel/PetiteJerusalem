import { warmHomePage } from "../components/home/homeParts";
import { createRouter, createWebHistory } from "vue-router";
import routes from "./routes";
import { authService } from "../services/authService";
import { isAdminEmail } from "../config/admin";
import { isNativeApp } from "../composables/useNativeApp";
import { DEFAULT_SEO_LOCALE, localeOfPath } from "../content/seoLocales";
import { applyLocale, loadRestMessages, type SupportedLocale } from "../i18n";
import { layTextNow } from "../composables/gradualLayout";
import { isHomeRouteName } from "./homeRoute";
import { waitUntilPositionReachable } from "./scrollRestoration";
import { hasTableRestore } from "../composables/useReadingTable";
import { isOverlayPath, pageSheetKeptPage, trackPageSheet } from "./pageSheet";
import { trackBookOpening } from "./bookOpening";

// Numéro de la dernière navigation : les deux branches différées du
// scrollBehavior ne posent leur défilement que si aucune navigation n'est
// partie entre-temps (double appui rapide sur le bouton rond des horaires),
// sinon elles écraseraient la position que la plus récente vient de rendre.
let lastNavigation = 0;

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  // Reset scroll to top on navigation; restore the saved position on back/forward.
  scrollBehavior(to, from, savedPosition) {
    const navigation = ++lastNavigation;
    const stale = () => navigation !== lastNavigation;

    // Native app: the times opened as a window over the page, switched to
    // their calendar inside it, or closed back onto that page. The page of
    // the main view has not changed: its scrolling stays where it is.
    if (pageSheetKeptPage()) return false;

    // App native : les horaires s'ouvrent au-dessus de la page en cours
    // (transition d'App.vue) ; la remise à zéro du défilement attend la fin
    // du cercle, sinon la page d'en dessous remonterait en haut en pleine
    // animation. La surcouche est épinglée pendant ce temps, elle ne voit
    // rien du report.
    if (isNativeApp && isOverlayPath(to.path) && !isOverlayPath(from.path) && !savedPosition) {
      return new Promise((resolve) => setTimeout(() => resolve(stale() ? false : { top: 0 }), 430));
    }
    // Retour arrière : la page se remonte et son contenu arrive en asynchrone,
    // reposer la position tout de suite serait écrêté par un document encore
    // trop court (fermeture de la surcouche des horaires, notamment). On
    // attend que la page ait retrouvé sa hauteur.
    if (savedPosition) {
      return waitUntilPositionReachable(savedPosition.top).then(() => {
        if (stale()) return false;
        // A long text still being laid out only has a guess of its height.
        layTextNow();
        return savedPosition;
      });
    }
    // Arrivée sur un verset (?verset=N : reprise, marque-page, lien partagé) :
    // le lecteur s'y place lui-même, une fois le chapitre rendu. Remettre en
    // haut ici annulait son défilement quand le chapitre était déjà chargé
    // (un autre chapitre du même texte), et le verset restait hors de l'écran.
    if (to.query.verset !== undefined) return false;
    // The same for the Daf Yomi (?daf=12a): the reader goes down to its daf.
    if (to.query.daf !== undefined) return false;
    // Un texte rouvert depuis la table d'étude : le lecteur le replace à
    // l'endroit où on l'avait laissé, une fois rendu (useReadingTable).
    if (hasTableRestore(to.path)) return false;
    // A question of the help center (/aide#compte) or a passage of a
    // version's page (/aide/nouveautes/4.0#calme): the page opens it and
    // brings it into view itself (HelpFaq, HelpVersionPage).
    if ((to.name === "help" || to.name === "help-version") && to.hash) return false;
    return { top: 0 };
  },
});

// Registered first: the hooks of App.vue read what it has just decided.
trackPageSheet(router);
// A book of the shelf opens from its cover and folds back into it.
trackBookOpening(router);

// Une URL préfixée (/en/…, /he/…) impose sa langue : c'est elle qui a été
// indexée, et un visiteur venu d'un moteur doit voir la page dans la langue
// qu'il a cliquée. Les adresses sans préfixe, elles, ne touchent à rien : la
// langue y reste celle choisie par le visiteur ou son navigateur.
//
// `applyLocale` la mémorise, et c'est voulu : la plus grande partie du site
// (bibliothèque, chiourim, partage de lectures) n'a qu'une adresse, sans
// préfixe. Sans mémorisation, un visiteur arrivé sur /en/shabbat-times
// retomberait en français au premier lien vers la bibliothèque, au milieu de
// sa visite. Le prix est qu'un lien anglais suivi une fois bascule toute
// l'application ; le sélecteur de langue le défait en un clic, et le retient
// de la même façon.
router.beforeEach(async (to) => {
  const locale = localeOfPath(to.path);
  // Attendu, et pas seulement lancé : les messages en et he arrivent par
  // import dynamique, et la vue pose son titre au montage. Sans l'attente,
  // une page anglaise s'ouvrirait avec un titre français.
  if (locale !== DEFAULT_SEO_LOCALE) await applyLocale(locale as SupportedLocale);
  return true;
});

// The French messages that are not in the first load (src/i18n.ts). Asked for
// as the navigation starts, so that they travel beside the code of the page,
// and waited for once that code is there, before the page is drawn. In the
// app they are a file of the bundle: every page has them, the home included.
const needsRestMessages = (name: unknown) => isNativeApp || !isHomeRouteName(name);
router.beforeEach((to) => {
  // Its failure is read below, where it counts.
  if (needsRestMessages(to.name)) loadRestMessages().catch(() => {});
  return true;
});
router.beforeResolve(async (to) => {
  if (needsRestMessages(to.name)) await loadRestMessages();
  return true;
});
// Once the home page is up, they come on their own: the first link opens
// without waiting for them. A failure is nobody's yet, the page asks again.
router.afterEach((to) => {
  if (!needsRestMessages(to.name)) setTimeout(() => loadRestMessages().catch(() => {}), 1_500);
});

// And the other way round: opened on another page, the site brings in the parts
// of the home page once that page is up, so that « Accueil » answers at once.
let homeWarmed = false;
router.afterEach((to) => {
  if (homeWarmed || isHomeRouteName(to.name)) return;
  homeWarmed = true;
  setTimeout(warmHomePage, 2_500);
});

// Les routes marquées requiresAuth redirigent vers /login AVANT le montage de
// la vue (pas de flash de contenu protégé), en conservant la destination.
// requiresAdmin est une garde UX (miroir client des rules) : la sécurité
// réelle des écritures reste appliquée par les règles Firestore/Storage.
router.beforeEach(async (to) => {
  if (!to.meta.requiresAuth) return true;
  const user = await authService.getCurrentUser();
  if (!user) return { path: "/login", query: { redirect: to.fullPath } };
  if (to.meta.requiresAdmin && !isAdminEmail(user.email)) return { path: "/" };
  return true;
});

export default router;
