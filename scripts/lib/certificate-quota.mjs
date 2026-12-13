/**
 * Quota of distribution certificates: which ones can go, which ones must stay.
 *
 * Apple accepts only a couple per account (see CERTIFICATE_QUOTA), and the one
 * that signed a binary must outlive it: the original signature is checked
 * again each time a build is queued for review (ITMS-90035, see the header of
 * scripts/ios-signing.mjs). So the ones no binary depends on anymore have to
 * be named, without a mistake.
 *
 * L'API App Store Connect ne dit pas quel certificat a signé quel build. La CI
 * laisse donc la trace elle-même : le profil du run qui a envoyé son binaire
 * survit au run, porte le numéro de build dans son nom et référence le
 * certificat signataire. Chaque certificat suit alors le sort du build qu'il
 * a signé, exactement.
 *
 * Pour ceux qui n'ont pas cette trace (antérieurs aux marqueurs, ou laissés
 * par un run tué avant son nettoyage), il reste la déduction par les dates :
 * l'API date les certificats et les envois, et un binaire est signé par le
 * dernier certificat créé avant son envoi ; la fenêtre d'un certificat va de
 * sa création à celle du suivant, marge comprise.
 *
 * Ce fichier ne parle ni à Apple ni au trousseau : la décision se teste sans
 * réseau ni macOS (src/__tests__/certificateQuota.test.ts), le reste vit dans
 * scripts/ios-signing.mjs.
 */

/**
 * @typedef {{ id: string, displayName: string, expiration: string, created: number, keptFor?: string, revoked?: boolean }} Certificate
 * @typedef {{ label: string, buildNumber: string | undefined, uploadedAt: number }} Upload
 */

/**
 * How many distribution certificates the account can really hold.
 *
 * It was three on August 23, 2026, when three were listed side by side. Since
 * October 16, 2026 Apple refuses a new one (409, "You already have a current
 * Distribution certificate or a pending certificate request") with only two
 * listed: staging run 16 that day, then the staging runs of November 13,
 * December 7 and December 13. Counting on a third place makes a full account
 * look as if it had one left.
 */
export const CERTIFICATE_QUOTA = 2;

/**
 * Les fenêtres se recouvrent de deux heures : la date de création est déduite
 * de l'expiration, à quelques minutes près, et un envoi tombé pile à la
 * frontière protège alors les deux certificats voisins plutôt qu'aucun. Se
 * tromper dans ce sens coûte une place du quota ; se tromper dans l'autre
 * coûte une release rejetée à l'examen.
 */
export const ATTRIBUTION_MARGIN_MS = 2 * 60 * 60 * 1000;

/**
 * Apple ne publie pas la date de création d'un certificat, seulement son
 * expiration, un an plus tard : on retranche une année *calendaire*, pas 365
 * jours, sinon une année bissextile décale la déduction d'un jour entier.
 * Reste l'écart observé, une dizaine de minutes, que la marge absorbe.
 *
 * @param {string | undefined} expirationDate
 * @returns {number}
 */
export function creationDate(expirationDate) {
  const expiration = new Date(expirationDate ?? "");
  if (Number.isNaN(expiration.getTime())) return 0;
  expiration.setUTCFullYear(expiration.getUTCFullYear() - 1);
  return expiration.getTime();
}

/**
 * États d'une version dont le certificat doit survivre : Apple a le binaire
 * en main et n'a pas fini d'en regarder la signature. C'est exactement ce que
 * dit Apple au moment de révoquer un certificat : sont invalidées les apps
 * *soumises à l'examen* signées avec lui, celles déjà distribuées sur l'App
 * Store ne sont pas touchées. Une version déjà distribuée ne retient donc
 * plus rien, sauf à être la plus récente de la fiche, laquelle est protégée
 * par ailleurs : c'est elle qu'on soumettra, ou re-soumettra après un rejet.
 *
 * Le contraire coûtait une place du quota par release passée : le tag v3.7.8
 * a été bloqué par les certificats de 3.7.5 et 3.7.6, deux versions pourtant
 * déjà distribuées.
 */
export const VERSION_STATES_IN_FLIGHT = new Set([
  "WAITING_FOR_REVIEW",
  "IN_REVIEW",
  "PENDING_APPLE_RELEASE",
  "PENDING_DEVELOPER_RELEASE",
  "PROCESSING_FOR_APP_STORE",
  "PROCESSING_FOR_DISTRIBUTION",
]);

/**
 * Les certificats de /v1/certificates, normalisés et ordonnés du plus ancien
 * au plus récent.
 *
 * @param {any[]} data
 * @returns {Certificate[]}
 */
export function distributionCertificates(data) {
  return data
    .map((entry) => ({
      id: entry.id,
      displayName: entry.attributes?.displayName ?? "?",
      expiration: entry.attributes?.expirationDate ?? "?",
      created: creationDate(entry.attributes?.expirationDate),
    }))
    .sort((a, b) => a.created - b.created);
}

/**
 * Les envois dont la signature compte encore, datés, à partir de
 * /v1/apps/{id}/appStoreVersions?include=build et de /v1/builds trié par
 * envoi décroissant :
 *
 * - le binaire de toute version qu'Apple a encore en main (examen en cours,
 *   traitement, publication en attente) ;
 * - celui de la version la plus récente de la fiche, quel qu'en soit l'état :
 *   c'est elle qu'on soumettra, ou re-soumettra après un rejet ;
 * - le dernier binaire envoyé, et ceux qu'Apple traite encore, que la fiche
 *   ne les ait pas encore adoptés n'y change rien.
 *
 * @param {any} versionsResponse
 * @param {any} buildsResponse
 * @returns {Upload[]}
 */
export function protectedUploads(versionsResponse, buildsResponse) {
  /** @type {Upload[]} */
  const uploads = [];
  const builds = new Map(
    (versionsResponse.included ?? [])
      .filter((entry) => entry.type === "builds")
      .map((entry) => [entry.id, entry]),
  );
  [...(versionsResponse.data ?? [])]
    .sort((a, b) => Date.parse(b.attributes?.createdDate ?? 0) - Date.parse(a.attributes?.createdDate ?? 0))
    .forEach((version, index) => {
      const state = version.attributes?.appVersionState ?? version.attributes?.appStoreState;
      if (index > 0 && !VERSION_STATES_IN_FLIGHT.has(state)) return;
      const build = builds.get(version.relationships?.build?.data?.id);
      const uploadedDate = build?.attributes?.uploadedDate;
      if (!uploadedDate) return;
      uploads.push({
        label: `version ${version.attributes?.versionString} en ${state}`,
        buildNumber: build?.attributes?.version,
        uploadedAt: Date.parse(uploadedDate),
      });
    });
  (buildsResponse.data ?? []).forEach((build, index) => {
    if (index > 0 && build.attributes?.processingState !== "PROCESSING") return;
    if (!build.attributes?.uploadedDate) return;
    uploads.push({
      label: `build ${build.attributes.version} (${build.attributes.processingState})`,
      buildNumber: build.attributes.version,
      uploadedAt: Date.parse(build.attributes.uploadedDate),
    });
  });
  return uploads;
}

/**
 * La clé sous laquelle un build de staging figure dans les envois et dans les
 * marqueurs. Les numéros de build des deux apps vivent sur des échelles
 * différentes (141 en staging, 3070800 en production) mais rien ne les
 * empêche de se croiser un jour : préfixer ceux de staging évite qu'un
 * marqueur de l'une protège, ou libère, le certificat d'un binaire de l'autre.
 *
 * @param {string | number} buildNumber
 * @returns {string}
 */
export const stagingBuildKey = (buildNumber) => `staging ${buildNumber}`;

/**
 * Les envois de « PJ Staging » dont la signature compte encore, à partir de
 * /v1/builds trié par envoi décroissant : ceux qu'Apple traite encore.
 *
 * Un build de staging ne va qu'aux testeurs internes de TestFlight, jamais à
 * l'examen ; mais Apple vérifie la signature d'origine pendant le traitement
 * qui suit l'envoi. Le build 141 (3.10.12) a été rejeté là le 16 octobre 2026,
 * « ITMS-90721: Certificate Revoked », son certificat ayant été révoqué une
 * seconde après l'envoi. Une fois le traitement fini, plus rien ne regarde
 * cette signature : le certificat peut partir.
 *
 * @param {any} buildsResponse
 * @returns {Upload[]}
 */
export function stagingUploads(buildsResponse) {
  return (buildsResponse.data ?? [])
    .filter((build) => build.attributes?.processingState === "PROCESSING" && build.attributes?.uploadedDate)
    .map((build) => ({
      label: `build de staging ${build.attributes.version} (PROCESSING)`,
      buildNumber: stagingBuildKey(build.attributes.version),
      uploadedAt: Date.parse(build.attributes.uploadedDate),
    }));
}

/**
 * The staging builds Apple has finished processing, under their key
 * (stagingBuildKey): their signature will never be checked again. This is
 * what lets the previous run's certificate go when that run was a staging
 * run, without waiting for one more run to push it out of last place.
 *
 * @param {any} buildsResponse /v1/builds of the staging app
 * @returns {Set<string>}
 */
export function settledStagingBuilds(buildsResponse) {
  return new Set(
    (buildsResponse.data ?? [])
      .filter((build) => build.attributes?.processingState && build.attributes.processingState !== "PROCESSING")
      .map((build) => stagingBuildKey(build.attributes.version)),
  );
}

/**
 * Annote chaque certificat de ce qui le retient (`keptFor`) et rend ceux qui
 * peuvent partir, du plus ancien au plus récent. Le plus récent n'est
 * d'ordinaire pas de la partie : c'est celui du run précédent, dont le
 * binaire vient peut-être d'arriver chez Apple, pas encore listé par l'API.
 *
 * One exception: the most recent certificate goes when it signed a staging
 * build that Apple has finished processing (`settled`). Keeping it wasted a
 * quota slot, and on October 16, 2026 Apple refused a new certificate while
 * only two were listed: the one of 3.10.11 on sale, and the one of staging
 * build 151, processed more than an hour earlier.
 *
 * `signedBuilds` donne, quand on la connaît, la provenance exacte : le profil
 * laissé en place par un run qui a envoyé son binaire porte le numéro de
 * build et référence le certificat qui l'a signé. Le certificat suit alors le
 * sort de CE build, sans marge ni déduction. Les certificats sans marqueur
 * retombent sur la fenêtre des dates, prudente : ceux d'avant l'arrivée des
 * marqueurs, et ceux d'un run tué avant son nettoyage.
 *
 * @param {Certificate[]} certificates
 * @param {Upload[]} uploads
 * @param {Map<string, string>} [signedBuilds] id de certificat vers numéro de build
 *   (préfixé par stagingBuildKey pour un build de staging)
 * With a persistent certificate (`persistentId`, the one every run signs
 * with once IOS_DISTRIBUTION_P12 is set), that certificate is never
 * revocable, and the "previous run" rule no longer holds for the others: the
 * previous run signed with the persistent one. A CI certificate created
 * after it, with no marker, keeps an open-ended window, which only errs on
 * the side of keeping it.
 *
 * @param {Certificate[]} certificates
 * @param {Upload[]} uploads
 * @param {Map<string, string>} [signedBuilds] id de certificat vers numéro de build
 *   (préfixé par stagingBuildKey pour un build de staging)
 * @param {Set<string>} [settled] processed staging builds (settledStagingBuilds)
 * @param {string} [persistentId] id of the persistent CI certificate, if any
 * @returns {Certificate[]}
 */
export function revocableCertificates(
  certificates,
  uploads,
  signedBuilds = new Map(),
  settled = new Set(),
  persistentId = undefined,
) {
  certificates.forEach((certificate, index) => {
    if (persistentId && certificate.id === persistentId) {
      certificate.keptFor = "persistent CI certificate, every run signs with it";
      return;
    }
    const next = certificates[index + 1];
    const signed = signedBuilds.get(certificate.id);
    if (!next && !persistentId && !(signed && settled.has(signed))) {
      certificate.keptFor = "certificat du run précédent";
      return;
    }
    if (signed) {
      const upload = uploads.find((candidate) => candidate.buildNumber === signed);
      certificate.keptFor = upload && `il a signé le build ${signed}, ${upload.label}`;
      return;
    }
    const from = certificate.created - ATTRIBUTION_MARGIN_MS;
    const to = next ? next.created + ATTRIBUTION_MARGIN_MS : Infinity;
    const upload = uploads.find((candidate) => candidate.uploadedAt >= from && candidate.uploadedAt < to);
    certificate.keptFor = upload && `provenance inconnue, et sa fenêtre contient ${upload.label}`;
  });
  return certificates.filter((certificate) => !certificate.keptFor);
}

/**
 * The /v1/certificates entry whose content is exactly this DER certificate,
 * or undefined. This is how the persistent certificate stored in the
 * IOS_DISTRIBUTION_P12 secret is found on the account: comparing the bytes
 * rather than a serial number or a name, which Apple formats its own way.
 *
 * @param {any[]} data /v1/certificates entries
 * @param {Buffer} der the certificate, DER-encoded
 * @returns {any | undefined}
 */
export function certificateWithContent(data, der) {
  return data.find((entry) => {
    const content = entry.attributes?.certificateContent;
    return typeof content === "string" && Buffer.from(content, "base64").equals(der);
  });
}
