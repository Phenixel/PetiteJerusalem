/**
 * Identité publique du site, sans aucune dépendance.
 *
 * Vit dans son propre module minuscule : plusieurs vues (DetailSession,
 * DetailChiour, ProfilePage…) n'ont besoin que de l'URL canonique pour
 * construire des liens de partage, importer `content/seoPages.ts` (~94 kB de
 * contenu éditorial) pour une constante gonflait leurs chunks pour rien.
 * `seoPages.ts` ré-exporte ces constantes pour le prerender et les pages SEO.
 *
 * Doit rester exécutable côté navigateur ET côté Node (prerender via jiti) :
 * aucune API spécifique à un environnement ici.
 */

export const SITE_URL = "https://petite-jerusalem.fr";
export const SITE_NAME = "Petite Jérusalem";
/** The general share banner, in French; each section has its own (src/content/ogBanners.ts). */
export const OG_IMAGE = `${SITE_URL}/og/site-fr.png`;
/** The whole logo, square, for the Organization structured data. Not the
 *  favicon, which is the star alone (the logo is a smudge at tab size), nor
 *  the og-image, a wide 1200×630 banner unfit for the `logo` field. */
export const LOGO_IMAGE = `${SITE_URL}/logo.png`;

/**
 * Au-delà de 70 caractères, Bing signale le titre comme trop long (« Titre
 * trop long », gravité élevée) et les moteurs le coupent dans leurs
 * résultats. Le nom du site, en fin de titre, est alors ce qui part en
 * premier : le moteur l'affiche déjà au-dessus du résultat, alors que le
 * sujet de la page est ce que le visiteur cherche.
 */
export const MAX_TITLE_LENGTH = 70;
const SITE_NAME_SUFFIXES = [` | ${SITE_NAME}`, " | פטיט ירושלים"];

/** Vrai si le titre tient sous la limite, comptée en caractères (l'hébreu compris). */
export function fitsInTitle(title: string): boolean {
  return [...title].length <= MAX_TITLE_LENGTH;
}

/** Le titre tel qu'il part dans `<title>` : sans le nom du site s'il est trop long. */
export function searchTitle(title: string): string {
  if (fitsInTitle(title)) return title;
  const suffix = SITE_NAME_SUFFIXES.find((s) => title.endsWith(s));
  return suffix ? title.slice(0, -suffix.length) : title;
}
