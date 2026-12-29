import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Replacing the reminders pending on the phone. Everything was cancelled
 * before the new plan was worked out: a failure in between left the phone
 * with no reminder at all, and nobody knew.
 */

const { phone, plugin, captureException } = vi.hoisted(() => {
  const phone = { pending: new Map<number, { id: number; at: number; title: string }>() };
  return {
    phone,
    captureException: vi.fn(),
    plugin: {
      getPending: vi.fn(),
      cancel: vi.fn(),
      schedule: vi.fn(),
      createChannel: vi.fn(),
      addListener: vi.fn(),
      checkPermissions: vi.fn(),
      checkExactNotificationSetting: vi.fn(),
    },
  };
});

vi.mock("@capacitor/local-notifications", () => ({ LocalNotifications: plugin }));
vi.mock("../config/platform", () => ({ isNativeApp: true, appPlatform: "ios" }));
vi.mock("../services/analyticsService", () => ({
  analyticsService: { capture: vi.fn(), captureException },
}));

import { PARCOURS_ID_BASE } from "../services/parcours/reminders";

type Wanted = { id: number; at: Date; title: string; body: string; slot: string };
const reminder = (rank: number, title = `reminder ${rank}`): Wanted => ({
  id: PARCOURS_ID_BASE + rank,
  at: new Date(2030, 0, 1 + rank),
  title,
  body: "",
  slot: "day",
});
const CHANNEL = { name: "Parcours", description: "" };
const OTHER_APP_PART = 7;

async function launch() {
  vi.resetModules();
  const { parcoursReminderService } = await import("../services/parcoursReminderService");
  return parcoursReminderService;
}
const ids = () => [...phone.pending.keys()].sort((a, b) => a - b);

beforeEach(() => {
  vi.clearAllMocks();
  phone.pending = new Map([[OTHER_APP_PART, { id: OTHER_APP_PART, at: 0, title: "push" }]]);
  plugin.getPending.mockImplementation(async () => ({
    notifications: [...phone.pending.values()],
  }));
  plugin.cancel.mockImplementation(async (o: { notifications: { id: number }[] }) =>
    o.notifications.forEach(({ id }) => phone.pending.delete(id)),
  );
  plugin.schedule.mockImplementation(
    async (o: { notifications: { id: number; title: string; schedule: { at: Date } }[] }) =>
      o.notifications.forEach(({ id, title, schedule }) =>
        phone.pending.set(id, { id, title, at: schedule.at.getTime() }),
      ),
  );
  plugin.createChannel.mockResolvedValue(undefined);
  plugin.checkPermissions.mockResolvedValue({ display: "granted" });
  plugin.checkExactNotificationSetting.mockResolvedValue({ exact_alarm: "granted" });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("replacing the pending reminders", () => {
  it("a schedule the system refuses keeps the ones already pending, and is reported", async () => {
    const service = await launch();
    await service.schedule([reminder(0), reminder(1)], CHANNEL);
    plugin.schedule.mockRejectedValue(new Error("the system says no"));
    await service.schedule([reminder(0, "moved"), reminder(1, "moved")], CHANNEL);
    await service.schedule([reminder(0, "again"), reminder(1, "again")], CHANNEL);

    expect(ids()).toEqual([OTHER_APP_PART, PARCOURS_ID_BASE, PARCOURS_ID_BASE + 1]);
    // Once per launch: every return to the app tries again.
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException.mock.calls[0][1]).toEqual({ flow: "parcours_reminders" });
  });

  it("only what the plan no longer has is cancelled, and never someone else's", async () => {
    const service = await launch();
    await service.schedule([reminder(0), reminder(1), reminder(2)], CHANNEL);
    await service.schedule([reminder(0), reminder(1, "moved")], CHANNEL);
    expect(plugin.cancel).toHaveBeenCalledTimes(1);
    expect(plugin.cancel).toHaveBeenCalledWith({ notifications: [{ id: PARCOURS_ID_BASE + 2 }] });
    expect(phone.pending.get(PARCOURS_ID_BASE + 1)?.title).toBe("moved");
    expect(ids()).toContain(OTHER_APP_PART);
  });

  it("an unchanged plan touches nothing", async () => {
    const service = await launch();
    await service.schedule([reminder(0), reminder(1)], CHANNEL);
    await service.schedule([reminder(0), reminder(1)], CHANNEL);
    expect(plugin.schedule).toHaveBeenCalledTimes(1);
    expect(plugin.cancel).not.toHaveBeenCalled();
  });

  it("an unchanged plan is scheduled again when the system has lost it", async () => {
    const service = await launch();
    await service.schedule([reminder(0), reminder(1)], CHANNEL);
    phone.pending.delete(PARCOURS_ID_BASE + 1);
    await service.schedule([reminder(0), reminder(1)], CHANNEL);
    expect(ids()).toContain(PARCOURS_ID_BASE + 1);
  });

  // « 10 minutes before » stayed late for as long as the plan did not change.
  it("an unchanged plan is scheduled again once exact alarms are allowed", async () => {
    plugin.checkExactNotificationSetting.mockResolvedValue({ exact_alarm: "denied" });
    const service = await launch();
    await service.schedule([reminder(0)], CHANNEL);
    plugin.checkExactNotificationSetting.mockResolvedValue({ exact_alarm: "granted" });
    await service.schedule([reminder(0)], CHANNEL);
    await service.schedule([reminder(0)], CHANNEL);
    expect(plugin.schedule).toHaveBeenCalledTimes(2);
  });

  // The plugin opens « Alarms & reminders » in the settings for an exact alarm
  // Android does not allow: on every return to the app, nobody asked for it.
  it("asks for an exact alarm only where Android allows it", async () => {
    const asked = () =>
      plugin.schedule.mock.lastCall![0].notifications.map(
        (n: { isExactNotification: boolean }) => n.isExactNotification,
      );
    const service = await launch();
    await service.schedule([reminder(0), reminder(1)], CHANNEL);
    expect(asked()).toEqual([true, true]);
    plugin.checkExactNotificationSetting.mockResolvedValue({ exact_alarm: "denied" });
    await service.schedule([reminder(0), reminder(1)], CHANNEL);
    expect(asked()).toEqual([false, false]);
  });

  // Android keeps listing a reminder that has rung until it is swiped away.
  it("a reminder still in the notification shade does not schedule the plan again", async () => {
    const service = await launch();
    await service.schedule([reminder(0), reminder(1)], CHANNEL);
    await service.schedule([reminder(1)], CHANNEL);
    phone.pending.set(PARCOURS_ID_BASE, { id: PARCOURS_ID_BASE, at: 0, title: "rung" });
    await service.schedule([reminder(1)], CHANNEL);
    expect(plugin.schedule).toHaveBeenCalledTimes(2);
  });

  it("a phone without that setting schedules all the same", async () => {
    plugin.checkExactNotificationSetting.mockRejectedValue(new Error("not implemented on ios"));
    const service = await launch();
    await service.schedule([reminder(0)], CHANNEL);
    await service.schedule([reminder(0)], CHANNEL);
    expect(plugin.schedule).toHaveBeenCalledTimes(1);
    expect(captureException).not.toHaveBeenCalled();
  });

  it("turned off, they all go, and only ours", async () => {
    const service = await launch();
    await service.schedule([reminder(0), reminder(1)], CHANNEL);
    await service.schedule([], CHANNEL);
    expect(ids()).toEqual([OTHER_APP_PART]);
  });

  it("an old binary without the plugin is not an error", async () => {
    const service = await launch();
    plugin.getPending.mockRejectedValue(
      Object.assign(new Error("not implemented"), { code: "UNIMPLEMENTED" }),
    );
    await service.schedule([reminder(0)], CHANNEL);
    expect(captureException).not.toHaveBeenCalled();
  });
});

describe("the zmanim reminders", () => {
  it("messages that do not load leave the pending ones alone", async () => {
    localStorage.clear();
    vi.resetModules();
    const { zmanReminderService } = await import("../services/zmanReminderService");
    // The reminder before Shabbat is on by default: something is scheduled.
    await zmanReminderService.refresh();
    const before = ids();
    expect(before.length).toBeGreaterThan(1);

    vi.resetModules();
    vi.doMock("../i18n", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../i18n")>()),
      loadLocaleMessages: () => Promise.reject(new Error("chunk gone")),
    }));
    const next = await import("../services/zmanReminderService");
    await next.zmanReminderService.refresh();
    expect(ids()).toEqual(before);
    expect(captureException).toHaveBeenCalledWith(expect.any(Error), { flow: "zman_reminders" });
    vi.doUnmock("../i18n");
  });
});
