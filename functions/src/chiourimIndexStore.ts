/**
 * Building, keeping and reading the snapshot of the published catalog
 * (chiourimIndex.ts for its shape).
 *
 * One object in Cloud Storage holds it, rebuilt after a lesson changes
 * (chiourIndexNow.ts) and once a day. The functions read that object, one
 * operation per instance and per change, where each instance used to read
 * the whole collection every ten minutes.
 *
 * Rebuilding reads the whole collection, so a batch of two hundred
 * publications must not do it two hundred times. `chiourimIndex/state`
 * holds a lease: whoever takes it waits a few seconds, builds, and builds
 * again if something changed meanwhile; the others only leave a mark.
 */
import { getFirestore, type DocumentData } from "firebase-admin/firestore";
import { logger } from "firebase-functions/v2";
import { gunzip, gzip } from "node:zlib";
import { promisify } from "node:util";
import type { Catalog, CatalogChiour, CatalogSerie } from "./chiourimSeo";
import { readCatalog, storeCatalog } from "./chiourimIndex";
import { bucket } from "./bucket";

const OBJECT = "chiourimIndex/catalog.json.gz";
const LEASE_MS = 2 * 60_000;
/** Lets a batch of publications finish before the collection is read. */
const SETTLE_MS = 4_000;
/** The builder stops looping before its function is cut (300 s). */
const BUDGET_MS = 200_000;

const toDate = (value: unknown): Date | null =>
  value && typeof (value as { toDate?: unknown }).toDate === "function"
    ? (value as { toDate: () => Date }).toDate()
    : null;

const toNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/** A Firestore lesson as the pages and the index read it; null for a draft. */
export function chiourOf(id: string, x: DocumentData): CatalogChiour | null {
  // Drafts are left out: no page, no preview, no feed for an unpublished class.
  if (x.published === false || !x.name) return null;
  return {
    slug: (x.slug as string) || id,
    name: x.name as string,
    description: (x.description as string) ?? "",
    auteur: (x.auteur as string | null) ?? null,
    auteurId: (x.auteurId as string | null) ?? null,
    serieId: (x.serieId as string | null) ?? null,
    episode: toNumber(x.episode),
    categories: Array.isArray(x.categories) ? (x.categories as string[]) : [],
    niveau: (x.niveau as string | null) ?? null,
    mediaUrl: (x.mediaUrl as string | null) || null,
    duration: toNumber(x.duration),
    fileSize: toNumber(x.fileSize),
    texteId: toNumber(x.texteId),
    texteChapitre: toNumber(x.texteChapitre),
    createdAt: toDate(x.createdAt),
    updatedAt: toDate(x.updatedAt),
  };
}

export function serieOf(id: string, x: DocumentData): CatalogSerie | null {
  if (!x.name) return null;
  return {
    id,
    name: x.name as string,
    description: (x.description as string) ?? "",
    auteurId: (x.auteurId as string) ?? "",
    updatedAt: toDate(x.updatedAt),
  };
}

/** The published catalog from Firestore: one read per lesson. */
export async function readCollections(): Promise<Catalog> {
  const db = getFirestore();
  const [chiourim, series, auteurs] = await Promise.all([
    db.collection("chiourim").get(),
    db.collection("series").get(),
    db.collection("auteurs").get(),
  ]);
  return {
    chiourim: chiourim.docs
      .map((d) => chiourOf(d.id, d.data()))
      .filter((c): c is CatalogChiour => !!c),
    series: new Map(
      series.docs
        .map((d) => serieOf(d.id, d.data()))
        .filter((s): s is CatalogSerie => !!s)
        .map((s) => [s.id, s]),
    ),
    auteurs: new Map(
      auteurs.docs
        .map((d) => d.data())
        .filter((x) => x.name)
        .map((x) => [x.name as string, { name: x.name as string, bio: (x.bio as string) ?? "" }]),
    ),
  };
}

const zip = promisify(gzip);
const unzip = promisify(gunzip);

export type Snapshot = { catalog: Catalog; builtAt: number };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Three tries: one refused call must not leave a lesson online for an hour. */
async function surely<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      if (attempt === 3) throw error;
      await sleep(300 * attempt);
    }
  }
}

async function readSnapshot(): Promise<Snapshot> {
  const builtAt = Date.now();
  return { catalog: await readCollections(), builtAt };
}

async function saveSnapshot({ catalog, builtAt }: Snapshot): Promise<void> {
  const zipped = await zip(storeCatalog(catalog, builtAt));
  // Storage does not try an unconditional write again by itself.
  await surely(() =>
    bucket()
      .file(OBJECT)
      .save(zipped, {
        resumable: false,
        // Not `contentEncoding`: Storage would then unzip it by itself or not
        // depending on the client, and this code would have to guess.
        metadata: { contentType: "application/gzip", cacheControl: "no-store" },
      }),
  );
}

const state = () => getFirestore().collection("chiourimIndex").doc("state");

type State = { leaseUntil?: number; dirty?: boolean };

/** Takes the lease, or leaves a mark for the one who holds it. */
async function takeLease(now: number): Promise<boolean> {
  // A whole batch of publications lands here at once: most of them only have
  // to see that a mark is already there. The builder clears the mark before
  // it reads, so a mark seen now means a read still to come.
  const seen = (await state().get()).data() as State | undefined;
  if (seen?.dirty && (seen.leaseUntil ?? 0) > now) return false;
  return getFirestore().runTransaction(async (tx) => {
    const current = (await tx.get(state())).data() as State | undefined;
    if ((current?.leaseUntil ?? 0) > now) {
      tx.set(state(), { dirty: true }, { merge: true });
      return false;
    }
    tx.set(state(), { leaseUntil: now + LEASE_MS, dirty: false });
    return true;
  });
}

/**
 * Gives the lease back, or keeps it for another round when something changed
 * while building. Out of time, the mark stays for `catchUpSnapshot`.
 */
async function releaseLease(outOfTime: boolean): Promise<boolean> {
  return getFirestore().runTransaction(async (tx) => {
    const dirty = ((await tx.get(state())).data() as State | undefined)?.dirty === true;
    if (dirty && !outOfTime) {
      tx.set(state(), { leaseUntil: Date.now() + LEASE_MS, dirty: false });
      return false;
    }
    tx.set(state(), { leaseUntil: 0, dirty, builtAt: Date.now() });
    return true;
  });
}

/** Rebuilds the snapshot, once for all the changes that come together. */
export async function refreshSnapshot(settleMs = SETTLE_MS): Promise<void> {
  const started = Date.now();
  if (!(await surely(() => takeLease(started)))) return;
  try {
    for (;;) {
      await sleep(settleMs);
      const snapshot = await surely(readSnapshot);
      await saveSnapshot(snapshot);
      logger.info("[chiourimIndex] rebuilt", { chiourim: snapshot.catalog.chiourim.length });
      if (await releaseLease(Date.now() - started > BUDGET_MS)) return;
    }
  } catch (err) {
    // The lease goes back at once, with the mark: the next change, or
    // `catchUpSnapshot`, tries again.
    await state()
      .set({ leaseUntil: 0, dirty: true })
      .catch(() => undefined);
    throw err;
  }
}

const DAY_MS = 20 * 60 * 60 * 1000;

/** Rebuilds what a failure left behind, and everything once a day. */
export async function catchUpSnapshot(now = Date.now()): Promise<void> {
  const seen = (await state().get()).data() as (State & { builtAt?: number }) | undefined;
  const late = seen?.dirty === true || now - (seen?.builtAt ?? 0) > DAY_MS;
  if (late && (seen?.leaseUntil ?? 0) <= now) await refreshSnapshot(0);
}

// ---- Reading ---------------------------------------------------------------

/** How long an instance trusts its copy before asking Storage for a newer one. */
const CHECK_MS = 60_000;

let cache: { snapshot: Snapshot; generation: string; checkedAt: number } | null = null;
let inflight: Promise<Snapshot> | null = null;

async function loadSnapshot(): Promise<Snapshot> {
  const file = bucket().file(OBJECT);
  try {
    const [metadata] = await file.getMetadata();
    const generation = String(metadata.generation ?? metadata.updated ?? "");
    if (cache && cache.generation === generation) {
      cache.checkedAt = Date.now();
      return cache.snapshot;
    }
    const [zipped] = await file.download();
    const snapshot = readCatalog((await unzip(zipped)).toString("utf8"));
    if (snapshot) {
      cache = { snapshot, generation, checkedAt: Date.now() };
      return snapshot;
    }
  } catch (err) {
    if ((err as { code?: number }).code !== 404) {
      // Storage unreachable: an older copy is better than the whole collection.
      if (cache) {
        logger.warn("[chiourimIndex] snapshot not read, older copy kept", { error: String(err) });
        cache.checkedAt = Date.now();
        return cache.snapshot;
      }
      logger.error("[chiourimIndex] snapshot not read", { error: String(err) });
    }
  }
  // No snapshot yet (first deployment, new environment, new shape).
  const snapshot = await readSnapshot();
  // Kept even when it cannot be stored: the pages stand without Storage, and
  // the collection is not read again at every request.
  cache = { snapshot, generation: "", checkedAt: Date.now() };
  await saveSnapshot(snapshot).catch((err) => {
    logger.error("[chiourimIndex] snapshot not stored", { error: String(err) });
  });
  return snapshot;
}

/** The published catalog, from the snapshot. */
export function getSnapshot(): Promise<Snapshot> {
  if (cache && Date.now() - cache.checkedAt < CHECK_MS) return Promise.resolve(cache.snapshot);
  inflight ??= loadSnapshot().finally(() => {
    inflight = null;
  });
  return inflight;
}
