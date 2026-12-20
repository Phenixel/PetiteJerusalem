import { toolWindow } from "./toolWindow";

/**
 * La boussole du Kotel, ouverte de trois endroits : le titre d'un passage qui
 * se dit face à Jérusalem (la 'Amida, Moussaf), le menu de lecture, à
 * portée de pouce tout au long de l'office, et la rangée d'outils de la page
 * du Sidour.
 *
 * L'état est partagé à l'échelle de l'app, comme celui du menu de lecture :
 * le titre et le menu vivent dans deux arbres de composants séparés, et la
 * fenêtre elle-même n'est montée qu'une fois, par le lecteur de liturgie ou
 * par la page du Sidour.
 */

/** D'où l'on ouvre la boussole : pour savoir laquelle des portes sert. */
export type KotelCompassSource = "title" | "menu" | "sidour";

const kotel = toolWindow<KotelCompassSource>("kotel_compass_opened");

/** La fenêtre est ouverte. */
export const kotelCompassOpen = kotel.isOpen;
export const openKotelCompass = kotel.open;
export const closeKotelCompass = kotel.close;
export const addKotelOffer = kotel.addOffer;
export const removeKotelOffer = kotel.removeOffer;

/**
 * Le texte lu se dit face à Jérusalem : le menu de lecture propose alors la
 * boussole. Ailleurs (les Tehilim, une guemara), elle n'aurait rien à y
 * faire.
 */
export const kotelCompassOffered = kotel.offered;
