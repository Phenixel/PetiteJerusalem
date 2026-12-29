import type { LocalNotificationsPlugin } from "@capacitor/local-notifications";
import { analyticsService } from "./analyticsService";

/**
 * What the two services that schedule reminders on the phone share (the
 * zmanim, Mon parcours): replacing what is pending with a new plan.
 *
 * Both used to cancel everything first, then work the new plan out: anything
 * that failed in between (a message chunk that does not load, a schedule the
 * system refuses) left the phone with no reminder at all, in silence, until
 * the app was opened again. The plan now comes ready-made, and what is
 * pending only leaves when the plan does not have it any more.
 */

export interface LocalReminder {
  id: number;
  at: Date;
  title: string;
  body: string;
  /** Read back when the notification is touched. */
  extra: Record<string, unknown>;
}

export interface ReminderChannel {
  id: string;
  name: string;
  description: string;
}

/**
 * What a plan says, to tell whether it has changed. `exact`: whether Android
 * allows exact alarms. A reminder is exact or not from the moment it is
 * scheduled, so once they are allowed the same plan must be handed over again.
 */
function signatureOf(channel: ReminderChannel, reminders: LocalReminder[], exact: boolean): string {
  return JSON.stringify([
    channel,
    exact,
    reminders.map(({ id, at, title, body, extra }) => [id, at.getTime(), title, body, extra]),
  ]);
}

export class ReminderSet {
  /** The plan this launch has already handed to the system. */
  private scheduled: string | null = null;

  /** `owns`: the ids of these reminders, the others are never touched. */
  constructor(private readonly owns: (id: number) => boolean) {}

  /** Cancels the ones of ours that are pending, all or those `stale` names. */
  async cancel(stale: (id: number) => boolean = () => true): Promise<void> {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    const { notifications } = await LocalNotifications.getPending();
    const gone = notifications.filter(({ id }) => this.owns(id) && stale(id));
    if (gone.length === 0) return;
    this.scheduled = null;
    await LocalNotifications.cancel({ notifications: gone.map(({ id }) => ({ id })) });
  }

  /**
   * Puts `reminders` in the place of what is pending. The ones that no longer
   * belong go first: iOS keeps the 64 nearest notifications and drops the
   * others, so the old plan and the new one must not be pending together. The
   * others are overwritten in place, by their id.
   */
  async replace(reminders: LocalReminder[], channel: ReminderChannel): Promise<void> {
    if (reminders.length === 0) return this.cancel();
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    const { notifications } = await LocalNotifications.getPending();
    // Android also lists the ones that have already rung, as long as they stay
    // in the notification shade: what counts is that none of ours is missing.
    const pending = new Set(notifications.map(({ id }) => id).filter(this.owns));
    const wanted = new Set(reminders.map(({ id }) => id));

    const exact = await exactAlarmsAllowed(LocalNotifications);
    const signature = signatureOf(channel, reminders, exact);
    if (signature === this.scheduled && [...wanted].every((id) => pending.has(id))) return;
    this.scheduled = null;

    await this.cancel((id) => !wanted.has(id));
    await ensureChannel(LocalNotifications, channel);
    await LocalNotifications.schedule({
      notifications: reminders.map(({ id, at, title, body, extra }) => ({
        id,
        title,
        body,
        // Without `allowWhileIdle`, Android holds the notification until its
        // next idle window, and « ten minutes before » would come after.
        schedule: { at, allowWhileIdle: true },
        channelId: channel.id,
        // Asking for an exact alarm Android does not allow opens « Alarms &
        // reminders » in the settings, on every return to the app. The reminders
        // page is where that is asked for.
        isExactNotification: exact,
        extra,
      })),
    });
    this.scheduled = signature;
  }
}

/**
 * Whether reminders ring on time. From Android 12 on, without « Alarms &
 * reminders », the system moves them by a few minutes; elsewhere (iOS), the
 * setting does not exist and there is nothing to ask for.
 */
export async function exactAlarmsAllowed(
  notifications: LocalNotificationsPlugin,
): Promise<boolean> {
  try {
    return (await notifications.checkExactNotificationSetting()).exact_alarm !== "denied";
  } catch {
    return true;
  }
}

/**
 * The Android channel of these reminders: with one of their own, they can be
 * muted without the others. No effect on iOS.
 */
async function ensureChannel(
  notifications: LocalNotificationsPlugin,
  { id, name, description }: ReminderChannel,
): Promise<void> {
  try {
    await notifications.createChannel({ id, name, description, importance: 4, visibility: 1 });
  } catch {
    // No channels on this platform (iOS).
  }
}

/** Reported once per launch and per flow: every return to the app tries again. */
const reported = new Set<string>();

/**
 * A plan that could not be handed to the system. What was pending is still
 * there, and the next return to the foreground tries again; but nobody would
 * know, so it goes to the error tracking. An old binary without the plugin is
 * not an error.
 */
export function reportReminderError(error: unknown, flow: string): void {
  if ((error as { code?: unknown } | null)?.code === "UNIMPLEMENTED") return;
  console.warn("Reminders not scheduled:", error);
  if (reported.has(flow)) return;
  reported.add(flow);
  analyticsService.captureException(error, { flow });
}
