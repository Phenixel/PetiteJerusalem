/**
 * The daily reading reminders, as push notifications (FCM).
 *
 * Two independent reminders, both silent once the day's reading list is done:
 *
 *  - at the fixed time the reader chose (`pushReminderHour` and
 *    `pushReminderMinute`), on the clock of their phone;
 *  - SUNSET_OFFSET_MINUTES before chkia (`pushSunsetReminderEnabled`), for the
 *    place the app sent when it was turned on, Paris otherwise.
 *
 * Only apps older than 4.0.0 still ask for them (docs/app-native.md, "Push
 * notifications"): they write the settings in `userPreferences/{uid}` and know
 * nothing of what follows.
 *
 * Every five minutes, the function reads only the profiles whose moment has
 * come, from `reminderSchedule/{uid}`, a collection of its own:
 *
 *  - `dueAt`: when to look at this profile next;
 *  - `after`: everything up to there was dealt with. A reminder leaves when its
 *    moment is after it, and it moves forward BEFORE the notification leaves.
 *    A crash in between loses a reminder; nothing sends one twice;
 *  - `settings`: a fingerprint of the settings `dueAt` was computed from.
 *
 * The apps do not write that collection, so every half hour the function goes
 * through all the subscribed profiles and schedules the new ones and those
 * whose settings changed. A function called at each write of a profile would
 * know at once, but profiles are written all day long, at each reading
 * position, by everyone: far more calls than this reads. A moment that falls
 * between a change and the next pass is caught up by that pass, unless it is
 * too late for it (GRACE_MS in reminderSchedule.ts).
 *
 * Outside the code: the APNs key uploaded to the Firebase console (iOS).
 */
import { createHash } from "node:crypto";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { logger } from "firebase-functions/v2";
import {
  FieldPath,
  FieldValue,
  getFirestore,
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
} from "firebase-admin/firestore";
import { getMessaging, type BatchResponse, type MulticastMessage } from "firebase-admin/messaging";
import {
  dayKey,
  dueReminder,
  nextDue,
  readSettings,
  slotStart,
  type ReminderKind,
  type ReminderSettings,
} from "./reminderSchedule";

interface ReminderCopy {
  title: string;
  body: (remaining: number) => string;
}

// The language the app was in when the reminder was turned on (`pushLocale`).
const COPY: Record<string, { daily: ReminderCopy; sunset: ReminderCopy }> = {
  fr: {
    daily: {
      title: "Ta lecture du jour t'attend 📖",
      body: (n) =>
        n === 1
          ? "Il te reste 1 texte à lire aujourd'hui."
          : `Il te reste ${n} textes à lire aujourd'hui.`,
    },
    sunset: {
      title: "La chkia approche 🌅",
      body: (n) =>
        n === 1
          ? "Il te reste 1 texte à lire avant la fin du jour. N'oublie pas !"
          : `Il te reste ${n} textes à lire avant la fin du jour. N'oublie pas !`,
    },
  },
  en: {
    daily: {
      title: "Your daily reading is waiting 📖",
      body: (n) => (n === 1 ? "1 text left to read today." : `${n} texts left to read today.`),
    },
    sunset: {
      title: "Shkia is close 🌅",
      body: (n) =>
        n === 1
          ? "1 text left to read before the day ends. Don't forget!"
          : `${n} texts left to read before the day ends. Don't forget!`,
    },
  },
  he: {
    daily: {
      title: "הקריאה היומית שלך מחכה 📖",
      body: (n) => (n === 1 ? "נשאר לך טקסט אחד לקרוא היום." : `נשארו לך ${n} טקסטים לקרוא היום.`),
    },
    sunset: {
      title: "השקיעה מתקרבת 🌅",
      body: (n) =>
        n === 1
          ? "נשאר לך טקסט אחד לקרוא לפני סוף היום. אל תשכח!"
          : `נשארו לך ${n} טקסטים לקרוא לפני סוף היום. אל תשכח!`,
    },
  },
};

export const INVALID_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
  "messaging/invalid-argument",
]);

/**
 * The only fields read of a profile, which also holds the bookmarks, the
 * reading positions and every setting. A field read without being listed
 * would be `undefined`: dailyReminderFields.test.ts watches for it.
 */
const REMINDER_FIELDS = [
  "pushReminderEnabled",
  "pushReminderPlace",
  "pushReminderHour",
  "pushReminderMinute",
  "pushReminderDailyEnabled",
  "pushSunsetReminderEnabled",
  "fcmTokens",
  "dailyReadingIds",
  "dailyReadingOptions",
  "dailyReadingProgress",
  "pushLocale",
];

const PROFILES = "userPreferences";
export const SCHEDULE = "reminderSchedule";
/** When the last pass over every subscribed profile started. */
const SWEEP_MARK = "serverState/reminderSweep";

/** A little under half an hour: the run that comes 30 minutes later does it. */
const SWEEP_EVERY_MS = 29 * 60_000;
const PAGE = 300;
/** Notifications sent at the same time. */
const PARALLEL = 20;
/** Past this, a run leaves the rest to the next one, still within its grace. */
const RUN_FOR_MS = 4 * 60_000;

export interface ReminderRun {
  db: Firestore;
  send(message: MulticastMessage): Promise<BatchResponse>;
  now: number;
}

export interface ReminderReport {
  /** Profiles whose moment had come. */
  due: number;
  /** Devices reached. */
  sent: number;
  /** Profiles that failed: their reminder of the day is lost. */
  failed: number;
  /** Profiles scheduled by the pass over all of them; null when it did not run. */
  scheduled: number | null;
}

export const dailyReadingReminder = onSchedule(
  // One run at a time: two side by side would do the same work.
  {
    schedule: "*/5 * * * *",
    timeZone: "Europe/Paris",
    timeoutSeconds: 300,
    maxInstances: 1,
    concurrency: 1,
  },
  async () => {
    const messaging = getMessaging();
    const report = await runReminders({
      db: getFirestore(),
      send: (message) => messaging.sendEachForMulticast(message),
      now: Date.now(),
    });
    if (report.due || report.scheduled) logger.info("dailyReadingReminder", report);
  },
);

export async function runReminders(run: ReminderRun): Promise<ReminderReport> {
  const startedAt = Date.now();
  const report: ReminderReport = { due: 0, sent: 0, failed: 0, scheduled: null };
  try {
    report.scheduled = await sweepWhenDue(run);
  } catch (error) {
    // Those already scheduled must not pay for it.
    logger.error("dailyReadingReminder: scheduling failed", error);
  }

  const seen = new Set<string>();
  for (;;) {
    const page = await run.db
      .collection(SCHEDULE)
      .where("dueAt", "<=", Timestamp.fromMillis(run.now))
      .orderBy("dueAt")
      .limit(PAGE)
      .get();
    // A profile that failed before its schedule moved comes back: once a run.
    const fresh = page.docs.filter((doc) => !seen.has(doc.id));
    fresh.forEach((doc) => seen.add(doc.id));
    await inParallel(fresh, async (doc) => {
      try {
        // Added once known: `+= await` reads the total before the wait, and
        // the sends going on meanwhile would be lost from it.
        const reached = await remindProfile(run, doc.ref);
        report.sent += reached;
      } catch (error) {
        report.failed++;
        logger.error(`dailyReadingReminder: profile ${doc.id} failed`, error);
      }
    });
    report.due += fresh.length;
    if (page.size < PAGE || fresh.length === 0) return report;
    if (Date.now() - startedAt > RUN_FOR_MS) {
      logger.warn("dailyReadingReminder: out of time, the rest at the next run.");
      return report;
    }
  }
}

async function inParallel<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
    }),
  );
}

// ---- Scheduling ------------------------------------------------------------------

/** Not the settings themselves: they hold a place, which has no need of a copy. */
function fingerprint(settings: ReminderSettings): string {
  return createHash("sha256").update(JSON.stringify(settings)).digest("base64url").slice(0, 16);
}

const millis = (value: unknown): number => (value instanceof Timestamp ? value.toMillis() : 0);

function scheduleOf(settings: ReminderSettings, after: number) {
  return {
    after: Timestamp.fromMillis(after),
    dueAt: Timestamp.fromMillis(nextDue(settings, after)),
    settings: fingerprint(settings),
  };
}

/** Every half hour, schedules the profiles that are not, or no longer rightly. */
async function sweepWhenDue(run: ReminderRun): Promise<number | null> {
  const { db, now } = run;
  const mark = db.doc(SWEEP_MARK);
  const last = millis((await mark.get()).get("at"));
  if (last && now - last < SWEEP_EVERY_MS) return null;

  let scheduled = 0;
  let cursor: string | null = null;
  for (;;) {
    let query = db
      .collection(PROFILES)
      .where("pushReminderEnabled", "==", true)
      .orderBy(FieldPath.documentId())
      .select(...REMINDER_FIELDS)
      .limit(PAGE);
    if (cursor !== null) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;
    const schedules = await db.getAll(
      ...page.docs.map((doc) => db.collection(SCHEDULE).doc(doc.id)),
    );
    await inParallel(
      page.docs.map((profile, i) => ({ profile, schedule: schedules[i] })),
      async ({ profile, schedule }) => {
        try {
          const settings = readSettings(profile.data());
          if (!settings || schedule.get("settings") === fingerprint(settings)) return;
          // From when to look for its next moment: not before the last pass,
          // which dealt with what was known then (the very first one starts
          // at the current slot). Nothing in the profile says when the setting
          // changed, only when anything did: someone choosing 18:00 at 18:10
          // may hear from us at once, rather than someone reading at 18:01
          // missing the reminder set for 18:00.
          const after = Math.max(millis(schedule.get("after")), last || slotStart(now) - 1);
          const next = scheduleOf(settings, after);
          // Only over what was read: a run that sent meanwhile moved `after`,
          // and putting it back would send twice. The next pass looks again.
          if (schedule.updateTime) {
            await schedule.ref.update(next, { lastUpdateTime: schedule.updateTime });
          } else {
            await schedule.ref.create(next);
          }
          scheduled++;
        } catch (error) {
          // One profile must not keep the ones after it from being scheduled.
          logger.error(`dailyReadingReminder: profile ${profile.id} not scheduled`, error);
        }
      },
    );
    if (page.size < PAGE) break;
    cursor = page.docs[page.size - 1].id;
  }
  await mark.set({ at: Timestamp.fromMillis(now) });
  return scheduled;
}

// ---- Sending ---------------------------------------------------------------------

/** Sends a profile the reminder that is due, if any; returns the devices reached. */
async function remindProfile(run: ReminderRun, ref: DocumentReference): Promise<number> {
  const { db, now } = run;
  const profileRef = db.collection(PROFILES).doc(ref.id);

  // Decided and written down in one step, on the profile as it is now: the
  // settings may have changed, and the texts been read, since it was scheduled.
  const message = await db.runTransaction(async (tx) => {
    const [schedule, profile] = (await tx.getAll(ref, profileRef, {
      fieldMask: ["dueAt", "after", ...REMINDER_FIELDS],
    })) as [DocumentSnapshot, DocumentSnapshot];
    if (!schedule.exists || millis(schedule.get("dueAt")) > now) return null;
    const prefs = profile.data() ?? {};
    const settings = readSettings(prefs);
    if (!settings) {
      tx.delete(ref);
      return null;
    }
    tx.set(ref, scheduleOf(settings, now));
    const due = dueReminder(settings, millis(schedule.get("after")), now);
    return due && buildReminder(prefs, due.kind, dayKey(due.moment, settings.timeZone));
  });
  if (!message) return 0;

  const result = await run.send(message);
  const invalidTokens = result.responses
    .map((r, i) => (r.error && INVALID_TOKEN_CODES.has(r.error.code) ? message.tokens[i] : null))
    .filter((t): t is string => t !== null);
  if (invalidTokens.length > 0) {
    await profileRef.update({ fcmTokens: FieldValue.arrayRemove(...invalidTokens) });
  }
  return result.successCount;
}

/** The notification, or null when no device or nothing left to read. */
export function buildReminder(
  prefs: Record<string, unknown>,
  kind: ReminderKind,
  today: string,
): MulticastMessage | null {
  const tokens = list(prefs.fcmTokens).filter(
    (t): t is string => typeof t === "string" && t.length > 0,
  );
  const readingIds = list(prefs.dailyReadingIds).map(String);
  // The readings of the moment count like the texts, but the weekly paracha
  // (chnei mikra) is not a reading of the day.
  const readingOptions = list(prefs.dailyReadingOptions).filter((k) => k !== "parasha");
  const total = readingIds.length + readingOptions.length;
  if (tokens.length === 0 || total === 0) return null;

  // Same rule as countDailyProgress (src/services/userPreferencesService.ts):
  // only what is still on the list counts as read, a text since removed must
  // not silence the reminder.
  const progress = prefs.dailyReadingProgress as
    | { date?: unknown; completedIds?: unknown; completedOptions?: unknown }
    | null
    | undefined;
  const isToday = progress?.date === today;
  const readIds = new Set(isToday ? list(progress.completedIds).map(String) : []);
  const readOptions = new Set(isToday ? list(progress.completedOptions) : []);
  const remaining =
    readingIds.filter((id) => !readIds.has(id)).length +
    readingOptions.filter((k) => !readOptions.has(k)).length;
  if (remaining === 0) return null;

  const locale = COPY[typeof prefs.pushLocale === "string" ? prefs.pushLocale : "fr"] ?? COPY.fr;
  const copy = locale[kind];
  return {
    tokens,
    notification: { title: copy.title, body: copy.body(remaining) },
    // Deep link, followed by pushService.initDeepLinks in the app.
    data: { url: "/bibliotheque/lecture-du-jour" },
    apns: { payload: { aps: { sound: "default" } } },
  };
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
