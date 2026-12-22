import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick } from "vue";
import { createI18n } from "vue-i18n";
import fr from "../locales/fr";

/**
 * « Vérifier mon adresse »: an account made with a password had no way to
 * prove its address, and what the person booked with it as a guest, from
 * another device, never joined the account.
 */

const { authMock, sendEmailVerification, reload, migrate } = vi.hoisted(() => ({
  authMock: { currentUser: null as unknown, languageCode: "" },
  sendEmailVerification: vi.fn(),
  reload: vi.fn(),
  migrate: vi.fn(),
}));

vi.mock("../firebase/core", () => ({ app: {}, auth: authMock, googleAuthProvider: {} }));
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, listener: (user: unknown) => void) => {
    listener(authMock.currentUser);
    return () => {};
  },
  sendEmailVerification,
  reload,
  GoogleAuthProvider: class {},
  OAuthProvider: class {},
  EmailAuthProvider: {},
}));
vi.mock("@capacitor-firebase/authentication", () => ({ FirebaseAuthentication: {} }));
vi.mock("../services/userPreferencesService", () => ({
  userPreferencesService: {},
  clearPreferencesCache: vi.fn(),
}));
vi.mock("../services/analyticsService", () => ({
  analyticsService: { capture: vi.fn(), captureException: vi.fn(), reset: vi.fn() },
}));
vi.mock("../services/reservationService", () => ({
  reservationService: { migrateGuestReservations: migrate },
}));

const account = (providerId = "password", emailVerified = false) => ({
  uid: "u1",
  email: "sarah@example.com",
  displayName: "Sarah",
  emailVerified,
  providerData: [{ providerId }],
  getIdToken: vi.fn(() => Promise.resolve("token")),
});
type Account = ReturnType<typeof account>;

const PENDING = "pj_email_verification";
const text = fr.profile.verifyEmail;

/** The page as it opens on this account. */
async function open(user: Account) {
  authMock.currentUser = user;
  vi.resetModules();
  const { default: EmailVerification } = await import("../views/profilePage/EmailVerification.vue");
  const host = document.createElement("div");
  const app = createApp({ render: () => h(EmailVerification, { userId: user.uid }) });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } })).mount(host);
  await nextTick();
  const button = (label: string) =>
    [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
  return { host, button, close: () => app.unmount() };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sendEmailVerification.mockResolvedValue(undefined);
  reload.mockResolvedValue(undefined);
  migrate.mockResolvedValue(1);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("« Vérifier mon adresse »", () => {
  it("is only offered to a password account whose address is not verified", async () => {
    for (const user of [account("google.com"), account("apple.com"), account("password", true)]) {
      const { host, close } = await open(user);
      expect(host.textContent).toBe("");
      close();
    }
    const { button, close } = await open(account());
    expect(button(text.action)).toBeDefined();
    close();
  });

  it("sends nothing by itself, and says so once the email has left", async () => {
    const user = account();
    const { host, button, close } = await open(user);
    expect(sendEmailVerification).not.toHaveBeenCalled();

    button(text.action)!.click();
    await vi.waitFor(() => expect(host.textContent).toContain(text.sent));
    expect(sendEmailVerification).toHaveBeenCalledExactlyOnceWith(user);
    expect(authMock.languageCode).toBe("fr");
    expect(host.textContent).not.toContain(text.hint);
    close();

    // Coming back to the page later: still the same step, no second email.
    const again = await open(user);
    expect(again.host.textContent).toContain(text.sent);
    expect(sendEmailVerification).toHaveBeenCalledTimes(1);
    again.close();
  });

  it("says when the email could not leave, and lets try again", async () => {
    sendEmailVerification.mockRejectedValueOnce(
      Object.assign(new Error("Firebase"), { code: "auth/too-many-requests" }),
    );
    const { host, button, close } = await open(account());
    button(text.action)!.click();
    await vi.waitFor(() => expect(host.textContent).toContain(text.tooMany));
    expect(button(text.action)!.disabled).toBe(false);
    expect(localStorage.getItem(PENDING)).toBeNull();
    close();
  });

  it("renews the token, then moves the guest's bookings, once verified", async () => {
    localStorage.setItem(PENDING, "u1");
    localStorage.setItem("pj_guest_id", "guest-1");
    const user = account();
    const { host, button, close } = await open(user);

    button(text.check)!.click();
    await vi.waitFor(() => expect(host.textContent).toContain(text.notYet));
    expect(migrate).not.toHaveBeenCalled();

    reload.mockImplementation((current: Account) => {
      current.emailVerified = true;
      return Promise.resolve();
    });
    button(text.check)!.click();
    await vi.waitFor(() => expect(host.textContent).toBe(text.done));
    expect(user.getIdToken).toHaveBeenCalledWith(true);
    expect(migrate).toHaveBeenCalledExactlyOnceWith("sarah@example.com", "u1", "Sarah", "guest-1");
    expect(user.getIdToken.mock.invocationCallOrder[0]).toBeLessThan(
      migrate.mock.invocationCallOrder[0],
    );
    expect(localStorage.getItem(PENDING)).toBeNull();
    close();
  });

  it("notices the link was opened when the person comes back to the page", async () => {
    localStorage.setItem(PENDING, "u1");
    const { host, close } = await open(account());
    reload.mockImplementation((current: Account) => {
      current.emailVerified = true;
      return Promise.resolve();
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(host.textContent).toBe(text.done));
    close();
  });
});

describe("at the next launch", () => {
  async function resume(user: Account | null) {
    authMock.currentUser = user;
    vi.resetModules();
    const { resumeEmailVerification } = await import("../services/emailVerificationService");
    await resumeEmailVerification();
  }

  it("moves the bookings of an address verified with the app closed", async () => {
    localStorage.setItem(PENDING, "u1");
    await resume(account("password", true));
    expect(migrate).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(PENDING)).toBeNull();
  });

  it("tries again at the one after when the bookings could not move", async () => {
    localStorage.setItem(PENDING, "u1");
    migrate.mockRejectedValueOnce(new Error("offline"));
    await resume(account("password", true));
    expect(localStorage.getItem(PENDING)).toBe("u1");
  });

  it("forgets the email of an account that has left", async () => {
    localStorage.setItem(PENDING, "u1");
    await resume(null);
    expect(migrate).not.toHaveBeenCalled();
    expect(localStorage.getItem(PENDING)).toBeNull();
  });
});
