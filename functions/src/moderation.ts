/**
 * Session moderation (App Store guideline 1.2, content written by users, see
 * docs/moderation.md): on each report left in `reports`, this trigger counts
 * the session's OPEN reports again (distinct people) and copies the figure to
 * the session document. From AUTO_HIDE_THRESHOLD distinct trusted accounts
 * on, the session is hidden (`hidden: true`, `hiddenReason: "reports"`) until
 * the admin steps in: hiding it again confirms it, unhiding it resolves the
 * reports and resets the counter.
 *
 * It runs with the admin SDK, past the Firestore rules, which keep the
 * creator away from the moderation fields.
 *
 * Its cost is bounded (see EXACT_RECOUNT_LIMIT in reportTally.ts): the open
 * reports are counted first, by an aggregation that reads no document, and
 * read back one by one only while they are few.
 */
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { logger } from "firebase-functions/v2";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import {
  AUTO_HIDE_THRESHOLD,
  EXACT_RECOUNT_LIMIT,
  isTrustedReporter,
  reportingAccounts,
  tallyReporters,
} from "./reportTally";

/** Most accounts one `getUsers` call takes. */
const GET_USERS_LIMIT = 100;

/**
 * How many of these accounts weigh in the hiding, or null when they could not
 * be read. Reading them takes the `roles/firebaseauth.viewer` role on the
 * functions' service account; without it nothing is hidden on its own, which
 * is the safe side: the reports stay, and the admin sees them.
 */
async function countTrusted(uids: string[]): Promise<number | null> {
  try {
    const now = Date.now();
    let trusted = 0;
    for (let i = 0; i < uids.length; i += GET_USERS_LIMIT) {
      const { users } = await getAuth().getUsers(
        uids.slice(i, i + GET_USERS_LIMIT).map((uid) => ({ uid })),
      );
      trusted += users.filter((user) => isTrustedReporter(user, now)).length;
    }
    return trusted;
  } catch (error) {
    logger.error(
      "[moderation] reporters' accounts not read: automatic hiding is off " +
        "(is roles/firebaseauth.viewer granted? see docs/moderation.md)",
      error,
    );
    return null;
  }
}

export const onSessionReported = onDocumentCreated("reports/{reportId}", async (event) => {
  const report = event.data?.data();
  const sessionId = report?.sessionId;
  if (typeof sessionId !== "string" || !sessionId) {
    logger.warn(`[moderation] report without a sessionId, ignored: ${event.params.reportId}`);
    return;
  }

  const db = getFirestore();
  const openReports = db
    .collection("reports")
    .where("sessionId", "==", sessionId)
    .where("status", "==", "open");

  // Counted before being read: an aggregation costs one read per thousand
  // reports, where reading them back cost one each, on every new report.
  const total = (await openReports.count().get()).data().count;

  // The session's open reports, counted per person (uid, or the guest's local
  // identifier): three reports from one device do not hide a session. Only
  // accounts weigh in the automatic hiding.
  let reporters = total;
  let accounts: string[] = [];
  if (total <= EXACT_RECOUNT_LIMIT) {
    const snap = await openReports.select("reporterId", "reporterGuestId").get();
    const reports = snap.docs.map((doc) => doc.data());
    reporters = tallyReporters(reports).reporters;
    accounts = reportingAccounts(reports);
  } else if (typeof report?.reporterId === "string" && report.reporterId) {
    // A flood of reports, and this one comes from an account: the accounts
    // are read apart from the guests (an account's report carries
    // `reporterGuestId: null`, the rules require it), so that anonymous
    // reports cannot push the real ones out of the sample.
    const snap = await openReports
      .where("reporterGuestId", "==", null)
      .select("reporterId")
      .limit(EXACT_RECOUNT_LIMIT)
      .get();
    accounts = reportingAccounts(snap.docs.map((d) => d.data()));
  } else {
    // A flood, and a guest's report: it weighs nothing in the hiding. The
    // counter follows the number of reports, which is all there is to know.
    logger.warn(`[moderation] session ${sessionId}: ${total} open reports, not recounted`);
  }

  const sessionRef = db.collection("sessions").doc(sessionId);
  const sessionSnap = await sessionRef.get();
  // Deleted in the meantime: nothing to copy the figure to.
  if (!sessionSnap.exists) return;

  const updates: Record<string, unknown> = { reportsCount: reporters };
  // The perpetual chain is not hidden on its own: three accounts would take
  // the app's chain away from everybody, when a report there is about a name,
  // which the admin removes alone (`chaine:retirer-nom`).
  const mayHide = sessionSnap.data()?.perpetual !== true && sessionSnap.data()?.hidden !== true;
  if (mayHide && accounts.length >= AUTO_HIDE_THRESHOLD) {
    const trusted = await countTrusted(accounts);
    if (trusted !== null && trusted >= AUTO_HIDE_THRESHOLD) {
      updates.hidden = true;
      updates.hiddenAt = FieldValue.serverTimestamp();
      updates.hiddenReason = "reports";
      logger.warn(
        `[moderation] session ${sessionId} hidden automatically (${trusted} trusted accounts): ` +
          "to be confirmed by the admin",
      );
    } else {
      logger.warn(
        `[moderation] session ${sessionId}: ${accounts.length} accounts reported it, ` +
          `${trusted ?? "an unknown number of"} trusted, left visible: to be checked by the admin`,
      );
    }
  }

  await sessionRef.update(updates);
});
