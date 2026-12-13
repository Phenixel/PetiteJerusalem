#!/usr/bin/env node
/**
 * Signature iOS en CI : fabrique un certificat de distribution et les profils
 * « App Store » via l'API App Store Connect, les installe sur le runner. Deux
 * profils : celui de l'app, et celui de l'extension de widgets, qui a son
 * propre App ID (fr.petitejerusalem.app.PjWidgets). Les profils sont détruits
 * en fin de run ; le certificat, NON, voir plus bas.
 *
 * Pourquoi ne pas laisser xcodebuild signer tout seul (-allowProvisioningUpdates) :
 * `xcodebuild archive` en signature AUTOMATIQUE réclame un profil de
 * *développement* (« No profiles for 'fr.petitejerusalem.app' were found:
 * Xcode couldn't find any iOS App Development provisioning profiles »), et un
 * profil de développement exige au moins un appareil enregistré dans l'équipe.
 * Le compte est un compte individuel sans appareil : impasse. Forcer
 * CODE_SIGN_IDENTITY="Apple Distribution" par-dessus le mode automatique ne
 * marche pas non plus, Xcode refuse le mélange (« has conflicting
 * provisioning settings ») sur la cible App *et* sur chaque paquet SPM.
 *
 * D'où la signature MANUELLE : un profil « App Store » n'a besoin d'aucun
 * appareil.
 *
 * QUAND LE CERTIFICAT DU RUN EST RÉVOQUÉ, ET QUAND IL SURVIT
 * Il était autrefois révoqué à tous les coups, en pariant qu'« Apple re-signe
 * tout ce qui passe par TestFlight et l'App Store ». C'est faux pour l'examen :
 * Apple re-valide la signature D'ORIGINE au moment de la soumission. Le build
 * 3.7.3 (3070300) a été accepté par TestFlight le 17 août 2026, installé et
 * testé, puis rejeté dès sa mise en file d'examen : « ITMS-90035: Invalid
 * Signature », parce que son certificat avait été révoqué quelques minutes
 * après l'envoi. Un certificat doit donc survivre à tout binaire signé avec
 * lui tant que celui-ci est en examen ou en vente. Seul le profil est
 * éphémère en toutes circonstances : le recréer est sans conséquence.
 *
 * But Apple caps the distribution certificates of an account, in practice at
 * two (CERTIFICATE_QUOTA in scripts/lib/certificate-quota.mjs gives the
 * evidence), and keeping them all ended up blocking tag v3.7.8: "You already
 * have a current Distribution certificate". Three mechanisms keep the account
 * under the quota without ever touching a certificate still in use:
 *   --cleanup révoque le certificat du run si rien n'est parti chez Apple
 *     (échec avant l'envoi, run de debug) : il ne signe alors aucun binaire.
 *     C'est la variable IOS_BUILD_UPLOADED, posée par deploy-ios.yml juste
 *     après l'envoi sur TestFlight, qui distingue les deux cas ;
 *   --cleanup CONSERVE au contraire le profil quand le binaire est parti : son
 *     nom porte le numéro de build et il référence le certificat signataire.
 *     Ce marqueur est la seule trace du lien entre un certificat et ce qu'il a
 *     signé, l'API App Store Connect ne le donnant pas ;
 *   --setup, à chaque run, révoque les certificats dont plus aucun binaire ne
 *     dépend : marqueur à l'appui quand il existe, déduction par les dates
 *     sinon. Qui peut partir se décide dans scripts/lib/certificate-quota.mjs,
 *     testé sans réseau ni macOS ; si rien n'est libérable et que le quota est
 *     plein, le run échoue avec la liste des certificats et la raison qui
 *     retient chacun.
 *
 * Staging suit la même règle. On a cru un temps qu'un build de « PJ Staging »,
 * qui ne va jamais à l'examen, pouvait perdre son certificat dès l'envoi :
 * TestFlight l'avait bien gardé pour 3.7.3. Mais Apple vérifie aussi la
 * signature pendant le traitement qui suit l'envoi, et le build de staging 141
 * (3.10.12) a été rejeté le 16 octobre 2026, « ITMS-90721: Certificate
 * Revoked », son certificat révoqué une seconde après l'envoi. Le certificat
 * d'un build de staging vit donc jusqu'à la fin de ce traitement, marqueur à
 * l'appui (« PetiteJerusalem CI staging build 141 »), puis part au --setup
 * suivant.
 *
 * Rien n'est stocké dans le repo : ni .p12, ni profil, ni mot de passe.
 *
 * PERSISTENT CERTIFICATE (preferred)
 * A certificate per run means one revocation email from Apple per build,
 * every time the quota is trimmed, which reads like an attack on the
 * account. When the IOS_DISTRIBUTION_P12 and IOS_DISTRIBUTION_P12_PASSWORD
 * secrets hold a distribution certificate and its private key, every run
 * signs with that one: no certificate is created, it is never revoked, and
 * the pruning above only clears the certificates left by earlier runs. The
 * app profile is then deleted at cleanup like the others, since a deleted
 * profile does not invalidate a signed binary and no marker is needed.
 * Create the certificate once, on your own machine, with
 * `--new-persistent-certificate` (see docs/ios-ci-cd.md). It expires after a
 * year: setup warns 30 days before, and fails once it has expired or been
 * revoked. Without those secrets, the per-run behavior above is unchanged.
 *
 * Usage :
 *   ASC_KEY_ID=… ASC_ISSUER_ID=… ASC_PRIVATE_KEY=… IOS_DEVELOPMENT_TEAM=… \
 *     IOS_BUILD_NUMBER=3070800 node scripts/ios-signing.mjs --setup
 *   … node scripts/ios-signing.mjs --cleanup     (idempotent, ne casse jamais le run)
 *   ASC_KEY_ID=… ASC_ISSUER_ID=… ASC_PRIVATE_KEY=… \
 *     node scripts/ios-signing.mjs --new-persistent-certificate
 *                                creates the persistent certificate and writes
 *                                its .p12 in the current folder
 *
 * --setup écrit dans $GITHUB_ENV (lues ensuite par scripts/setup-ios.mjs et
 * par l'export de l'IPA) :
 *   IOS_PROVISIONING_PROFILE     nom du profil de l'app (PROVISIONING_PROFILE_SPECIFIER)
 *   IOS_WIDGET_PROVISIONING_PROFILE  celui de l'extension de widgets
 *   IOS_WATCH_PROVISIONING_PROFILE   celui de l'app Apple Watch
 *   IOS_CODE_SIGN_IDENTITY       nom complet de l'identité de signature
 *   IOS_SIGNING_CERTIFICATE_ID   id ASC du certificat (--cleanup ne le révoque
 *                                que si le run n'a rien envoyé, cf. plus haut) ;
 *                                never set with a persistent certificate
 *   IOS_SIGNING_PERSISTENT       "1" when the run signs with the persistent
 *                                certificate, so that --cleanup keeps no marker
 *   IOS_SIGNING_PROFILE_ID       id ASC du profil de l'app, pour --cleanup (qui
 *                                ne le supprime que si le run n'a rien envoyé)
 *   IOS_WIDGET_SIGNING_PROFILE_ID  id ASC du profil de l'extension, toujours
 *                                supprimé au nettoyage : le marqueur du
 *                                certificat, c'est celui de l'app
 *   IOS_WATCH_SIGNING_PROFILE_ID   id ASC du profil de l'app de montre, idem
 *   IOS_SIGNING_KEYCHAIN         trousseau temporaire, pour --cleanup
 */
import { execFileSync } from "node:child_process";
import { createPrivateKey, randomBytes, sign as cryptoSign } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { RETRY_ATTEMPTS, withRetry } from "./lib/asc-retry.mjs";
import {
  CERTIFICATE_QUOTA,
  certificateWithContent,
  distributionCertificates,
  protectedUploads,
  revocableCertificates,
  settledStagingBuilds,
  stagingBuildKey,
  stagingUploads,
} from "./lib/certificate-quota.mjs";
import { ENV, ENVIRONMENTS } from "./lib/environments.mjs";
import { APP_GROUP, WIDGET_TARGET } from "./lib/xcode-widgets.mjs";
import { WATCH_BUNDLE_SUFFIX } from "./lib/xcode-watch.mjs";

// Celui de l'environnement visé (PJ_ENV) : l'app de staging, « PJ Staging »,
// a son propre App ID et sa propre fiche App Store Connect (docs/staging.md).
const BUNDLE_ID = ENV.appId;
// Un run de staging ne publie que sur TestFlight, jamais à l'examen : son
// certificat ne vit que le temps du traitement Apple (cf. l'en-tête), et son
// marqueur porte « staging » pour ne pas passer pour un binaire de production.
const IS_STAGING = ENV.name === "staging";
// Les builds de staging qu'Apple traite encore retiennent aussi leur
// certificat, d'où l'inventaire de cette app-là, quel que soit le run.
const STAGING_BUNDLE_ID = ENVIRONMENTS.staging.appId;
// Les binaires qu'Apple regarde encore, et dont il faut garder les
// certificats, sont ceux de l'app de PRODUCTION, quel que soit le run : un run
// de staging qui ne regarderait que sa propre app jugerait révocable le
// certificat d'une version de production en examen.
const PRODUCTION_BUNDLE_ID = ENVIRONMENTS.production.appId;
// L'extension de widgets est un binaire à part, avec son App ID et son profil
// (docs/app-widgets.md).
const WIDGET_BUNDLE_ID = `${BUNDLE_ID}.${WIDGET_TARGET}`;
// L'app de montre aussi : elle est embarquée dans l'IPA, mais c'est une
// application à part entière, avec son App ID et son profil (docs/app-watch.md).
const WATCH_BUNDLE_ID = `${BUNDLE_ID}.${WATCH_BUNDLE_SUFFIX}`;
// L'app de montre n'entre dans le binaire que quand la fiche App Store a ses
// captures d'Apple Watch : sans elles, Apple refuse la version à l'examen.
// Même variable de repo que la montre Wear OS côté Play, voir
// docs/app-watch.md et scripts/setup-ios.mjs. Sans App ID ni profil de
// montre, la cible n'est pas écrite dans le pbxproj, et réciproquement.
const SHIP_WATCH_APPS = process.env.SHIP_WATCH_APPS?.trim().toLowerCase() === "true";
// Préfixe reconnaissable : --setup fait le ménage des profils laissés par un
// run interrompu avant son étape de nettoyage.
const PROFILE_PREFIX = "PetiteJerusalem CI";
// Le profil d'un run qui a envoyé son binaire n'est PAS supprimé : son nom
// porte le numéro de build et il référence le certificat signataire, ce que
// l'API ne dit nulle part ailleurs. C'est ce marqueur qui permet, aux runs
// suivants, de révoquer un certificat en sachant exactement ce qu'il a signé.
// Celui d'un build de staging porte « staging » : son numéro ne doit pas
// pouvoir passer pour celui d'un binaire de production.
const markerName = (buildNumber) => `${PROFILE_PREFIX} ${IS_STAGING ? "staging " : ""}build ${buildNumber}`;
const MARKER_PATTERN = new RegExp(`^${PROFILE_PREFIX} build (\\d+)$`);
const STAGING_MARKER_PATTERN = new RegExp(`^${PROFILE_PREFIX} staging build (\\d+)$`);
/**
 * Le build qu'un profil marque, sous la clé des envois de
 * scripts/lib/certificate-quota.mjs, ou undefined s'il n'est pas un marqueur.
 *
 * @param {string} name
 * @returns {string | undefined}
 */
function markedBuild(name) {
  const production = MARKER_PATTERN.exec(name)?.[1];
  if (production) return production;
  const staging = STAGING_MARKER_PATTERN.exec(name)?.[1];
  return staging && stagingBuildKey(staging);
}
const buildNumber = process.env.IOS_BUILD_NUMBER?.trim();
// Capacités que les profils doivent couvrir, sous peine d'échec de signature
// (« doesn't match the entitlements file »). En signature automatique, Xcode
// les activait lui-même sur l'App ID ; en manuel, c'est à nous. La capacité
// doit être active sur l'App ID AVANT la création du profil.
// ASSOCIATED_DOMAINS : les liens du site ouvrent l'app (docs/app-links.md).
// APP_GROUPS : l'app et son extension de widgets se parlent par là, et par là
// seulement. Activer la capacité est tout ce que l'API sait faire : créer le
// groupe et l'attacher aux deux App ID reste une manipulation manuelle, une
// fois pour toutes, dans le portail Apple. C'est pourquoi les profils sont
// relus plus bas : mieux vaut échouer ici, en une phrase, qu'un quart d'heure
// plus tard sur un message de codesign.
const CAPABILITIES = ["PUSH_NOTIFICATIONS", "APPLE_ID_AUTH", "ASSOCIATED_DOMAINS", "APP_GROUPS"];
const WIDGET_CAPABILITIES = ["APP_GROUPS"];

const mode = process.argv.includes("--cleanup")
  ? "cleanup"
  : process.argv.includes("--new-persistent-certificate")
    ? "new-persistent-certificate"
    : "setup";
const isCleanup = mode === "cleanup";

// The persistent certificate and its private key, as a base64 .p12 (see the
// header). Both secrets or neither: half of them is a setup mistake, and
// signing with a fresh certificate instead would hide it.
const persistentP12 = process.env.IOS_DISTRIBUTION_P12?.replace(/\s+/g, "") ?? "";
const persistentP12Password = process.env.IOS_DISTRIBUTION_P12_PASSWORD ?? "";
const usesPersistentCertificate = Boolean(persistentP12);
if (mode === "setup" && Boolean(persistentP12) !== Boolean(persistentP12Password)) {
  console.error(
    "ios-signing: IOS_DISTRIBUTION_P12 and IOS_DISTRIBUTION_P12_PASSWORD go together, only one is set",
  );
  process.exit(1);
}

const keyId = process.env.ASC_KEY_ID?.trim();
const issuerId = process.env.ASC_ISSUER_ID?.trim();
const privateKeyPem = process.env.ASC_PRIVATE_KEY;
if (!keyId || !issuerId || !privateKeyPem) {
  // Au nettoyage, l'absence de secrets ne doit pas transformer un run vert en
  // rouge : il n'y a de toute façon rien à supprimer.
  if (isCleanup) process.exit(0);
  console.error("ios-signing: ASC_KEY_ID, ASC_ISSUER_ID et ASC_PRIVATE_KEY sont requis");
  process.exit(1);
}

// LibreSSL (/usr/bin/openssl sur macOS) produit un PKCS#12 que `security
// import` avale sans discuter ; l'OpenSSL 3 de Homebrew chiffre par défaut
// avec des algorithmes que le trousseau lit mal selon les versions.
const OPENSSL = existsSync("/usr/bin/openssl") ? "/usr/bin/openssl" : "openssl";

/** execFileSync avec sortie texte ; les secrets ne transitent jamais par un shell. */
function run(cmd, args, { allowFailure = false } = {}) {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    if (allowFailure) return null;
    const detail = [error.stdout, error.stderr].filter(Boolean).join("\n").trim();
    throw new Error(`${cmd} ${args[0] ?? ""} a échoué\n  ${detail || error.message}`);
  }
}

// --- API App Store Connect --------------------------------------------------
const base64url = (input) =>
  Buffer.from(input).toString("base64").replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

const now = Math.floor(Date.now() / 1000);
const header = { alg: "ES256", kid: keyId, typ: "JWT" };
const payload = { iss: issuerId, iat: now, exp: now + 20 * 60, aud: "appstoreconnect-v1" };
const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
const token = `${signingInput}.${base64url(
  cryptoSign("sha256", Buffer.from(signingInput), {
    key: createPrivateKey(privateKeyPem.replaceAll("\\n", "\n")),
    dsaEncoding: "ieee-p1363",
  }),
)}`;

async function request(method, path, body) {
  const response = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  const json = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const detail = json?.errors?.map((e) => `${e.title} : ${e.detail}`).join("\n  ") ?? text;
    const error = new Error(`${method} ${path} → ${response.status}\n  ${detail}`);
    error.status = response.status;
    error.body = json;
    throw error;
  }
  return json;
}

/**
 * Un appel à l'API, rejoué quand Apple tombe en panne passagère.
 *
 * Only GET and DELETE are replayed as a matter of course: doing them twice
 * costs nothing. A POST is not: it would create a second copy of what it may
 * just have created, and one certificate too many fills a quota that only
 * holds two. The creations that must survive a 500 take care of it
 * themselves, by first reading again what Apple did: see createProfile.
 */
async function api(method, path, body) {
  const idempotent = method === "GET" || method === "DELETE";
  if (!idempotent) return request(method, path, body);
  return withRetry(() => request(method, path, body), {
    onFailure: (error, attempt) => {
      console.warn(
        `ios-signing: ⚠️ ${method} ${path} a échoué (${error.status ?? "sans réponse"}), ` +
          `nouvelle tentative ${attempt}/${RETRY_ATTEMPTS}`,
      );
    },
  });
}

/** Expose une valeur aux étapes suivantes du job (no-op hors GitHub Actions). */
function exportEnv(name, value) {
  process.env[name] = value;
  if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `${name}=${value}\n`);
}

const workDir = process.env.RUNNER_TEMP || tmpdir();
const keychainPath = join(workDir, "petitejerusalem-signing.keychain-db");

/** Whether this openssl is LibreSSL, whose PKCS#12 output the keychain reads as is. */
const isLibreSsl = () => /LibreSSL/i.test(run(OPENSSL, ["version"]) ?? "");

// ---------------------------------------------------------------------------
// Persistent certificate: created once, on the owner's machine, never in CI.
// ---------------------------------------------------------------------------
// The private key is generated here and only ever leaves in the .p12 written
// to the current folder, which the owner stores as a GitHub secret and then
// deletes. Taking a quota slot is the point, so nothing is pruned here: when
// Apple refuses, its message names the quota and the owner decides which
// certificate goes.
if (mode === "new-persistent-certificate") {
  const outDir = process.cwd();
  const p12Out = join(outDir, "petitejerusalem-distribution.p12");
  if (existsSync(p12Out)) {
    console.error(`ios-signing: ${p12Out} already exists, move it away first`);
    process.exit(1);
  }
  const secret = randomBytes(24).toString("hex");
  const key = join(workDir, "persistent-key.pem");
  const csr = join(workDir, "persistent.csr");
  const cer = join(workDir, "persistent.cer");
  const pem = join(workDir, "persistent-cert.pem");
  try {
    run(OPENSSL, [
      "req",
      "-new",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      key,
      "-out",
      csr,
      "-subj",
      "/CN=Petite Jerusalem CI persistent/O=Petite Jerusalem/C=FR",
    ]);
    let created;
    try {
      created = await api("POST", "/v1/certificates", {
        data: {
          type: "certificates",
          attributes: { certificateType: "DISTRIBUTION", csrContent: readFileSync(csr, "utf8") },
        },
      });
    } catch (error) {
      if (error.status !== 403 && error.status !== 409) throw error;
      console.error(
        `ios-signing: Apple refuses a new distribution certificate, ${error.message}\n` +
          `  The quota (${CERTIFICATE_QUOTA}) is full. Revoke on developer.apple.com → Certificates one\n` +
          "  that no binary in review or on sale depends on, then run this again.",
      );
      for (const file of [key, csr]) rmSync(file, { force: true });
      process.exit(1);
    }
    writeFileSync(cer, Buffer.from(created.data.attributes.certificateContent, "base64"));
    run(OPENSSL, ["x509", "-inform", "DER", "-in", cer, "-out", pem]);
    // OpenSSL 3 encrypts a PKCS#12 with algorithms some keychains read badly:
    // the SHA1/3DES ones are what `security import` has always accepted.
    const compat = isLibreSsl()
      ? []
      : ["-certpbe", "PBE-SHA1-3DES", "-keypbe", "PBE-SHA1-3DES", "-macalg", "sha1"];
    run(OPENSSL, [
      "pkcs12",
      "-export",
      ...compat,
      "-inkey",
      key,
      "-in",
      pem,
      "-out",
      p12Out,
      "-name",
      "Petite Jerusalem CI",
      "-passout",
      `pass:${secret}`,
    ]);
    console.log(
      `ios-signing: distribution certificate ${created.data.id} created, ` +
        `expires on ${created.data.attributes.expirationDate}\n` +
        `  .p12 written to ${p12Out}\n\n` +
        "  Store it as two repository secrets, then delete the file:\n" +
        `    base64 -i ${p12Out} | gh secret set IOS_DISTRIBUTION_P12\n` +
        `    gh secret set IOS_DISTRIBUTION_P12_PASSWORD --body ${secret}\n` +
        `    rm ${p12Out}`,
    );
  } finally {
    for (const file of [key, csr, cer, pem]) rmSync(file, { force: true });
  }
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Nettoyage : supprime le profil, le trousseau, et le certificat du run si
// celui-ci n'a envoyé aucun binaire.
// ---------------------------------------------------------------------------
// Révoquer le certificat d'un binaire déjà envoyé invaliderait sa signature
// dès qu'Apple la re-valide à la soumission à l'examen (ITMS-90035) : c'est
// IOS_BUILD_UPLOADED qui tranche, l'en-tête du fichier détaille le cas.
if (isCleanup) {
  // Staging compris : Apple vérifie la signature pendant le traitement qui
  // suit l'envoi, examen ou pas (ITMS-90721 sur le build de staging 141,
  // cf. l'en-tête).
  const uploaded = Boolean(process.env.IOS_BUILD_UPLOADED);
  const profileId = process.env.IOS_SIGNING_PROFILE_ID;
  // With the persistent certificate, nothing is ever revoked, so the profile
  // marks nothing worth keeping: it goes like the others.
  const keepsMarker = uploaded && !process.env.IOS_SIGNING_PERSISTENT;
  if (profileId && keepsMarker) {
    // Le profil devient le marqueur du binaire envoyé : il dit au prochain run
    // quel certificat a signé quel build. Il sera supprimé, avec le
    // certificat, quand ce build n'attendra plus rien d'Apple.
    console.log(`ios-signing: profil « ${process.env.IOS_PROVISIONING_PROFILE} » conservé, il marque le binaire envoyé`);
  } else if (profileId) {
    try {
      await api("DELETE", `/v1/profiles/${profileId}`);
      console.log("ios-signing: profil supprimé côté Apple");
    } catch (error) {
      // Un nettoyage raté ne doit pas masquer le résultat du run : le pire cas
      // est un profil de trop, que le run suivant supprimera de toute façon.
      console.warn(`ios-signing: ⚠️ profil non supprimé, ${error.message}`);
    }
  }
  // Le profil de l'extension part dans tous les cas : c'est celui de l'app qui
  // sert de marqueur (nom porteur du numéro de build, certificat référencé),
  // et un profil supprimé côté Apple n'invalide pas un binaire déjà signé.
  for (const [label, id] of [
    ["l'extension de widgets", process.env.IOS_WIDGET_SIGNING_PROFILE_ID],
    ["l'app de montre", process.env.IOS_WATCH_SIGNING_PROFILE_ID],
  ]) {
    if (!id) continue;
    try {
      await api("DELETE", `/v1/profiles/${id}`);
      console.log(`ios-signing: profil de ${label} supprimé côté Apple`);
    } catch (error) {
      console.warn(`ios-signing: ⚠️ profil de ${label} non supprimé, ${error.message}`);
    }
  }
  const runCertificateId = process.env.IOS_SIGNING_CERTIFICATE_ID;
  if (runCertificateId && uploaded) {
    console.log(
      `ios-signing: certificat ${runCertificateId} conservé, il signe un binaire qu'Apple regarde encore`,
    );
  } else if (runCertificateId) {
    // Aucun binaire n'est parti chez Apple : ce certificat ne signe rien que
    // qui que ce soit re-validera, et le garder mangerait une place du quota
    // pendant un an. Seul l'IPA archivé dans l'onglet Actions devient
    // inutilisable pour un envoi manuel ; il faut alors relancer le run.
    try {
      await api("DELETE", `/v1/certificates/${runCertificateId}`);
      console.log(`ios-signing: certificat ${runCertificateId} révoqué, le run n'a envoyé aucun binaire`);
    } catch (error) {
      console.warn(`ios-signing: ⚠️ certificat ${runCertificateId} non révoqué, ${error.message}`);
    }
  }
  const keychain = process.env.IOS_SIGNING_KEYCHAIN || keychainPath;
  if (existsSync(keychain)) {
    run("security", ["delete-keychain", keychain], { allowFailure: true });
    console.log("ios-signing: trousseau temporaire supprimé");
  }
  process.exit(0);
}

// ---------------------------------------------------------------------------
// 1. App ID et capacités
// ---------------------------------------------------------------------------
/** L'App ID d'un bundle id, ou null s'il n'existe pas encore. */
async function findBundleId(identifier) {
  const found = await api(
    "GET",
    `/v1/bundleIds?filter[identifier]=${encodeURIComponent(identifier)}&limit=200`,
  );
  // filter[identifier] est un « contains » côté Apple : on exige l'égalité.
  return found.data.find((entry) => entry.attributes.identifier === identifier) ?? null;
}

/** Active des capacités sur un App ID ; déjà actives, Apple le dit poliment. */
async function enableCapabilities(record, capabilities) {
  for (const capabilityType of capabilities) {
    try {
      await api("POST", "/v1/bundleIdCapabilities", {
        data: {
          type: "bundleIdCapabilities",
          attributes: { capabilityType },
          relationships: { bundleId: { data: { type: "bundleIds", id: record.id } } },
        },
      });
      console.log(`ios-signing: capacité ${capabilityType} activée sur ${record.attributes.identifier}`);
    } catch (error) {
      // Capacité déjà active : c'est le cas nominal dès le deuxième run. Apple
      // répond 409, ou 400 avec « already exists » selon les endpoints.
      const alreadyThere =
        error.status === 409 || (error.status === 400 && /already|exist/i.test(error.message));
      if (alreadyThere) {
        console.log(`ios-signing: capacité ${capabilityType} déjà active sur ${record.attributes.identifier}`);
      } else throw error;
    }
  }
}

const bundleIdRecord = await findBundleId(BUNDLE_ID);
if (!bundleIdRecord) {
  console.error(
    `ios-signing: aucun App ID « ${BUNDLE_ID} » dans le compte développeur.\n` +
      "  Le créer sur developer.apple.com → Certificates, Identifiers & Profiles → Identifiers.",
  );
  process.exit(1);
}
console.log(`ios-signing: App ID ${BUNDLE_ID} (${bundleIdRecord.id})`);
await enableCapabilities(bundleIdRecord, CAPABILITIES);

// L'App ID de l'extension de widgets. Celui-là, l'API sait le créer : c'est
// un identifiant ordinaire. Seul l'App Group lui-même échappe à l'API, d'où
// la relecture des profils, plus bas.
let widgetBundleIdRecord = await findBundleId(WIDGET_BUNDLE_ID);
if (!widgetBundleIdRecord) {
  const created = await api("POST", "/v1/bundleIds", {
    data: {
      type: "bundleIds",
      attributes: {
        identifier: WIDGET_BUNDLE_ID,
        // Apple n'accepte ici que des lettres, chiffres et espaces.
        name: "Petite Jerusalem Widgets",
        platform: "IOS",
      },
    },
  });
  widgetBundleIdRecord = created.data;
  console.log(`ios-signing: App ID ${WIDGET_BUNDLE_ID} créé (${widgetBundleIdRecord.id})`);
} else {
  console.log(`ios-signing: App ID ${WIDGET_BUNDLE_ID} (${widgetBundleIdRecord.id})`);
}
await enableCapabilities(widgetBundleIdRecord, WIDGET_CAPABILITIES);

// L'App ID de l'app de montre. Aucune capacité à activer : elle ne parle qu'au
// téléphone, par WatchConnectivity, qui n'en demande aucune. Apple range les
// App ID watchOS sous la plateforme iOS, comme ceux des extensions.
let watchBundleIdRecord = null;
if (SHIP_WATCH_APPS) {
  watchBundleIdRecord = await findBundleId(WATCH_BUNDLE_ID);
  if (!watchBundleIdRecord) {
    const created = await api("POST", "/v1/bundleIds", {
      data: {
        type: "bundleIds",
        attributes: {
          identifier: WATCH_BUNDLE_ID,
          // Apple n'accepte ici que des lettres, chiffres et espaces.
          name: "Petite Jerusalem Watch",
          platform: "IOS",
        },
      },
    });
    watchBundleIdRecord = created.data;
    console.log(`ios-signing: App ID ${WATCH_BUNDLE_ID} créé (${watchBundleIdRecord.id})`);
  } else {
    console.log(`ios-signing: App ID ${WATCH_BUNDLE_ID} (${watchBundleIdRecord.id})`);
  }
} else {
  console.log("ios-signing: App ID de la montre laissé de côté (SHIP_WATCH_APPS absent)");
}

/**
 * Le ménage des certificats, à chaque run et pas seulement quand le quota est
 * atteint : tout certificat dont plus aucun binaire ne dépend part, ce qui
 * laisse toujours une place d'avance. La décision est dans
 * scripts/lib/certificate-quota.mjs ; ici, les appels à Apple. Un inventaire
 * impossible ne révoque rien du tout : mieux vaut un run rouge qu'une
 * signature invalidée sous un binaire en examen.
 */
async function pruneCertificates(certificates, signedBuilds, persistentId) {
  let revocable;
  try {
    const apps = await api("GET", `/v1/apps?filter[bundleId]=${PRODUCTION_BUNDLE_ID}`);
    // Égalité exigée, comme pour les App ID : si le filtre d'Apple se
    // contentait d'un « contains », celui de production rendrait aussi l'app
    // de staging, dont le bundle id le prolonge.
    const app = apps.data.find((entry) => entry.attributes?.bundleId === PRODUCTION_BUNDLE_ID);
    if (!app) throw new Error(`aucune app ${PRODUCTION_BUNDLE_ID} dans App Store Connect`);
    const stagingApps = await api("GET", `/v1/apps?filter[bundleId]=${STAGING_BUNDLE_ID}`);
    const stagingApp = stagingApps.data.find((entry) => entry.attributes?.bundleId === STAGING_BUNDLE_ID);
    const [versions, builds, stagingBuilds] = await Promise.all([
      api("GET", `/v1/apps/${app.id}/appStoreVersions?limit=20&include=build`),
      api("GET", `/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=5`),
      // Sans app de staging dans App Store Connect, aucun build à protéger.
      stagingApp
        ? api("GET", `/v1/builds?filter[app]=${stagingApp.id}&sort=-uploadedDate&limit=10`)
        : { data: [] },
    ]);
    const uploads = [...protectedUploads(versions, builds), ...stagingUploads(stagingBuilds)];
    revocable = revocableCertificates(
      certificates,
      uploads,
      signedBuilds,
      settledStagingBuilds(stagingBuilds),
      persistentId,
    );
  } catch (error) {
    console.warn(`ios-signing: ⚠️ inventaire des binaires impossible, aucun certificat révoqué, ${error.message}`);
    return;
  }
  for (const certificate of revocable) {
    try {
      await api("DELETE", `/v1/certificates/${certificate.id}`);
      certificate.revoked = true;
      console.log(
        `ios-signing: certificat ${certificate.id} révoqué, plus aucun binaire qu'Apple regarde encore n'en dépend`,
      );
    } catch (error) {
      console.warn(`ios-signing: ⚠️ certificat ${certificate.id} non révoqué, ${error.message}`);
    }
  }
  for (const certificate of certificates) {
    if (certificate.keptFor) console.log(`ios-signing: certificat ${certificate.id} conservé, ${certificate.keptFor}`);
  }
}

// ---------------------------------------------------------------------------
// 2. Certificat de distribution (clé privée générée ici, jamais transmise)
// ---------------------------------------------------------------------------
const password = randomBytes(24).toString("hex");
const keyPath = join(workDir, "signing-key.pem");
const csrPath = join(workDir, "signing.csr");
const cerPath = join(workDir, "signing.cer");
const pemPath = join(workDir, "signing-cert.pem");
const p12Path = join(workDir, "signing.p12");

// No key pair to generate when the run signs with the persistent certificate.
if (!usesPersistentCertificate) {
  run(OPENSSL, [
    "req",
    "-new",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    keyPath,
    "-out",
    csrPath,
    "-subj",
    "/CN=Petite Jerusalem CI/O=Petite Jerusalem/C=FR",
  ]);
}

// Apple caps the distribution certificates of the account and the one of a run
// outlives it (see the header): without this cleaning, a tag ends up failing
// on "You already have a current Distribution certificate", which is what
// happened to tag v3.7.8.
//
// Les profils marqueurs sont lus d'abord : ils disent quel certificat a signé
// quel build, et ce sont eux qui rendent la révocation sûre. `include` peuple
// la relation, sans quoi l'API ne rend que des liens.
const profiles = await api("GET", "/v1/profiles?limit=200&include=certificates").catch((error) => {
  console.warn(`ios-signing: ⚠️ profils illisibles, provenance des certificats inconnue, ${error.message}`);
  return { data: [] };
});
/** @type {Map<string, string>} id de certificat vers numéro de build signé */
const signedBuilds = new Map();
for (const profile of profiles.data) {
  const signed = markedBuild(profile.attributes?.name ?? "");
  if (!signed) continue;
  for (const linked of profile.relationships?.certificates?.data ?? []) signedBuilds.set(linked.id, signed);
}

const certificateEntries = (
  await api("GET", "/v1/certificates?filter[certificateType]=DISTRIBUTION&limit=200")
).data;
const certificates = distributionCertificates(certificateEntries);

let certificateId;
// The .p12 password: the run's own for a per-run certificate, the one of the
// secret for the persistent certificate.
let p12Password = password;
if (usesPersistentCertificate) {
  // The certificate of the secret is found on the account by its content: a
  // revoked or expired one is no longer listed, and signing with it would
  // only fail later, at upload or at review.
  writeFileSync(p12Path, Buffer.from(persistentP12, "base64"));
  p12Password = persistentP12Password;
  run(OPENSSL, [
    "pkcs12",
    "-in",
    p12Path,
    "-clcerts",
    "-nokeys",
    "-passin",
    `pass:${p12Password}`,
    "-out",
    pemPath,
  ]);
  run(OPENSSL, ["x509", "-in", pemPath, "-outform", "DER", "-out", cerPath]);
  const entry = certificateWithContent(certificateEntries, readFileSync(cerPath));
  if (!entry) {
    console.error(
      "ios-signing: the IOS_DISTRIBUTION_P12 certificate is not an active distribution certificate\n" +
        "  of this account (revoked, expired, or from another team). Create a new one with\n" +
        "  `node scripts/ios-signing.mjs --new-persistent-certificate`, see docs/ios-ci-cd.md.",
    );
    process.exit(1);
  }
  certificateId = entry.id;
  const expiresAt = Date.parse(entry.attributes?.expirationDate ?? "");
  const daysLeft = Math.floor((expiresAt - Date.now()) / (24 * 60 * 60 * 1000));
  if (daysLeft < 30) {
    console.log(
      `::warning::The persistent distribution certificate expires in ${daysLeft} day(s), ` +
        "create a new one with --new-persistent-certificate (docs/ios-ci-cd.md)",
    );
  }
  // Never IOS_SIGNING_CERTIFICATE_ID here: --cleanup must not revoke it.
  exportEnv("IOS_SIGNING_PERSISTENT", "1");
  console.log(`ios-signing: persistent distribution certificate ${certificateId}, nothing created`);
  // Only the certificates left by earlier runs can go, once nothing depends on them.
  await pruneCertificates(certificates, signedBuilds, certificateId);
} else {
  await pruneCertificates(certificates, signedBuilds);

  let certificate;
  try {
    certificate = await api("POST", "/v1/certificates", {
      data: {
        type: "certificates",
        attributes: { certificateType: "DISTRIBUTION", csrContent: readFileSync(csrPath, "utf8") },
      },
    });
  } catch (error) {
    if (error.status === 403 || error.status === 409) {
      const remaining = certificates.filter((c) => !c.revoked);
      console.error(
        `ios-signing: Apple refuse de créer un certificat de distribution, ${error.message}\n` +
          `  ${remaining.length} certificat(s) de distribution occupent le quota (${CERTIFICATE_QUOTA}) :\n` +
          remaining
            .map(
              (c) =>
                `    ${c.id}  ${c.displayName}  expire le ${c.expiration}` +
                (c.keptFor ? `  (conservé, ${c.keptFor})` : ""),
            )
            .join("\n") +
          "\n  En révoquer un sur developer.apple.com → Certificates, une fois certain qu'aucun binaire" +
          "\n  signé avec lui n'est en examen ni en vente, puis relancer.",
      );
      process.exit(1);
    }
    throw error;
  }
  certificateId = certificate.data.id;
  // Écrit AVANT toute autre opération : si la suite échoue, l'étape de nettoyage
  // (if: always()) doit malgré tout pouvoir révoquer ce certificat.
  exportEnv("IOS_SIGNING_CERTIFICATE_ID", certificateId);
  console.log(`ios-signing: certificat de distribution créé (${certificateId})`);

  writeFileSync(cerPath, Buffer.from(certificate.data.attributes.certificateContent, "base64"));
  run(OPENSSL, ["x509", "-inform", "DER", "-in", cerPath, "-out", pemPath]);
  run(OPENSSL, [
    "pkcs12",
    "-export",
    "-inkey",
    keyPath,
    "-in",
    pemPath,
    "-out",
    p12Path,
    "-name",
    "Petite Jerusalem CI",
    "-passout",
    `pass:${password}`,
  ]);
}

// ---------------------------------------------------------------------------
// 3. Trousseau temporaire
// ---------------------------------------------------------------------------
if (existsSync(keychainPath)) run("security", ["delete-keychain", keychainPath], { allowFailure: true });
run("security", ["create-keychain", "-p", password, keychainPath]);
// -lut sans -l : pas de verrouillage pendant les 6 h que peut durer le job.
run("security", ["set-keychain-settings", "-lut", "21600", keychainPath]);
run("security", ["unlock-keychain", "-p", password, keychainPath]);
// La liste de recherche est remplacée, pas complétée : on réinjecte l'existant.
const searchList = run("security", ["list-keychains", "-d", "user"])
  .split("\n")
  .map((line) => line.trim().replace(/^"|"$/g, ""))
  .filter(Boolean)
  .filter((path) => path !== keychainPath);
run("security", ["list-keychains", "-d", "user", "-s", keychainPath, ...searchList]);
run("security", ["import", p12Path, "-k", keychainPath, "-P", p12Password, "-A"]);
// Sans cette liste de partition, codesign déclencherait une invite graphique
// (impossible sur un runner) au moment d'utiliser la clé privée.
run("security", ["set-key-partition-list", "-S", "apple-tool:,apple:,codesign:", "-s", "-k", password, keychainPath]);
exportEnv("IOS_SIGNING_KEYCHAIN", keychainPath);

// L'autorité intermédiaire d'Apple est normalement déjà dans le trousseau
// système du runner ; on la pose quand même pour que la chaîne du certificat
// soit complète quelle que soit l'image macOS.
try {
  const wwdr = await fetch("https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer");
  if (wwdr.ok) {
    const wwdrPath = join(workDir, "AppleWWDRCAG3.cer");
    writeFileSync(wwdrPath, Buffer.from(await wwdr.arrayBuffer()));
    run("security", ["import", wwdrPath, "-k", keychainPath, "-A"], { allowFailure: true });
  }
} catch {
  console.warn("ios-signing: ⚠️ autorité WWDR non téléchargée, on continue (elle est fournie par l'image macOS)");
}

for (const file of [keyPath, csrPath, cerPath, pemPath, p12Path]) rmSync(file, { force: true });

const identities = run("security", ["find-identity", "-v", "-p", "codesigning", keychainPath]);
// « 1) A1B2… "Apple Distribution: Yonathan Cardoso (98FSU96AH2)" »
const identity = identities.match(/"(Apple Distribution:[^"]+)"/)?.[1];
if (!identity) {
  console.error(
    `ios-signing: aucune identité « Apple Distribution » utilisable dans le trousseau.\n  ${identities.trim()}`,
  );
  process.exit(1);
}
exportEnv("IOS_CODE_SIGN_IDENTITY", identity);
console.log(`ios-signing: identité installée, ${identity}`);

// ---------------------------------------------------------------------------
// 4. Profil de provisionnement App Store
// ---------------------------------------------------------------------------
// Le nom porte le numéro de build : le profil restera en place si le binaire
// part chez Apple, et dira alors quel certificat l'a signé. Sans numéro de
// build (lancement hors CI), le profil est nommé sans marqueur, donc traité
// comme jetable.
const runSuffix = `${IS_STAGING ? "staging " : ""}${buildNumber ? `build ${buildNumber}` : (process.env.GITHUB_RUN_ID ?? Date.now())}`;
const profileName = buildNumber ? markerName(buildNumber) : `${PROFILE_PREFIX} ${runSuffix}`;
// Le profil de l'extension ne suit PAS le motif du marqueur : il est jetable,
// le lien certificat/binaire étant déjà porté par celui de l'app.
const widgetProfileName = `${PROFILE_PREFIX} widgets ${runSuffix}`;
// Celui de la montre non plus : même raison.
const watchProfileName = `${PROFILE_PREFIX} montre ${runSuffix}`;
const disposableProfileNames = new Set([widgetProfileName, watchProfileName]);

// Ne survivent que les marqueurs d'un certificat encore vivant. Partent : les
// profils d'un run tué avant son nettoyage, ceux dont le certificat vient
// d'être révoqué ou l'a été à la main, et l'homonyme de celui qu'on crée
// (re-run d'un même tag), Apple refusant deux profils de même nom.
const liveCertificateIds = new Set([
  certificateId,
  ...certificates.filter((c) => !c.revoked).map((c) => c.id),
]);
for (const stale of profiles.data) {
  const name = stale.attributes?.name ?? "";
  if (!name.startsWith(PROFILE_PREFIX)) continue;
  if (disposableProfileNames.has(name)) {
    // Homonyme d'un profil jetable qu'on s'apprête à créer (re-run d'un même
    // tag) : Apple refuse deux profils de même nom.
    await api("DELETE", `/v1/profiles/${stale.id}`).catch(() => {});
    console.log(`ios-signing: ancien profil « ${name} » supprimé`);
    continue;
  }
  const marks = Boolean(markedBuild(name)) && name !== profileName;
  const linked = stale.relationships?.certificates?.data ?? [];
  // A profile of the persistent certificate marks nothing: that certificate is
  // never revoked. One left by a run killed before its cleanup goes here.
  const keepsCertificate = (certificate) =>
    liveCertificateIds.has(certificate.id) &&
    !(usesPersistentCertificate && certificate.id === certificateId);
  if (marks && linked.some(keepsCertificate)) continue;
  await api("DELETE", `/v1/profiles/${stale.id}`).catch(() => {});
  console.log(`ios-signing: ancien profil « ${name} » supprimé`);
}

/** Le profil qui porte exactement ce nom, ou null. */
async function findProfileNamed(name) {
  // Le filtre par nom est le chemin court ; s'il déplaît à Apple, on relit la
  // liste entière, qui tient largement dans une page.
  const found = await api("GET", `/v1/profiles?filter[name]=${encodeURIComponent(name)}&limit=200`).catch(() =>
    api("GET", "/v1/profiles?limit=200"),
  );
  // Comme pour les App ID, le filtre d'Apple est un « contains » : on exige l'égalité.
  const match = found.data.find((entry) => entry.attributes?.name === name) ?? null;
  // La liste porte normalement le contenu du profil. Si Apple l'omettait, il
  // faudrait aller le chercher : sans lui, rien à écrire sur le runner, et le
  // rattrapage échouerait là où il est censé sauver le run.
  if (match && !match.attributes?.profileContent) {
    const full = await api("GET", `/v1/profiles/${match.id}`);
    return full.data;
  }
  return match;
}

/**
 * Crée un profil « App Store », l'installe sur le runner et rend son id.
 *
 * C'est la seule création que l'on rejoue après une panne d'Apple : un profil
 * de trop se supprime, alors qu'un certificat de trop mange une place du
 * quota. Encore faut-il savoir ce que le 500 a laissé derrière lui, car Apple
 * fabrique parfois le profil AVANT d'échouer à le renvoyer ; sans cette
 * relecture par le nom, la tentative suivante buterait sur l'unicité du nom et
 * le run mourrait pour de bon.
 *
 * Xcode 16+ lit le second dossier ; les outils en ligne de commande plus
 * anciens lisent le premier. Les deux coûtent un fichier.
 */
async function createProfile(name, bundleRecord) {
  const created = await withRetry(
    () =>
      api("POST", "/v1/profiles", {
        data: {
          type: "profiles",
          attributes: { name, profileType: "IOS_APP_STORE" },
          relationships: {
            bundleId: { data: { type: "bundleIds", id: bundleRecord.id } },
            certificates: { data: [{ type: "certificates", id: certificateId }] },
          },
        },
      }),
    {
      onFailure: async (error, attempt) => {
        console.warn(
          `ios-signing: ⚠️ Apple a refusé le profil « ${name} » (${error.status ?? "sans réponse"}), ` +
            `nouvelle tentative ${attempt}/${RETRY_ATTEMPTS}`,
        );
        const orphan = await findProfileNamed(name).catch(() => null);
        if (!orphan) return undefined;
        // Le profil existe malgré l'erreur : le reprendre vaut mieux que le
        // recréer, et évite le conflit de nom qui, lui, serait définitif.
        console.log(`ios-signing: profil « ${name} » finalement présent chez Apple, repris tel quel`);
        return { data: orphan };
      },
    },
  );
  const content = Buffer.from(created.data.attributes.profileContent, "base64");
  const uuid = created.data.attributes.uuid;
  for (const dir of [
    join(homedir(), "Library/MobileDevice/Provisioning Profiles"),
    join(homedir(), "Library/Developer/Xcode/UserData/Provisioning Profiles"),
  ]) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${uuid}.mobileprovision`), content);
  }
  console.log(`ios-signing: profil « ${name} » installé (${uuid})`);
  return { id: created.data.id, content };
}

/**
 * Un profil ne porte l'App Group que si celui-ci est attaché à l'App ID dans
 * le portail Apple, ce que l'API ne sait pas faire. Sans cette relecture,
 * l'oubli ne se verrait qu'un quart d'heure plus tard, sur un « doesn't match
 * the entitlements file » d'xcodebuild, et seulement pour qui sait le lire.
 *
 * Le .mobileprovision est un blob CMS signé qui contient son plist en clair :
 * il suffit d'y chercher le groupe.
 */
function assertAppGroup(content, identifier) {
  if (content.toString("latin1").includes(APP_GROUP)) return;
  console.error(
    `ios-signing: l'App Group ${APP_GROUP} n'est pas dans le profil de ${identifier}.\n` +
      "  L'API App Store Connect ne sait ni créer un App Group ni l'attacher à un App ID :\n" +
      "  c'est une manipulation à faire une fois, sur developer.apple.com →\n" +
      "  Certificates, Identifiers & Profiles :\n" +
      `    1. Identifiers → App Groups → + → identifiant « ${APP_GROUP} »\n` +
      `    2. Identifiers → ${BUNDLE_ID} → App Groups → Configure → cocher le groupe\n` +
      `    3. Identifiers → ${WIDGET_BUNDLE_ID} → App Groups → Configure → idem\n` +
      "  Puis relancer ce run. Détails dans docs/app-widgets.md.",
  );
  process.exit(1);
}

const profile = await createProfile(profileName, bundleIdRecord);
exportEnv("IOS_SIGNING_PROFILE_ID", profile.id);
exportEnv("IOS_PROVISIONING_PROFILE", profileName);
assertAppGroup(profile.content, BUNDLE_ID);

const widgetProfile = await createProfile(widgetProfileName, widgetBundleIdRecord);
exportEnv("IOS_WIDGET_SIGNING_PROFILE_ID", widgetProfile.id);
exportEnv("IOS_WIDGET_PROVISIONING_PROFILE", widgetProfileName);
assertAppGroup(widgetProfile.content, WIDGET_BUNDLE_ID);

// L'app de montre : pas d'App Group à relire, elle n'en a pas besoin. Pas de
// profil non plus quand la cible n'est pas construite, sinon le run créerait
// chez Apple un profil que rien ne signe.
if (watchBundleIdRecord) {
  const watchProfile = await createProfile(watchProfileName, watchBundleIdRecord);
  exportEnv("IOS_WATCH_SIGNING_PROFILE_ID", watchProfile.id);
  exportEnv("IOS_WATCH_PROVISIONING_PROFILE", watchProfileName);
}
