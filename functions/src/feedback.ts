/**
 * Les messages des utilisateurs (« Nous écrire ») : chaque message ouvre un
 * fil dans Firestore (`support/{id}`), que le backoffice liste et où l'équipe
 * répond (/admin/messages, ou `node scripts/admin.mjs support:…`). La personne
 * retrouve ses fils et les réponses dans l'app ou sur le site (/contact).
 * Voir docs/feedback.md.
 *
 * Qui relit un fil :
 * - un compte connecté relit les siens (`uid`) ;
 * - l'app sans compte relit ceux de l'appareil, par une clé tirée au hasard
 *   et gardée sur le téléphone ; on n'en garde que l'empreinte.
 * Les fils ne se lisent jamais en direct : les règles Firestore les réservent
 * à l'admin, et ces callables ne rendent que ce que la personne peut voir
 * (pas la note de l'équipe).
 *
 * `submitFeedback` garde son nom et accepte ce qu'envoient les versions de
 * l'app d'avant les fils : leur message arrive dans le backoffice, la réponse
 * passe alors par le contact laissé.
 */
import { createHash } from "node:crypto";
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { logger } from "firebase-functions/v2";
import {
  FieldValue,
  getFirestore,
  Timestamp,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { watchAppCheck } from "./appCheck";
import {
  callerAddress,
  callerSite,
  firestoreRateLimiter,
  type RateLimiter,
  type RateRule,
} from "./rateLimit";
import {
  buildReplyNotification,
  FeedbackValidationError,
  isTeamReplyTransition,
  KINDS,
  newThread,
  ownsThread,
  parseFeedback,
  parseGuestKey,
  parseReply,
  PLATFORMS,
  readScope,
  publicThread,
  sortThreads,
  SUPPORTS,
  userReplyPatch,
  type PublicThread,
  type SupportIdentity,
} from "./support";

const COLLECTION = "support";

// ---- How often one may write (docs/feedback.md, "How sending is limited").
// Opening a thread and following up on one share the same counts.
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A real person does not send ten messages in ten minutes. */
const PER_ADDRESS = { scope: "support:address", max: 10, windowMs: 10 * MINUTE };
/** Over a day, so that one place cannot use up what everyone shares. */
const PER_SITE = { scope: "support:site", max: 50, windowMs: DAY };
/** An account or a device, whatever address it writes from. */
const PER_PERSON = { scope: "support:person", max: 40, windowMs: DAY };
/**
 * Everyone together: what bounds the collection against a script that changes
 * address. A busy day is a few dozen messages; past this, sending closes until
 * the next day rather than filling the database. Accounts and visitors are
 * counted apart, so that a flood of one does not silence the other.
 *
 * Not higher: a few places together can reach it, whatever its value, and the
 * back office reads the whole collection. It is logged as an error, so that
 * the owner knows the day it happens (docs/feedback.md).
 */
const FOR_ALL = { scope: "support:all", max: 500, windowMs: DAY };

let limiter: RateLimiter | null = null;

/** Where the call comes from. */
function addressRules(request: CallableRequest<unknown>): RateRule[] {
  const address = callerAddress(request.rawRequest.headers["x-forwarded-for"]);
  if (!address) {
    // Not one caller, everyone at once: sharing the count of an address would
    // close the door on all of them.
    logger.warn("support: no caller address in X-Forwarded-For.");
    return [];
  }
  return [
    { ...PER_ADDRESS, key: address },
    { ...PER_SITE, key: callerSite(address) },
  ];
}

/** Who writes, and everyone together: only for what will be written. */
function writerRules(request: CallableRequest<unknown>, person: string | null): RateRule[] {
  return [
    ...(person ? [{ ...PER_PERSON, key: person }] : []),
    { ...FOR_ALL, key: request.auth ? "accounts" : "visitors" },
  ];
}

async function assertWithin(rules: RateRule[]): Promise<void> {
  if (!rules.length) return;
  limiter ??= firestoreRateLimiter(getFirestore());
  const refused = await limiter.consume(rules);
  if (!refused) return;
  // The key of the other limits is someone: an address, an account, a device.
  if (refused.scope === FOR_ALL.scope) {
    logger.error(`support: closed until midnight UTC for all ${refused.key}, limit reached.`);
  } else logger.warn(`support: refused, limit ${refused.scope} reached.`);
  throw new HttpsError("resource-exhausted", "Trop d'envois, réessayez plus tard.");
}

function hashKey(guestKey: string): string | null {
  return guestKey ? createHash("sha256").update(guestKey).digest("hex") : null;
}

function validated<T>(parse: () => T): T {
  try {
    return parse();
  } catch (err) {
    if (err instanceof FeedbackValidationError) {
      throw new HttpsError("invalid-argument", err.message);
    }
    throw err;
  }
}

function identityOf(request: CallableRequest<unknown>, guestKey: string): SupportIdentity {
  const token = request.auth?.token;
  return {
    uid: request.auth?.uid ?? null,
    accountEmail: typeof token?.email === "string" ? token.email : null,
    accountName: typeof token?.name === "string" ? token.name : null,
    guestKeyHash: hashKey(guestKey),
  };
}

export const submitFeedback = onCall<unknown, Promise<{ ok: true; id: string }>>(
  async (request) => {
    watchAppCheck("submitFeedback", request);
    // Read first: a malformed call costs nothing but the call.
    const input = validated(() => parseFeedback(request.data));
    const identity = identityOf(request, input.guestKey);
    await assertWithin([
      ...addressRules(request),
      ...writerRules(request, identity.uid ?? identity.guestKeyHash),
    ]);

    const ref = getFirestore().collection(COLLECTION).doc();
    const thread = newThread(input, identity, new Date());
    await ref.set(thread);

    logger.info(
      `submitFeedback: ${KINDS[input.kind]} depuis ${SUPPORTS[input.support]} ${PLATFORMS[input.platform]}` +
        (input.version ? ` ${input.version}` : "") +
        (thread.uid ? " (compte)" : thread.guestKeyHash ? " (appareil)" : "") +
        (input.contact ? " (avec contact)" : "") +
        `, fil ${ref.id}.`,
    );
    return { ok: true, id: ref.id };
  },
);

/**
 * Les fils de l'appelant (son compte, et la clé de son appareil), le plus
 * récent en tête. `markRead` : la personne a sous les yeux tous ses fils
 * (`true`) ou l'un d'eux (son identifiant), ses réponses cessent d'être
 * « nouvelles ». La liste seule ne marque rien : la pastille reste jusqu'à
 * l'ouverture du fil.
 */
export const listSupportThreads = onCall<unknown, Promise<{ threads: PublicThread[] }>>(
  async (request) => {
    const uid = request.auth?.uid ?? null;
    const guestKeyHash = hashKey(validated(() => parseGuestKey(request.data)));
    if (!uid && !guestKeyHash) return { threads: [] };

    const col = getFirestore().collection(COLLECTION);
    const snaps = await Promise.all([
      uid ? col.where("uid", "==", uid).limit(100).get() : null,
      guestKeyHash ? col.where("guestKeyHash", "==", guestKeyHash).limit(100).get() : null,
    ]);
    const docs = new Map<string, QueryDocumentSnapshot>();
    for (const snap of snaps) snap?.docs.forEach((d) => docs.set(d.id, d));

    const threads = sortThreads([...docs.values()].map((d) => publicThread(d.id, d.data())));

    const scope = readScope((request.data as { markRead?: unknown } | null)?.markRead);
    const unread = [...docs.values()].filter(
      (d) => d.data().unreadByUser === true && (scope === "all" || d.id === scope),
    );
    if (scope && unread.length > 0) {
      const batch = getFirestore().batch();
      unread.forEach((d) => batch.update(d.ref, { unreadByUser: false }));
      await batch.commit();
    }
    return { threads };
  },
);

/** La personne relance un de ses fils. */
export const replySupportThread = onCall<unknown, Promise<{ thread: PublicThread }>>(
  async (request) => {
    watchAppCheck("replySupportThread", request);
    const input = validated(() => parseReply(request.data));
    const uid = request.auth?.uid ?? null;
    const guestKeyHash = hashKey(input.guestKey);
    await assertWithin(addressRules(request));
    const ref = getFirestore().collection(COLLECTION).doc(input.threadId);
    // A thread that is not theirs is refused before it counts for everyone.
    const thread = (await ref.get()).data();
    if (!thread || !ownsThread(thread, uid, guestKeyHash)) {
      throw new HttpsError("not-found", "Fil introuvable.");
    }
    await assertWithin(writerRules(request, uid ?? guestKeyHash));

    const updated = await getFirestore().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.data();
      // Un fil d'un autre se dit introuvable, comme un fil qui n'existe pas.
      if (!data || !ownsThread(data, uid, guestKeyHash)) {
        throw new HttpsError("not-found", "Fil introuvable.");
      }
      const patch = validated(() =>
        userReplyPatch(
          { status: data.status, messages: Array.isArray(data.messages) ? data.messages : [] },
          input.text,
          new Date(),
          input.pushToken,
          Array.isArray(data.pushTokens) ? data.pushTokens : [],
        ),
      );
      const message = { ...patch.message, at: Timestamp.fromDate(patch.message.at) };
      tx.update(ref, {
        messages: FieldValue.arrayUnion(message),
        status: patch.status,
        lastFrom: patch.lastFrom,
        updatedAt: Timestamp.fromDate(patch.updatedAt),
        unreadByUser: false,
        ...(patch.pushTokens ? { pushTokens: patch.pushTokens } : {}),
      });
      return {
        ...data,
        messages: [...(data.messages ?? []), message],
        status: patch.status,
        updatedAt: message.at,
        unreadByUser: false,
      };
    });
    logger.info(`replySupportThread: relance sur le fil ${input.threadId}.`);
    return { thread: publicThread(input.threadId, updated) };
  },
);

/** Deletes per batch when an account is forgotten (Firestore allows 500). */
const DELETE_BATCH_SIZE = 400;

/**
 * La suppression d'un compte efface ses fils (authService.deleteAccount) :
 * rien de la personne ne reste derrière elle.
 */
export const forgetSupportThreads = onCall<unknown, Promise<{ deleted: number }>>(
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Connexion requise.");
    const db = getFirestore();
    const snap = await db.collection(COLLECTION).where("uid", "==", uid).get();
    // A batch holds 500 writes at most: past that, the single batch failed
    // and the account was deleted with its threads left behind.
    for (let i = 0; i < snap.docs.length; i += DELETE_BATCH_SIZE) {
      const batch = db.batch();
      snap.docs.slice(i, i + DELETE_BATCH_SIZE).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    return { deleted: snap.size };
  },
);

/**
 * L'équipe a répondu (backoffice ou ligne de commande) : une notification
 * part vers les appareils de la personne, ceux du fil et ceux de son compte.
 * Seulement à l'ajout d'une réponse (isTeamReplyTransition) ; un statut ou
 * une note changés n'envoient rien.
 */
export const onSupportThreadWritten = onDocumentWritten(
  `${COLLECTION}/{threadId}`,
  async (event) => {
    const before = event.data?.before;
    const after = event.data?.after;
    if (!after?.exists) return;
    const data = after.data() ?? {};
    if (!isTeamReplyTransition(before?.exists ? before.data() : undefined, data)) return;

    let accountTokens: string[] = [];
    if (typeof data.uid === "string" && data.uid) {
      const prefs = await getFirestore().collection("userPreferences").doc(data.uid).get();
      const tokens = prefs.data()?.fcmTokens;
      if (Array.isArray(tokens)) accountTokens = tokens.filter((t) => typeof t === "string");
    }
    const id = event.params.threadId;
    const message = buildReplyNotification(id, data, accountTokens);
    if (!message) {
      logger.info(`onSupportThreadWritten: fil ${id}, aucun appareil à prévenir.`);
      return;
    }
    const result = await getMessaging().sendEachForMulticast(message);
    // Les jetons morts du fil s'oublient ; ceux du compte, la fonction des
    // rappels les purge déjà.
    const dead = message.tokens.filter((_token, i) => {
      const code = result.responses[i]?.error?.code;
      return (
        code === "messaging/registration-token-not-registered" ||
        code === "messaging/invalid-registration-token"
      );
    });
    if (dead.length > 0) {
      await after.ref.update({ pushTokens: FieldValue.arrayRemove(...dead) });
    }
    logger.info(
      `onSupportThreadWritten: fil ${id}, ${result.successCount}/${message.tokens.length} appareil(s) prévenu(s).`,
    );
  },
);
