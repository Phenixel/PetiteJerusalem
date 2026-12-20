import { toolWindow } from "./toolWindow";

/**
 * Le miroir des téfilines, ouvert depuis le titre du passage où on les pose,
 * le menu de lecture, ou la rangée d'outils de la page du Sidour.
 *
 * Le bayit de la tête se place à un endroit précis, et c'est le seul endroit
 * du corps qu'on ne voit pas : au-dessus de la naissance des cheveux, centré
 * entre les yeux, droit. On le pose donc à l'aveugle, en tâtonnant du bout des
 * doigts, ou devant le miroir de la salle de bain qui est rarement là où l'on
 * prie. La caméra frontale, elle, est dans la poche.
 *
 * Même forme que la boussole du Kotel (useKotelCompass) : un état partagé à
 * l'échelle de l'app, parce que le titre qui ouvre la fenêtre et la fenêtre
 * elle-même vivent dans deux arbres de composants séparés.
 */

/** D'où l'on ouvre le miroir : le titre du passage, le menu de lecture, le Sidour. */
export type TefilinMirrorSource = "title" | "menu" | "sidour";

const mirror = toolWindow<TefilinMirrorSource>("tefilin_mirror_opened");

/** La fenêtre est ouverte. */
export const tefilinMirrorOpen = mirror.isOpen;
export const openTefilinMirror = mirror.open;
export const closeTefilinMirror = mirror.close;
export const addMirrorOffer = mirror.addOffer;
export const removeMirrorOffer = mirror.removeOffer;

/**
 * Le texte lu contient la pose des téfilines : le menu de lecture propose
 * alors le miroir. Le titre du passage le porte déjà, mais il est loin dès
 * qu'on a commencé à lire, et c'est les mains prises qu'on cherche à se voir.
 * Ailleurs (Min'ha, Arvit, une guemara), il n'aurait rien à y faire.
 */
export const tefilinMirrorOffered = mirror.offered;
