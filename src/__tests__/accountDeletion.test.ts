import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import fr from "../locales/fr";

/**
 * Supprimer son compte. Firebase exige une connexion de moins de cinq minutes.
 *
 * - Un compte à mot de passe n'avait aucun moyen de se ré-authentifier depuis
 *   l'écran : passé cinq minutes, la suppression échouait, il fallait se
 *   déconnecter et se reconnecter. Le mot de passe se saisit désormais dans
 *   la confirmation.
 * - La connexion récente se vérifiait avec l'horloge de l'appareil. En retard,
 *   elle laissait passer une connexion trop ancienne : préférences et
 *   marque-pages étaient purgés, puis Firebase refusait la suppression, et le
 *   compte restait, vide. Le contrôle compare deux instants du serveur.
 */

const { authMock, reauthenticateWithCredential, deleteUser, fetchMock } = vi.hoisted(() => ({
  authMock: { currentUser: null as unknown },
  reauthenticateWithCredential: vi.fn(() => Promise.resolve()),
  deleteUser: vi.fn((): Promise<unknown> => Promise.resolve()),
  fetchMock: vi.fn<(url: string, init: RequestInit) => Promise<unknown>>(() =>
    Promise.resolve({ ok: true }),
  ),
}));

vi.mock("../firebase/core", () => ({ app: {}, auth: authMock, googleAuthProvider: {} }));
vi.mock("../firebase/firestore", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  addDoc: vi.fn(),
  collection: vi.fn(),
  Timestamp: { now: vi.fn() },
}));
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: vi.fn(() => () => {}),
  updateProfile: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  signInWithRedirect: vi.fn(),
  signInWithPopup: vi.fn(),
  signInWithCredential: vi.fn(),
  reauthenticateWithPopup: vi.fn(),
  getRedirectResult: vi.fn(),
  signOut: vi.fn(),
  updatePassword: vi.fn(),
  reauthenticateWithCredential,
  deleteUser,
  EmailAuthProvider: { credential: (email: string, password: string) => ({ email, password }) },
  GoogleAuthProvider: { credential: vi.fn() },
  OAuthProvider: class {},
}));
vi.mock("@capacitor-firebase/authentication", () => ({
  FirebaseAuthentication: { signInWithGoogle: vi.fn(), signInWithApple: vi.fn(), signOut: vi.fn() },
}));
vi.mock("../services/userPreferencesService", () => ({ clearPreferencesCache: vi.fn() }));
vi.mock("../services/analyticsService", () => ({
  analyticsService: { capture: vi.fn(), captureException: vi.fn(), reset: vi.fn() },
}));

const { authService } = await import("../services/authService");
const { default: SecuritySettings } = await import("../views/profilePage/SecuritySettings.vue");

const MINUTE = 60_000;

/** Un utilisateur dont la connexion date de `ageMs` selon le serveur. */
function userSignedIn(ageMs: number, providers = ["password"]) {
  const issued = Date.UTC(2026, 9, 2, 12, 0, 0);
  return {
    uid: "u1",
    email: "sarah@mail.fr",
    providerData: providers.map((providerId) => ({ providerId })),
    getIdTokenResult: () =>
      Promise.resolve({
        authTime: new Date(issued - ageMs).toUTCString(),
        issuedAtTime: new Date(issued).toUTCString(),
        token: "id-token",
      }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  vi.useRealTimers();
});

/** What was asked of the server for the data of the account. */
const erased = () =>
  fetchMock.mock.calls
    .filter(([url]) => !url.includes("accounts:lookup"))
    .map(([url, init]) => `${init.method} ${url.split("/").slice(-2).join("/")}`);

describe("authService.deleteAccount et l'horloge de l'appareil", () => {
  it("refuse une connexion ancienne même si l'appareil retarde, sans rien purger", async () => {
    authMock.currentUser = userSignedIn(10 * MINUTE);
    // L'appareil croit qu'il ne s'est écoulé qu'une minute depuis la connexion.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 9, 2, 12, 0, 0) - 9 * MINUTE);

    await expect(authService.deleteAccount()).rejects.toMatchObject({
      code: "auth/requires-recent-login",
    });
    expect(erased()).toEqual([]);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("accepte une connexion récente même si l'appareil avance", async () => {
    authMock.currentUser = userSignedIn(1 * MINUTE);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 9, 2, 12, 0, 0) + 30 * MINUTE);

    await authService.deleteAccount();
    expect(deleteUser).toHaveBeenCalledTimes(1);
    // Then what it leaves: its settings, Mon parcours, the messages to the
    // team, with the identity of the account that has just gone.
    expect(erased()).toEqual([
      "DELETE userPreferences/u1",
      "DELETE parcours/u1",
      expect.stringMatching(/^POST .*\/forgetSupportThreads$/),
    ]);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init.headers).toMatchObject({ Authorization: "Bearer id-token" });
    }
    expect(deleteUser.mock.invocationCallOrder[0]).toBeLessThan(
      fetchMock.mock.invocationCallOrder[0],
    );
  });

  it("repart anonyme dans le suivi, comme à la déconnexion", async () => {
    authMock.currentUser = userSignedIn(1 * MINUTE);
    const { analyticsService } = await import("../services/analyticsService");
    vi.mocked(analyticsService.reset).mockClear();

    await authService.deleteAccount();
    expect(analyticsService.reset).toHaveBeenCalledTimes(1);
  });
});

async function flush() {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve();
    await nextTick();
  }
}

async function mountSecurity() {
  const i18n = createI18n({ legacy: false, locale: "fr", messages: { fr } });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/:rest(.*)", component: { render: () => null } }],
  });
  await router.push("/profil");
  await router.isReady();
  const host = document.createElement("div");
  document.body.appendChild(host);
  createApp({ render: () => h(SecuritySettings) })
    .use(i18n)
    .use(router)
    .mount(host);
  await flush();
  const button = (label: string) =>
    [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
  return { host, button };
}

describe("supprimer un compte à mot de passe", () => {
  it("demande le mot de passe et s'en sert pour se ré-authentifier", async () => {
    authMock.currentUser = userSignedIn(30 * MINUTE);
    // Après ré-authentification, la connexion est récente.
    reauthenticateWithCredential.mockImplementationOnce(() => {
      authMock.currentUser = { ...userSignedIn(0), email: "sarah@mail.fr" };
      return Promise.resolve();
    });
    const { host, button } = await mountSecurity();

    button(fr.security.deleteMyAccount)!.click();
    await flush();
    const confirm = button(fr.security.confirmDeletion)!;
    const field = host.querySelector<HTMLInputElement>("#delete-account-password");
    expect(field).not.toBeNull();
    expect(confirm.disabled).toBe(true);

    field!.value = "secret";
    field!.dispatchEvent(new Event("input"));
    await flush();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    await flush();

    expect(reauthenticateWithCredential).toHaveBeenCalledWith(expect.anything(), {
      email: "sarah@mail.fr",
      password: "secret",
    });
  });

  it("dit que le mot de passe est faux", async () => {
    authMock.currentUser = userSignedIn(30 * MINUTE);
    reauthenticateWithCredential.mockImplementationOnce(() =>
      Promise.reject(Object.assign(new Error("Firebase"), { code: "auth/invalid-credential" })),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { host, button } = await mountSecurity();

    button(fr.security.deleteMyAccount)!.click();
    await flush();
    const field = host.querySelector<HTMLInputElement>("#delete-account-password")!;
    field.value = "faux";
    field.dispatchEvent(new Event("input"));
    await flush();
    button(fr.security.confirmDeletion)!.click();
    await flush();

    expect(host.textContent).toContain(fr.security.wrongPassword);
    expect(deleteUser).not.toHaveBeenCalled();
  });
});

/**
 * Without a network, Firestore never settles a deletion and sends it later:
 * the screen stayed busy, and an account whose own deletion had failed could
 * still be emptied, hours after.
 */
describe("the network leaves during the deletion", () => {
  const silence = () => new Promise<never>(() => {});
  /** What Firebase says of the account once the deletion stayed unanswered. */
  const accountCheck = (answer: () => Promise<unknown>) =>
    fetchMock.mockImplementationOnce((url) => {
      expect(url).toContain("accounts:lookup");
      return answer();
    });
  const says = (message: string) => () =>
    Promise.resolve({ ok: false, json: () => Promise.resolve({ error: { message } }) });
  const found = () =>
    Promise.resolve({ ok: true, json: () => Promise.resolve({ users: [{ localId: "u1" }] }) });
  const refusal = (code: string) => Object.assign(new Error("Firebase"), { code });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  /** From the button to the answer of the screen, a minute at most. */
  async function deleteFromScreen() {
    authMock.currentUser = userSignedIn(0);
    const { host, button } = await mountSecurity();
    button(fr.security.deleteMyAccount)!.click();
    await flush();
    const field = host.querySelector<HTMLInputElement>("#delete-account-password")!;
    field.value = "secret";
    field.dispatchEvent(new Event("input"));
    await flush();
    const confirm = async () => {
      button(fr.security.confirmDeletion)!.click();
      await vi.advanceTimersByTimeAsync(60_000);
      await flush();
    };
    await confirm();
    return { host, button, confirm };
  }

  const steps: [string, () => void][] = [
    ["the confirmation", () => reauthenticateWithCredential.mockImplementationOnce(silence)],
    [
      "the deletion",
      () => {
        deleteUser.mockImplementationOnce(silence);
        accountCheck(silence);
      },
    ],
    [
      "the deletion, refused at once",
      () => {
        deleteUser.mockRejectedValueOnce(refusal("auth/network-request-failed"));
        accountCheck(() => Promise.reject(new TypeError("Failed to fetch")));
      },
    ],
  ];
  it.each(steps)("on %s: says so, erases nothing, and can be tried again", async (_step, lose) => {
    lose();
    const { host, button, confirm } = await deleteFromScreen();
    expect(host.textContent).toContain(fr.security.deleteNoAnswer);
    expect(button(fr.security.confirmDeletion)!.disabled).toBe(false);
    expect(erased()).toEqual([]);

    // The network is back, and the account still there.
    if (deleteUser.mock.calls.length) accountCheck(found);
    await confirm();
    expect(host.textContent).not.toContain(fr.security.deleteNoAnswer);
    expect(erased()).toHaveLength(3);
  });

  it("an answer lost for a deletion that went through is not a failure", async () => {
    deleteUser.mockImplementationOnce(silence);
    accountCheck(says("USER_NOT_FOUND"));
    const { host } = await deleteFromScreen();
    expect(host.textContent).not.toContain(fr.security.deleteNoAnswer);
    expect(erased()).toHaveLength(3);
  });

  // The SDK gives this answer the code of an account that is gone.
  it("a session revoked meanwhile is not taken for an account that is gone", async () => {
    deleteUser.mockImplementationOnce(silence);
    accountCheck(says("TOKEN_EXPIRED"));
    const { host, confirm } = await deleteFromScreen();
    expect(host.textContent).toContain(fr.security.deleteNoAnswer);
    expect(erased()).toEqual([]);

    // Nor at the next try, which asks for the password again.
    accountCheck(says("TOKEN_EXPIRED"));
    await confirm();
    expect(reauthenticateWithCredential).toHaveBeenCalledTimes(2);
    expect(deleteUser).toHaveBeenCalledTimes(2);
  });

  it("the next try learns that the account had gone, instead of a wrong password", async () => {
    deleteUser.mockImplementationOnce(silence);
    accountCheck(silence);
    const { host, confirm } = await deleteFromScreen();
    accountCheck(says("USER_NOT_FOUND"));
    await confirm();
    expect(reauthenticateWithCredential).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain(fr.security.wrongPassword);
    expect(erased()).toHaveLength(3);
  });

  it("an answer that comes late finishes the deletion, once", async () => {
    let answer: (value: unknown) => void = () => {};
    deleteUser.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    accountCheck(silence);
    await deleteFromScreen();
    expect(erased()).toEqual([]);
    answer(undefined);
    await flush();
    expect(erased()).toHaveLength(3);
    expect(await authService.finishUnansweredDeletion()).toBe(false);
    expect(erased()).toHaveLength(3);
  });

  it("an account that Firebase refuses to delete keeps its data", async () => {
    deleteUser.mockRejectedValueOnce(refusal("auth/internal-error"));
    const { host } = await deleteFromScreen();
    expect(host.textContent).toContain(fr.security.deleteError);
    expect(erased()).toEqual([]);
  });

  it("a server that stays silent on the data does not hold the screen", async () => {
    fetchMock.mockImplementation(silence);
    const { button } = await deleteFromScreen();
    expect(deleteUser).toHaveBeenCalledTimes(1);
    expect(button(fr.security.confirmDeletion)!.disabled).toBe(true); // the field is empty again
    expect(button(fr.common.cancel)!.disabled).toBe(false);
  });
});
