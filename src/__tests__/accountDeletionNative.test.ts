import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import fr from "../locales/fr";

/**
 * Deleting an account from the native app. Google was confirmed with the
 * web's popup, which does not open in the webview: an account created with
 * Google could not be deleted from the app at all. And deleting an Apple
 * account has to withdraw the access given to the app (App Store guideline
 * 5.1.1(v)), which takes the authorization code of the confirmation.
 */

const {
  authMock,
  listeners,
  platform,
  plugin,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  deleteUser,
  post,
  captureException,
} = vi.hoisted(() => ({
  authMock: { currentUser: null as unknown },
  listeners: [] as (() => void)[],
  platform: { name: "ios" },
  plugin: { signInWithGoogle: vi.fn(), signInWithApple: vi.fn(), signOut: vi.fn() },
  reauthenticateWithCredential: vi.fn(),
  reauthenticateWithPopup: vi.fn(),
  deleteUser: vi.fn(),
  post: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => platform.name },
  CapacitorHttp: { post },
  registerPlugin: () => ({}),
}));
vi.mock("../config/platform", () => ({
  isNativeApp: true,
  get appPlatform() {
    return platform.name;
  },
}));
vi.mock("../firebase/core", () => ({ app: {}, auth: authMock, googleAuthProvider: {} }));
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: vi.fn((_auth: unknown, listener: () => void) => {
    listeners.push(listener);
    return () => {};
  }),
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  deleteUser,
  signOut: vi.fn(),
  EmailAuthProvider: { credential: vi.fn() },
  GoogleAuthProvider: {
    credential: (idToken: string, accessToken?: string) => ({ google: idToken, accessToken }),
  },
  OAuthProvider: class {
    credential(options: unknown) {
      return { apple: options };
    }
  },
}));
vi.mock("@capacitor-firebase/authentication", () => ({ FirebaseAuthentication: plugin }));
vi.mock("../services/userPreferencesService", () => ({
  userPreferencesService: { deletePreferences: vi.fn(() => Promise.resolve()) },
  clearPreferencesCache: vi.fn(),
}));
vi.mock("../services/parcours/cloud", () => ({ deleteAccountParcours: vi.fn() }));
vi.mock("../services/feedbackService", () => ({ forgetSupportThreads: vi.fn() }));
vi.mock("../services/pushService", () => ({
  pushService: { detachDevice: vi.fn(() => Promise.resolve()) },
}));
vi.mock("../services/analyticsService", () => ({
  analyticsService: { capture: vi.fn(), captureException, reset: vi.fn() },
}));

const { authService } = await import("../services/authService");
const { default: SecuritySettings } = await import("../views/profilePage/SecuritySettings.vue");

function account(...providers: string[]) {
  const now = new Date().toUTCString();
  return {
    uid: "u1",
    email: "sarah@mail.fr",
    providerData: providers.map((providerId) => ({ providerId })),
    getIdToken: () => Promise.resolve("firebase-id-token"),
    getIdTokenResult: () => Promise.resolve({ authTime: now, issuedAtTime: now }),
  };
}

async function flush() {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
    await nextTick();
  }
}

async function mountSecurity() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:rest(.*)", component: { render: () => null } }],
  });
  await router.push("/profile/security");
  const host = document.createElement("div");
  createApp({ render: () => h(SecuritySettings) })
    .use(createI18n({ legacy: false, locale: "fr", messages: { fr } }))
    .use(router)
    .mount(host);
  await flush();
  const button = (label: string) =>
    [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
  return { host, button };
}

beforeEach(() => {
  vi.clearAllMocks();
  listeners.length = 0;
  platform.name = "ios";
  plugin.signInWithGoogle.mockResolvedValue({
    credential: { idToken: "google-id", accessToken: "google-access" },
  });
  plugin.signInWithApple.mockResolvedValue({
    credential: { idToken: "apple-id", nonce: "raw", authorizationCode: "apple-code" },
  });
  plugin.signOut.mockResolvedValue(undefined);
  reauthenticateWithCredential.mockResolvedValue({});
  reauthenticateWithPopup.mockRejectedValue(new Error("no popup in the webview"));
  deleteUser.mockResolvedValue(undefined);
  post.mockResolvedValue({ status: 200, data: {} });
});

describe("a Google account, from the app", () => {
  it("is confirmed with the system's account picker, never with a popup", async () => {
    const user = account("google.com");
    authMock.currentUser = user;
    await authService.reauthenticateWithGoogle();
    expect(reauthenticateWithPopup).not.toHaveBeenCalled();
    expect(reauthenticateWithCredential).toHaveBeenCalledWith(user, {
      google: "google-id",
      accessToken: "google-access",
    });
  });

  it("is deleted from the account screen, all the way", async () => {
    authMock.currentUser = account("google.com");
    const { button } = await mountSecurity();
    button(fr.security.deleteMyAccount)!.click();
    await flush();
    button(fr.security.confirmWithGoogle)!.click();
    await vi.waitFor(() => expect(deleteUser).toHaveBeenCalledTimes(1));
    // Nothing to withdraw at Apple.
    expect(post).not.toHaveBeenCalled();
  });

  it("says so when another account is picked, and deletes nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    authMock.currentUser = account("google.com");
    reauthenticateWithCredential.mockRejectedValue(
      Object.assign(new Error("Firebase"), { code: "auth/user-mismatch" }),
    );
    const { host, button } = await mountSecurity();
    button(fr.security.deleteMyAccount)!.click();
    await flush();
    button(fr.security.confirmWithGoogle)!.click();
    await vi.waitFor(() => expect(host.textContent).toContain(fr.security.deleteWrongAccount));
    // Next to the button just touched, not at the top of the page, out of sight.
    expect(button(fr.common.cancel)!.parentElement!.previousElementSibling?.textContent).toContain(
      fr.security.deleteWrongAccount,
    );
    expect(deleteUser).not.toHaveBeenCalled();
  });
});

describe("an Apple account, from the app", () => {
  it("withdraws the access given to the app, before the account goes", async () => {
    authMock.currentUser = account("apple.com");
    await authService.reauthenticateWithApple();
    await authService.deleteAccount();

    expect(post).toHaveBeenCalledTimes(1);
    const request = post.mock.calls[0][0];
    expect(request.url).toContain("/v2/accounts:revokeToken");
    expect(request.data).toEqual({
      providerId: "apple.com",
      tokenType: "CODE",
      token: "apple-code",
      idToken: "firebase-id-token",
    });
    expect(request.headers["X-Ios-Bundle-Identifier"]).toBe("fr.petitejerusalem.app");
    expect(post.mock.invocationCallOrder[0]).toBeLessThan(deleteUser.mock.invocationCallOrder[0]);
  });

  it("is deleted all the same when the withdrawal is refused, without leaking the code", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    post.mockResolvedValue({ status: 400, data: { error: { message: "INVALID_IDP_RESPONSE" } } });
    authMock.currentUser = account("apple.com");
    await authService.reauthenticateWithApple();
    await authService.deleteAccount();
    expect(deleteUser).toHaveBeenCalledTimes(1);
    const reported = String(captureException.mock.calls[0][0]);
    expect(reported).toContain("INVALID_IDP_RESPONSE");
    expect(reported).not.toContain("apple-code");
  });

  it("is deleted all the same when the server never answers", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      post.mockReturnValue(new Promise(() => {}));
      authMock.currentUser = account("apple.com");
      await authService.reauthenticateWithApple();
      const deletion = authService.deleteAccount();
      await vi.advanceTimersByTimeAsync(10_000);
      await deletion;
      expect(deleteUser).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("linked to Google too: the iOS app confirms with Apple, Android with Google", async () => {
    authMock.currentUser = account("google.com", "apple.com");
    const ios = await mountSecurity();
    ios.button(fr.security.deleteMyAccount)!.click();
    await flush();
    expect(ios.button(fr.security.confirmWithApple)).toBeDefined();

    platform.name = "android";
    const android = await mountSecurity();
    android.button(fr.security.deleteMyAccount)!.click();
    await flush();
    expect(android.button(fr.security.confirmWithGoogle)).toBeDefined();
  });
});

describe("the account screen opened before the verdict of Firebase", () => {
  it("shows the password form once the account is known", async () => {
    authMock.currentUser = null;
    const { host } = await mountSecurity();
    expect(host.textContent).not.toContain(fr.security.changePasswordBtn);
    authMock.currentUser = account("password");
    listeners.forEach((listener) => listener());
    await flush();
    expect(host.textContent).toContain(fr.security.changePasswordBtn);
  });
});

describe("signing out", () => {
  it("does not wait for a native layer that stays silent", async () => {
    vi.useFakeTimers();
    try {
      plugin.signOut.mockReturnValue(new Promise(() => {}));
      authMock.currentUser = account("google.com");
      let out = false;
      void authService.logout().then(() => (out = true));
      await vi.advanceTimersByTimeAsync(3500);
      expect(out).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
