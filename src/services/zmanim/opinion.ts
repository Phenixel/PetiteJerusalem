/**
 * The opinion followed for the times (zmanimOpinions), and what it needs of a day.
 */
import { Zmanim } from "@hebcal/core";
import {
  DEFAULT_ZMANIM_OPINION,
  type OpinionContext,
  type ZmanimOpinion,
  zmanimOpinionStore,
} from "../zmanimOpinions";
import { geoLocationOf, isIsraelPlace, type ZmanimPlace } from "./place";
import { zmanimCache } from "./timesCache";

/**
 * L'opinion suivie par tous les calculs de ce module (voir zmanimOpinions).
 *
 * Un réglage, et non un paramètre passé de proche en proche : les horaires
 * sont demandés d'une dizaine d'endroits (l'accueil, le sidour, les widgets,
 * les rappels, la page des horaires), et tous doivent lire la même. C'est
 * useZmanimOpinion qui la pose, au chargement du réglage et à chaque
 * changement.
 */
export let currentOpinion: ZmanimOpinion = zmanimOpinionStore.read() ?? DEFAULT_ZMANIM_OPINION;

/** L'opinion suivie en ce moment. */
export function zmanimOpinion(): ZmanimOpinion {
  return currentOpinion;
}

/** Change l'opinion suivie, et vide ce qui a été calculé avec la précédente. */
export function setZmanimOpinion(opinion: ZmanimOpinion): void {
  if (opinion === currentOpinion) return;
  currentOpinion = opinion;
  zmanimCache.clear();
}

/**
 * Le jour de référence de l'Amudei Horaah : le 17 mars, l'équinoxe.
 *
 * C'est la date que le calendrier source pose en dur pour y mesurer, au lieu
 * même, la part d'heure zmanit qu'occupe la descente du soleil à un angle
 * donné (voir OpinionContext.equinox).
 */
const EQUINOX_MONTH = 2;

const EQUINOX_DAY = 17;

/**
 * Ce que le lieu et le jour apportent au calcul d'un avis.
 *
 * Construit par jour et par lieu, à chaque endroit qui interroge un avis : un
 * avis n'est pas un jeu de paramètres fixes, c'est un luah, et le luah du
 * calendrier Rabbi Ovadiah Yosef change entre Israël et la diaspora (voir
 * zmanimOpinions).
 */
export function opinionContext(place: ZmanimPlace, localDay: Date): OpinionContext {
  const gloc = geoLocationOf(place);
  const year = localDay.getFullYear();
  return {
    il: isIsraelPlace(place),
    equinox: new Zmanim(gloc, new Date(year, EQUINOX_MONTH, EQUINOX_DAY, 12), false),
    equinoxKey: `${place.latitude}|${place.longitude}|${place.tzid}|${year}`,
    // Paresseux : la plupart des horaires n'en ont pas besoin, et le calculer
    // à chaque contexte doublerait le travail solaire de la page.
    solarMidnight: () => {
      const nextDay = new Date(localDay);
      nextDay.setDate(nextDay.getDate() + 1);
      // `chatzotNight` d'un jour est le milieu de la nuit qui l'a PRÉCÉDÉ :
      // lu sur le lendemain, c'est bien le milieu de la nuit qui suit.
      return new Zmanim(gloc, nextDay, false).chatzotNight();
    },
  };
}
