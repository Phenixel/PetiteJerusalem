import { computed, ref, shallowRef } from "vue";
import type { ChiourDoc } from "../models/models";
import {
  adminService,
  isWorkingLink,
  type AuteurWithId,
  type ReportWithId,
  type TokenWithId,
} from "../services/adminService";
import type { Announcement } from "../services/announcements";

/**
 * L'état du backoffice en un coup d'œil : ce que le tableau de bord résume
 * et ce que les pastilles du menu comptent (chiourim à relire, signalements
 * ouverts, incident en cours, messages à traiter).
 *
 * Chargé par le layout à l'arrivée et à chaque changement de section, et
 * rechargé par une page après une action qui change un compte (publier un
 * chiour, résoudre un signalement). Au plus une lecture toutes les quelques
 * secondes : passer d'une section à l'autre ne relit pas tout.
 */

interface SummaryData {
  chiourim: ChiourDoc[];
  auteurs: AuteurWithId[];
  tokens: TokenWithId[];
  reports: ReportWithId[];
  announcements: Announcement[];
  sessions: { total: number; hidden: number };
  /** Messages des utilisateurs à traiter (voir docs/feedback.md). */
  supportToHandle: number;
}

const data = shallowRef<SummaryData | null>(null);
const status = ref<"idle" | "loading" | "ready" | "error">("idle");
let loadedAt = 0;
let inflight: Promise<void> | null = null;

const FRESH_MS = 15_000;

/** Relecture demandée après une action, pendant qu'une autre était en vol. */
let queued: Promise<void> | null = null;

export function refreshAdminSummary(force = false): Promise<void> {
  if (inflight) {
    if (!force) return inflight;
    // La lecture en vol a pu partir avant l'action (publier, résoudre) : ses
    // comptes seraient déjà périmés. Une seule relecture la suit, quel que
    // soit le nombre d'actions faites entre-temps.
    queued ??= inflight.then(() => {
      queued = null;
      return refreshAdminSummary(true);
    });
    return queued;
  }
  if (!force && data.value && Date.now() - loadedAt < FRESH_MS) return Promise.resolve();
  if (!data.value) status.value = "loading";
  inflight = (async () => {
    try {
      const [chiourim, auteurs, tokens, reports, announcements, sessions, supportToHandle] =
        await Promise.all([
          adminService.listAllChiourim(),
          adminService.listAuteurs(),
          adminService.listAllTokens(),
          adminService.listReports(),
          adminService.listAnnouncements(),
          adminService.countSessions(),
          // Avant le déploiement des règles de `support`, la lecture est
          // refusée : le reste du résumé ne doit pas tomber avec elle.
          adminService.countSupportToHandle().catch(() => 0),
        ]);
      data.value = { chiourim, auteurs, tokens, reports, announcements, sessions, supportToHandle };
      loadedAt = Date.now();
      status.value = "ready";
    } catch (error) {
      console.error("Résumé du backoffice indisponible:", error);
      if (!data.value) status.value = "error";
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

const byNewest = (a: { createdAt?: Date }, b: { createdAt?: Date }) =>
  (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0);

export function useAdminSummary() {
  const chiourim = computed(() => data.value?.chiourim ?? []);
  const drafts = computed(() => chiourim.value.filter((c) => !c.published).sort(byNewest));
  const published = computed(() => chiourim.value.filter((c) => c.published));
  const noAuteur = computed(() => chiourim.value.filter((c) => !c.auteurId));
  const totalViews = computed(() => published.value.reduce((sum, c) => sum + (c.views ?? 0), 0));
  const recent = computed(() => [...published.value].sort(byNewest).slice(0, 5));

  const openReports = computed(() =>
    (data.value?.reports ?? []).filter((r) => r.status === "open"),
  );
  /** Sessions distinctes qui ont au moins un signalement ouvert. */
  const reportedSessions = computed(() => new Set(openReports.value.map((r) => r.sessionId)).size);

  const auteurs = computed(() => data.value?.auteurs ?? []);
  const auteursWithoutLink = computed(() => {
    const linked = new Set(
      (data.value?.tokens ?? []).filter(isWorkingLink).map((tok) => tok.auteurId),
    );
    return auteurs.value.filter((a) => !linked.has(a.id));
  });

  const announcements = computed(() => data.value?.announcements ?? []);
  const incident = computed(
    () =>
      announcements.value.find((a) => a.kind === "incident" && a.published && !a.resolved) ?? null,
  );
  const announcementDrafts = computed(() => announcements.value.filter((a) => !a.published));
  const latestAnnouncement = computed(() => announcements.value.find((a) => a.published) ?? null);

  const sessions = computed(() => data.value?.sessions ?? { total: 0, hidden: 0 });
  const supportToHandle = computed(() => data.value?.supportToHandle ?? 0);

  return {
    status,
    drafts,
    published,
    noAuteur,
    totalViews,
    recent,
    reportedSessions,
    auteurs,
    auteursWithoutLink,
    incident,
    announcementDrafts,
    latestAnnouncement,
    sessions,
    supportToHandle,
    refresh: refreshAdminSummary,
  };
}
