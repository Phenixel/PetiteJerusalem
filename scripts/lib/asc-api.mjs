/**
 * Client App Store Connect minimal, partagé par les scripts de release
 * (appstore-listing, asc-submit, asc-screenshots) : JWT ES256 signé avec la
 * clé d'API, et un `api()` qui rejoue les pannes passagères d'Apple et met en
 * forme les erreurs de l'API.
 *
 * Le jeton Apple vit 20 minutes au maximum, mais un script peut durer plus
 * longtemps (asc-submit attend le traitement du build, jusqu'à 45 minutes) :
 * le client re-signe donc un jeton frais toutes les 10 minutes.
 *
 * asc-auth-check.mjs garde volontairement sa propre copie de la signature :
 * sa raison d'être est de diagnostiquer chaque étape séparément (clé
 * illisible, Key ID ou Issuer ID erronés, clé révoquée) avec un message
 * dédié, là où ce client suppose des identifiants sains.
 */
import { createPrivateKey, sign as cryptoSign } from "node:crypto";
import { RETRY_ATTEMPTS, withRetry } from "./asc-retry.mjs";

const base64url = (input) =>
  Buffer.from(input).toString("base64").replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

/**
 * États dans lesquels les métadonnées d'une version App Store (textes,
 * captures, build attaché) sont encore modifiables. WAITING_FOR_REVIEW n'en
 * fait pas partie : l'API répond 409 STATE_ERROR.
 */
export const EDITABLE_STATES = [
  "PREPARE_FOR_SUBMISSION",
  "DEVELOPER_REJECTED",
  "REJECTED",
  "METADATA_REJECTED",
  "INVALID_BINARY",
];

/** `appStoreState` est déprécié depuis l'API 3.3 au profit d'`appVersionState`. */
export const versionState = (v) => v.attributes.appVersionState ?? v.attributes.appStoreState;

/**
 * The App Store Connect app whose bundle id is exactly `bundleId`, or null.
 *
 * Apple's `filter[bundleId]` also returns the apps whose bundle id extends
 * it: the production one (`fr.petitejerusalem.app`) brings back the staging
 * app (`fr.petitejerusalem.app.staging`) as well, sometimes first. Taking
 * the first entry sent the listing of tag v4.0.0 to the staging app.
 */
export async function findApp(api, bundleId) {
  const apps = await api("GET", `/v1/apps?filter[bundleId]=${encodeURIComponent(bundleId)}`);
  return apps.data.find((entry) => entry.attributes?.bundleId === bundleId) ?? null;
}

/**
 * Le texte d'une réponse d'erreur de l'API, raisons détaillées comprises.
 *
 * Quand Apple refuse une version entière (le 409 de la soumission à l'examen),
 * `detail` se contente de « please check associated errors to see why » : la
 * vraie raison (un champ obligatoire vide, une série de captures manquante)
 * est rangée dans `meta.associatedErrors`, par ressource. Sans elle, le
 * journal ne disait rien d'utile (tag v3.10.8).
 */
export function describeAscErrors(json, text) {
  if (!Array.isArray(json?.errors)) return text;
  return json.errors
    .flatMap((error) => [
      `${error.title} : ${error.detail}`,
      ...Object.values(error.meta?.associatedErrors ?? {})
        .flat()
        .map((reason) => `  ${reason.title ?? reason.code} : ${reason.detail ?? ""}`.trimEnd()),
    ])
    .join("\n  ");
}

/**
 * Fabrique le client. Les identifiants sont nettoyés ici (les secrets collés
 * dans l'interface GitHub embarquent facilement un blanc ou un retour à la
 * ligne, et le PEM peut arriver en une ligne avec des « \n » littéraux).
 *
 * `sleep` ne sert qu'aux tests, pour rejouer une panne sans attendre.
 */
export function createAscClient({ keyId, issuerId, privateKeyPem, sleep }) {
  const kid = keyId.trim();
  const iss = issuerId.trim();
  const key = createPrivateKey(privateKeyPem.replaceAll("\\n", "\n"));

  let cachedToken = null;
  let cachedAt = 0;
  function token() {
    if (cachedToken && Date.now() - cachedAt < 10 * 60 * 1000) return cachedToken;
    const now = Math.floor(Date.now() / 1000);
    const header = { alg: "ES256", kid, typ: "JWT" };
    const payload = { iss, iat: now, exp: now + 20 * 60, aud: "appstoreconnect-v1" };
    const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
    // JOSE attend la signature ECDSA au format brut R||S, pas le DER d'OpenSSL.
    const signature = cryptoSign("sha256", Buffer.from(signingInput), {
      key,
      dsaEncoding: "ieee-p1363",
    });
    cachedToken = `${signingInput}.${base64url(signature)}`;
    cachedAt = Date.now();
    return cachedToken;
  }

  /**
   * One request, without retry. On an HTTP error, throws an Error carrying
   * `status` (HTTP code) and `body` (the API's JSON), so that callers tell the
   * expected 409s from real failures.
   */
  async function send(method, path, { headers, body } = {}) {
    const response = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
      method,
      headers: { Authorization: `Bearer ${token()}`, ...headers },
      ...(body ? { body } : {}),
    });
    if (response.ok) return response;
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // An error page, or nothing, rather than an API answer.
    }
    const error = new Error(
      `${method} ${path} → ${response.status}\n  ${describeAscErrors(json, text)}`,
    );
    error.status = response.status;
    error.body = json;
    throw error;
  }

  async function request(method, path, body) {
    const response = await send(
      method,
      path,
      body
        ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
        : undefined,
    );
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  /** Replays a call when Apple is down, saying so. */
  const retried = (method, path, call) =>
    withRetry(call, {
      ...(sleep ? { sleep } : {}),
      onFailure: (error, attempt) => {
        console.warn(
          `asc-api: ${method} ${path} a échoué (${error.status ?? "sans réponse"}), ` +
            `nouvelle tentative ${attempt}/${RETRY_ATTEMPTS}`,
        );
      },
    });

  /**
   * Appel API App Store Connect, rejoué quand Apple tombe (5xx, 429, pas de
   * réponse), même règle que la signature (scripts/lib/asc-retry.mjs). Seuls
   * GET et DELETE le sont : les rejouer ne coûte rien. Un POST ou un PATCH
   * rejoué pourrait créer en double, ou soumettre deux fois.
   *
   * Le tag v3.10.8 est mort faute de ce rejeu : un 500 « UNEXPECTED_ERROR »
   * sur une simple lecture a coupé appstore-listing.mjs juste après la
   * création de la version, avant qu'il en écrive les « Nouveautés », et
   * Apple a refusé la soumission d'une version incomplète.
   */
  async function api(method, path, body) {
    if (method !== "GET" && method !== "DELETE") return request(method, path, body);
    return retried(method, path, () => request(method, path, body));
  }

  /**
   * A report of the API (gzip), as bytes: its answer is not JSON.
   *
   * @param {string} path
   * @returns {Promise<Buffer>}
   */
  const download = (path) =>
    retried("GET", path, async () => {
      const response = await send("GET", path, { headers: { Accept: "application/a-gzip" } });
      return Buffer.from(await response.arrayBuffer());
    });

  return { api, download };
}
