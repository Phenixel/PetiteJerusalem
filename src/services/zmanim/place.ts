/**
 * The place the times are computed for, and its name.
 */
import { GeoLocation } from "@hebcal/core";
import { haversineKm } from "../geo";
import { displayNames } from "../intlCache";
import { usableTimeZone } from "./timeZone";

/** Lieu de calcul des horaires. */
export interface ZmanimPlace {
  /** Repli parisien, ville choisie dans la liste, ou position de l'appareil. */
  source: "default" | "city" | "device";
  latitude: number;
  longitude: number;
  /** Fuseau IANA ("Europe/Paris") : les heures sont affichées dedans. */
  tzid: string;
  /** Nom affichable, connu sauf pour une position brute de l'appareil. */
  city: string | null;
  /**
   * Position de l'appareil : la ville connue la plus proche, pour nommer le
   * lieu (voir services/nearestCity). `null` quand rien d'assez proche n'a été
   * trouvé, absent quand la recherche n'a pas encore eu lieu.
   */
  nearby?: NearbyPlace | null;
}

/** Ville connue la plus proche d'une position, et sa distance. */
export interface NearbyPlace {
  city: string;
  /** Code ISO 3166 alpha-2, pour nommer le pays dans la langue de l'interface. */
  country: string;
  km: number;
}

// Une position d'appareil se nomme d'autant plus prudemment qu'elle est loin
// de la ville la plus proche : dans la ville, près d'elle, ou seulement le
// pays. Le catalogue est dense en France et en Israël, clairsemé ailleurs :
// mieux vaut « États-Unis » qu'une ville à 400 km.
const IN_CITY_KM = 25;

const NEAR_KM = 150;

/** Au-delà, la ville la plus proche n'apprend plus rien, pas même le pays. */
export const KNOWN_PLACE_KM = 800;

/** Comment nommer une position d'après la ville connue la plus proche. */
export type PlaceNaming =
  | { kind: "city"; city: string }
  | { kind: "near"; city: string }
  | { kind: "country"; country: string }
  | { kind: "unknown" };

export function describeNearby(nearby: NearbyPlace | null | undefined): PlaceNaming {
  if (!nearby) return { kind: "unknown" };
  if (nearby.km <= IN_CITY_KM) return { kind: "city", city: nearby.city };
  if (nearby.km <= NEAR_KM) return { kind: "near", city: nearby.city };
  if (nearby.km <= KNOWN_PLACE_KM) return { kind: "country", country: nearby.country };
  return { kind: "unknown" };
}

/**
 * Nom affichable du lieu de calcul, LA règle de nommage, partagée entre la
 * page des horaires, la carte de l'accueil (via useZmanimPlaceLabel) et les
 * widgets d'écran d'accueil (via widgetPayloads).
 *
 * Une ville choisie porte son nom ; une position d'appareil est nommée par la
 * ville connue la plus proche, avec la prudence que commande la distance
 * (describeNearby) : la ville tout près, « Près de X » un peu plus loin,
 * seulement le pays au-delà.
 */
export function formatPlaceLabel(
  place: ZmanimPlace,
  t: (key: string, params?: Record<string, unknown>) => string,
  locale: string,
): string {
  if (place.city) return place.city;
  const naming = describeNearby(place.nearby);
  switch (naming.kind) {
    case "city":
      return naming.city;
    case "near":
      return t("zmanim.place.near", { city: naming.city });
    case "country":
      try {
        return (
          displayNames(locale, { type: "region" }).of(naming.country) ?? t("zmanim.place.device")
        );
      } catch {
        return t("zmanim.place.device"); // API absente ou code inconnu
      }
    default:
      return t("zmanim.place.device");
  }
}

/** Une ville de la liste (voir src/datas/cities.json, scripts/generate-cities.mjs). */
export interface City {
  name: string;
  /** Code ISO 3166 alpha-2, affiché pour distinguer les homonymes. */
  country: string;
  lat: number;
  lon: number;
  tz: string;
}

/** La ville choisie devient le lieu de calcul. */
export function placeFromCity(city: City): ZmanimPlace {
  return {
    source: "city",
    latitude: city.lat,
    longitude: city.lon,
    tzid: usableTimeZone(city.tz),
    city: city.name,
  };
}

/**
 * Paris : le repli tant que l'utilisateur n'a pas partagé sa position (le
 * public de l'application est en France, comme le calendrier diaspora déjà
 * retenu pour la paracha). Coordonnées de la base de villes hebcal.
 */
export const DEFAULT_PLACE: ZmanimPlace = {
  source: "default",
  latitude: 48.85341,
  longitude: 2.3488,
  tzid: "Europe/Paris",
  city: "Paris",
};

export function geoLocationOf(place: ZmanimPlace): GeoLocation {
  return new GeoLocation(
    place.city ?? "",
    place.latitude,
    place.longitude,
    0, // altitude : les zmanim sont calculés au niveau de la mer
    place.tzid,
  );
}

/** Le strict nécessaire au calcul de la chkia côté serveur. */
export interface ReminderPlace {
  latitude: number;
  longitude: number;
  /** Fuseau IANA : sert à savoir de quel jour civil la chkia est calculée. */
  tzid: string;
}

/**
 * Le lieu tel qu'il est confié au serveur pour le rappel d'avant-chkia.
 *
 * C'est la seule chose que l'application envoie de la position de l'appareil,
 * et seulement si l'utilisateur active ce rappel : la Cloud Function tourne
 * quand le téléphone dort, elle ne peut pas demander sa position. On l'arrondit
 * donc au dixième de degré (~11 km), de quoi ne pas transmettre une position
 * précise, sans rien changer à l'heure obtenue : 0,1° de longitude déplace la
 * chkia de 24 secondes, quand le rappel part par créneaux de 5 minutes.
 */
export function coarsePlace(place: ZmanimPlace): ReminderPlace {
  return {
    latitude: Math.round(place.latitude * 10) / 10,
    longitude: Math.round(place.longitude * 10) / 10,
    tzid: place.tzid,
  };
}

/**
 * Israël ou diaspora : décide du calendrier des fêtes (deuxièmes jours de Yom
 * Tov) et des règles du tahanoun. Le fuseau suffit à trancher : une ville
 * d'Israël du catalogue comme une position d'appareil en Israël vivent toutes
 * deux en Asia/Jerusalem.
 */
export const isIsraelPlace = (place: ZmanimPlace): boolean => place.tzid === "Asia/Jerusalem";

/** Jérusalem au catalogue des villes (src/datas/cities.json). */
const JERUSALEM = { lat: 31.769, lon: 35.2163 };

/**
 * Jusqu'où une position compte pour Jérusalem : les quartiers (Gilo, Ramot,
 * Pisgat Zeev), pas Maalé Adoumim ni Mevasseret, qui fêtent Pourim le 14.
 */
const JERUSALEM_RADIUS_KM = 7;

/**
 * Le lieu fête-t-il Pourim le 15 Adar (Chouchan Pourim), en ville entourée
 * d'une muraille depuis Josué ? En pratique, Jérusalem seule.
 */
export function isWalledCityPlace(place: ZmanimPlace): boolean {
  if (!isIsraelPlace(place)) return false;
  if (place.city === "Jérusalem") return true;
  return (
    haversineKm(place.latitude, place.longitude, JERUSALEM.lat, JERUSALEM.lon) <=
    JERUSALEM_RADIUS_KM
  );
}
