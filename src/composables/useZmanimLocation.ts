import { ref, type Ref } from "vue";
import {
  DEFAULT_PLACE,
  placeFromCity,
  type City,
  type NearbyPlace,
  type ZmanimPlace,
} from "../services/zmanimService";
import { deviceTimeZone, knownTimeZone } from "../services/zmanim/timeZone";
import { isNativeApp } from "./useNativeApp";

/**
 * Where the times of day are computed: Paris by default, a city picked from
 * the list, or the device's position when the user shares it.
 *
 * The position is never sent anywhere: it feeds the local computation of the
 * zmanim and stays in the device's localStorage, so that the permission is not
 * asked again on every visit and the place is known without a network.
 *
 * The website and the native app do not ask the same way: the browser has
 * `navigator.geolocation`, the app goes through the Capacitor plugin (which
 * opens the system permission prompt). The plugin is loaded on demand to stay
 * out of the site's bundle.
 */

const STORAGE_KEY = "pj_zmanim_place";
const DENIED_KEY = "pj_zmanim_geo_denied";

/** État de la dernière demande de position. */
export type GeoStatus = "idle" | "loading" | "denied" | "unavailable";

/**
 * L'issue d'une demande de position, pour `zmanim_location_requested`.
 * `granted` seul confondait le refus de l'utilisateur et la panne (pas de
 * signal, délai dépassé), alors que les deux ne se corrigent pas de la même
 * façon ; `duration_ms` dit l'attente, celle qui fait tapoter le bouton.
 */
export function locationOutcome(
  granted: boolean,
  status: GeoStatus,
  startedAt: number,
  now = Date.now(),
): { outcome: "granted" | "denied" | "unavailable"; duration_ms: number } {
  return {
    outcome: granted ? "granted" : status === "denied" ? "denied" : "unavailable",
    duration_ms: Math.max(0, Math.round(now - startedAt)),
  };
}

/**
 * Refus mémorisé : qui a dit non une fois ne doit pas se voir redemander la
 * position à chaque page de tefila. Les demandes automatiques s'en tiennent
 * là ; le bouton de la page des horaires, geste explicite, redemande
 * toujours, et son issue met la mémoire à jour dans les deux sens.
 */
function readDeniedBefore(): boolean {
  try {
    return localStorage.getItem(DENIED_KEY) === "1";
  } catch {
    return false;
  }
}

const deniedBefore: Ref<boolean> = ref(readDeniedBefore());

function persistDenied(value: boolean): void {
  deniedBefore.value = value;
  try {
    if (value) localStorage.setItem(DENIED_KEY, "1");
    else localStorage.removeItem(DENIED_KEY);
  } catch {
    // Stockage indisponible : le refus vaut pour la session en cours.
  }
}

/** Ville proche mémorisée : `undefined` tant qu'aucune recherche n'a eu lieu. */
function readStoredNearby(value: unknown): NearbyPlace | null | undefined {
  if (value === null) return null; // recherche faite, rien d'assez proche
  if (typeof value !== "object" || value === null) return undefined;
  const nearby = value as Partial<NearbyPlace>;
  if (typeof nearby.city !== "string" || typeof nearby.country !== "string") return undefined;
  if (typeof nearby.km !== "number") return undefined;
  return { city: nearby.city, country: nearby.country, km: nearby.km };
}

function readStoredPlace(): ZmanimPlace | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ZmanimPlace>;
    if (typeof parsed.latitude !== "number" || typeof parsed.longitude !== "number") return null;
    if (typeof parsed.tzid !== "string" || !parsed.tzid) return null;
    const stored: ZmanimPlace = {
      // Une valeur écrite par une version antérieure n'avait que « device ».
      source: parsed.source === "city" ? "city" : "device",
      latitude: parsed.latitude,
      longitude: parsed.longitude,
      tzid: parsed.tzid,
      city: typeof parsed.city === "string" ? parsed.city : null,
      nearby: readStoredNearby(parsed.nearby),
    };
    return withKnownZone(stored);
  } catch {
    return null;
  }
}

/**
 * A place saved under a time zone this engine does not know (see timeZone.ts):
 * the times page and the home page failed on it at each opening, until the
 * city was picked again. The city stays; its zone is put right, and saved.
 *
 * Without another name for the zone, a position takes the device's zone,
 * which is the one it had. A city waits with it for its own, read again in the
 * catalog (repairCityZone): nothing is saved before that.
 */
function withKnownZone(stored: ZmanimPlace): ZmanimPlace {
  const known = knownTimeZone(stored.tzid);
  if (known === stored.tzid) return stored;
  const repaired = { ...stored, tzid: known ?? deviceTimeZone() };
  if (known || stored.source === "device") persist(repaired);
  else cityWithoutZone = true;
  return repaired;
}

let cityWithoutZone = false;
const place: Ref<ZmanimPlace> = ref(readStoredPlace() ?? DEFAULT_PLACE);
const status: Ref<GeoStatus> = ref("idle");

async function repairCityZone(): Promise<void> {
  const current = place.value;
  try {
    const { zoneOfCityAt } = await import("../services/nearestCity");
    const zone = zoneOfCityAt(current.latitude, current.longitude);
    const known = zone && knownTimeZone(zone);
    // A city picked meanwhile has its own.
    if (!known || place.value !== current) return;
    place.value = { ...current, tzid: known };
    persist(place.value);
  } catch {
    // The catalog is not there (offline): tried again at the next opening.
  }
}
if (cityWithoutZone) void repairCityZone();

function persist(value: ZmanimPlace | null): void {
  try {
    if (value) localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Stockage indisponible : le lieu vaut pour la session en cours.
  }
}

/** Position via le navigateur (site web, et webview si la permission est déjà accordée). */
function browserPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("geolocation unavailable"));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: false, // le quartier suffit : une minute d'arc ≈ 4 s d'écart
      timeout: 10_000,
      maximumAge: 10 * 60 * 1000,
    });
  });
}

/** Refus explicite de l'utilisateur, à distinguer d'une panne technique. */
class PermissionDeniedError extends Error {}

/**
 * Position through the Capacitor plugin (native app): asks for the system
 * permission when needed.
 *
 * Only the approximate position is asked for, and only its answer is read.
 * The app no longer declares ACCESS_FINE_LOCATION, so on Android the plugin's
 * `location` alias can never be granted, nor requested: Capacitor rejects a
 * request for a permission missing from the manifest. On iOS both answers are
 * always the same.
 *
 * Only a real refusal stops here. Anything else (no permission API,
 * `requestPermissions` not implemented, as on the plugin's web platform)
 * proves nothing: `getCurrentPosition` can open the prompt too, so it gets a
 * try rather than giving up.
 */
async function nativePosition(): Promise<{ latitude: number; longitude: number }> {
  const { Geolocation } = await import("@capacitor/geolocation");

  let granted = false;
  try {
    const current = await Geolocation.checkPermissions();
    granted = current.coarseLocation === "granted";
  } catch {
    // Unknown status: ask anyway.
  }
  if (!granted) {
    try {
      const asked = await Geolocation.requestPermissions({ permissions: ["coarseLocation"] });
      // Android answers "prompt-with-rationale" to a first refusal: going on
      // would open the prompt a second time right after the user said no.
      if (asked.coarseLocation === "denied" || asked.coarseLocation === "prompt-with-rationale") {
        throw new PermissionDeniedError();
      }
    } catch (error) {
      if (error instanceof PermissionDeniedError) throw error;
    }
  }

  const position = await withinDeadline(
    Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 10_000 }),
  );
  return { latitude: position.coords.latitude, longitude: position.coords.longitude };
}

/**
 * The plugin hands its timeout over to Google Play services, and an old
 * version of them never answers: the button then stayed on "Locating…" for
 * good. Seen on Android 11 with Play services 20.18, in 4.1.0 too.
 */
const NATIVE_DEADLINE_MS = 15_000;

function withinDeadline<T>(position: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("no native position in time")), NATIVE_DEADLINE_MS);
  });
  return Promise.race([position, deadline]).finally(() => clearTimeout(timer));
}

/** The plugin's code for a refused permission, on Android and on iOS. */
const PLUGIN_PERMISSION_DENIED = "OS-PLUG-GLOC-0003";

const errorCode = (error: unknown): unknown =>
  typeof error === "object" && error !== null && "code" in error ? error.code : undefined;

/**
 * The device's position, by the safest way the platform has.
 *
 * In the native app the plugin comes first: it alone can open the system
 * permission prompt. When it fails for a technical reason, the webview can
 * still locate the device once the app holds the permission, which beats
 * sending the user back to Paris.
 *
 * Not below Android 12, where Capacitor's webview also wants the precise
 * position and answers "denied" without asking anyone. The user did accept,
 * so the plugin's failure is the one to report.
 */
async function devicePosition(): Promise<{ latitude: number; longitude: number }> {
  if (!isNativeApp) return (await browserPosition()).coords;
  try {
    return await nativePosition();
  } catch (error) {
    if (error instanceof PermissionDeniedError) throw error;
    if (errorCode(error) === PLUGIN_PERMISSION_DENIED) throw new PermissionDeniedError();
    try {
      return (await browserPosition()).coords;
    } catch {
      throw error;
    }
  }
}

/**
 * Nomme une position d'après le catalogue de villes embarqué, pour que
 * l'utilisateur voie « Sarcelles » plutôt que deux nombres et comprenne qu'il
 * a bien été localisé.
 *
 * Le catalogue est chargé à la demande, il n'a pas sa place dans le bundle de
 * l'accueil, et son absence (chunk non téléchargé hors ligne) n'est pas une
 * panne : le lieu reste utilisable, seulement sans nom.
 */
async function lookupNearby(
  latitude: number,
  longitude: number,
): Promise<NearbyPlace | null | undefined> {
  try {
    const { nearestCity } = await import("../services/nearestCity");
    return nearestCity(latitude, longitude);
  } catch {
    return undefined; // catalogue indisponible : on retentera plus tard
  }
}

export function useZmanimLocation() {
  /**
   * Demande la position de l'appareil. En cas de refus ou d'échec, le lieu
   * courant est conservé (Paris au premier lancement) : la page reste utile.
   */
  async function locateDevice(): Promise<boolean> {
    status.value = "loading";
    const before = place.value;
    try {
      const coords = await devicePosition();
      // The position can take twenty seconds (permission prompt, native
      // timeout then the browser): a city picked meanwhile is the reader's
      // choice, the late position must not replace it, nor be saved.
      if (place.value !== before) {
        status.value = "idle";
        return false;
      }
      const devicePlace: ZmanimPlace = {
        source: "device",
        latitude: coords.latitude,
        longitude: coords.longitude,
        tzid: deviceTimeZone(),
        city: null,
      };
      place.value = devicePlace;
      persist(devicePlace);
      persistDenied(false);
      status.value = "idle";
      // Les horaires du nouveau lieu s'affichent tout de suite ; son nom suit,
      // le temps de charger le catalogue de villes.
      await ensureNearby();
      return true;
    } catch (error) {
      // PERMISSION_DENIED (code 1) from the browser, PermissionDeniedError from
      // the plugin: the user said no in both cases, and the message must say so
      // rather than talk of a failure.
      const denied = error instanceof PermissionDeniedError || errorCode(error) === 1;
      if (denied) persistDenied(true);
      status.value = denied ? "denied" : "unavailable";
      return false;
    }
  }

  /** Une ville choisie dans la liste remplace le lieu courant. */
  function selectCity(city: City): void {
    const chosen = placeFromCity(city);
    place.value = chosen;
    status.value = "idle";
    // Paris étant déjà le repli, le mémoriser n'apporte rien et laisse une
    // trace là où l'utilisateur n'a rien choisi de particulier.
    persist(chosen.city === DEFAULT_PLACE.city ? null : chosen);
  }

  /**
   * Nomme après coup une position mémorisée avant que la page ne sache le
   * faire : sans quoi elle resterait « Ma position » jusqu'à ce que
   * l'utilisateur redemande sa localisation.
   */
  async function ensureNearby(): Promise<void> {
    const current = place.value;
    if (current.source !== "device" || current.nearby !== undefined) return;
    const nearby = await lookupNearby(current.latitude, current.longitude);
    if (nearby === undefined || place.value !== current) return;
    const named: ZmanimPlace = { ...current, nearby };
    place.value = named;
    persist(named);
  }

  return { place, status, deniedBefore, locateDevice, selectCity, ensureNearby };
}
