import {
  onAuthStateChanged,
  type User as FirebaseUser,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  reload,
  signInWithPopup,
  signInWithCredential,
  reauthenticateWithPopup,
  signOut,
  updateProfile,
  updatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
  GoogleAuthProvider,
  OAuthProvider,
  deleteUser,
  type AuthCredential,
  type OAuthCredential,
} from "firebase/auth";
import { FirebaseAuthentication } from "@capacitor-firebase/authentication";
import { auth, googleAuthProvider } from "../firebase/core";
import {
  AuthFlowError,
  RecentLoginRequiredError,
  authErrorCode,
  isAuthCancellation,
  isPasswordResetSilent,
  isUnanswered,
} from "./authErrors";
import { appPlatform, isNativeApp } from "../config/platform";
import type { User } from "../models/models";
import { clearPreferencesCache } from "./userPreferencesService";
import { analyticsService } from "./analyticsService";
import { moderationService } from "./moderationService";
import { eraseAccountData } from "./accountData";
import { withTimeout } from "./withTimeout";
import { authMethodOfProvider, lastAuthMethod, rememberAuthMethod } from "./lastAuthMethod";

export type { User };

/** Fenêtre pendant laquelle Firebase accepte une opération sensible sans reconnexion. */
const RECENT_LOGIN_MS = 5 * 60 * 1000;

/** The native layer has this long to sign out; the web layer does not wait. */
const NATIVE_SIGN_OUT_TIMEOUT_MS = 3000;

/** How long each request of the deletion of an account may stay unanswered. */
const ACCOUNT_TIMEOUT_MS = 15_000;

// Sans nom ni email, le nom reste vide : c'est à la vue de dire
// « Utilisateur » dans sa langue (common.anonymousUser), pas au service de
// figer un mot français dans le compte gardé sur l'appareil.
//
// Sans nom affiché (inscription par email, champ facultatif), le nom n'est
// jamais l'adresse entière : il part tel quel dans les données publiques
// (créateur d'une chaîne, nom d'une réservation), lisibles par tous. On
// garde ce qui précède « @ ».
function toUser(firebaseUser: FirebaseUser): User {
  const email = firebaseUser.email || "";
  return {
    id: firebaseUser.uid,
    name: firebaseUser.displayName || email.split("@")[0] || "",
    email,
  };
}

/**
 * Session optimiste : le dernier compte connu, gardé sur l'appareil.
 *
 * Au lancement, Firebase relit sa persistance locale avant de rendre son
 * premier verdict : quelques centaines de millisecondes sur le web, parfois
 * plusieurs secondes dans la webview native. Pendant ce temps, l'app se
 * croyait déconnectée : accueil anonyme, bandeau « Se connecter », thème par
 * défaut, puis tout basculait d'un coup à l'arrivée du verdict.
 *
 * On garde donc le dernier compte connu et onAuthChanged le sert
 * immédiatement à ses abonnés ; le verdict de Firebase confirme ensuite
 * (même compte, rien ne bouge) ou infirme (déconnecté entre-temps :
 * l'interface bascule et le cache est purgé). Purement une avance
 * d'affichage : les gardes de route et les actions attendent, elles, le vrai
 * verdict (getCurrentUser), et les règles Firestore restent la seule
 * protection des données.
 */
const LAST_USER_KEY = "pj-last-user";

function readLastKnownUser(): User | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(LAST_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<User>;
    if (typeof parsed.id !== "string" || typeof parsed.name !== "string") return null;
    return {
      id: parsed.id,
      name: parsed.name,
      email: typeof parsed.email === "string" ? parsed.email : "",
    };
  } catch {
    return null;
  }
}

function writeLastKnownUser(user: User | null): void {
  if (typeof localStorage === "undefined") return;
  try {
    if (user) localStorage.setItem(LAST_USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(LAST_USER_KEY);
  } catch {
    // Stockage plein ou indisponible : le démarrage repart sans optimisme.
  }
}

class AuthService {
  // Firebase ne rejoue pas onAuthStateChanged après un updateProfile : le nom
  // affiché changerait dans le profil, et nulle part ailleurs (bandeau, menu
  // du compte...) jusqu'au prochain rechargement. On garde donc la liste des
  // abonnés pour les prévenir nous-mêmes, voir notifyProfileChanged.
  private readonly profileListeners = new Set<(user: User | null) => void>();

  // Premier verdict de Firebase rendu ? Avant lui, onAuthChanged sert le
  // dernier compte connu (voir LAST_USER_KEY) ; après, auth fait foi et
  // l'optimisme n'a plus lieu d'être.
  private authResolved = false;

  /** What the last Apple confirmation gave, to withdraw the access with it. */
  private appleAuthorizationCode: string | null = null;

  /** The deletion under way, or the one whose answer never came. */
  private deletionAsked: { uid: string; idToken: string } | null = null;

  constructor() {
    onAuthStateChanged(auth, (firebaseUser: FirebaseUser | null) => {
      this.authResolved = true;
      // Le verdict fait référence : il devient le compte servi au prochain
      // lancement (et une déconnexion purge le cache).
      writeLastKnownUser(firebaseUser ? toUser(firebaseUser) : null);
      // Un compte connecté avant que l'appareil ne retienne la méthode : on
      // la lit dans le compte, pour que la prochaine connexion la rappelle.
      if (firebaseUser && lastAuthMethod() === null) {
        const method = authMethodOfProvider(firebaseUser.providerData?.[0]?.providerId);
        if (method) rememberAuthMethod(method);
      }
    });
  }

  /**
   * Firebase a-t-il rendu son premier verdict ? Avant, ce que sert
   * onAuthChanged est le dernier compte connu, une avance d'affichage : ce
   * qui engage (l'identification analytics, par exemple) doit attendre.
   */
  isAuthResolved(): boolean {
    return this.authResolved;
  }

  onAuthChanged(callback: (user: User | null) => void): () => void {
    // Une enveloppe, et non `callback` lui-même : deux abonnements passant la
    // même fonction resteraient deux entrées, et se désabonneraient chacun.
    const listener = (user: User | null) => callback(user);
    this.profileListeners.add(listener);
    // Firebase n'a pas encore rendu son premier verdict : on sert tout de
    // suite le dernier compte connu, pour que l'interface s'affiche d'emblée
    // dans le bon état (bandeau, accueil, thème). Le verdict suit, et
    // confirme ou corrige.
    if (!this.authResolved) {
      const lastKnown = readLastKnownUser();
      if (lastKnown) listener(lastKnown);
    }
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser: FirebaseUser | null) => {
      listener(firebaseUser ? toUser(firebaseUser) : null);
    });
    return () => {
      this.profileListeners.delete(listener);
      unsubscribe();
    };
  }

  /** Rejoue les abonnés d'onAuthChanged avec l'utilisateur courant. */
  private notifyProfileChanged(): void {
    const user = auth.currentUser ? toUser(auth.currentUser) : null;
    // Le compte gardé suit le nouveau nom, sinon le prochain lancement
    // afficherait l'ancien le temps du premier verdict.
    if (user) writeLastKnownUser(user);
    this.profileListeners.forEach((listener) => listener(user));
  }

  async getCurrentUser(): Promise<User | null> {
    return new Promise((resolve) => {
      const unsubscribe = onAuthStateChanged(auth, (user: FirebaseUser | null) => {
        resolve(user ? toUser(user) : null);
        unsubscribe();
      });
    });
  }

  // ===== MÉTHODES D'AUTHENTIFICATION =====

  async signUpWithEmail(email: string, password: string, displayName?: string): Promise<User> {
    // Modération App Store : le pseudo s'affiche publiquement (créateur de
    // session, participant). Vérifié AVANT la création du compte.
    moderationService.assertClean(displayName);

    const cred = await createUserWithEmailAndPassword(auth, email, password);

    if (displayName) {
      await updateProfile(cred.user, { displayName });
      // onAuthStateChanged a déjà servi le compte, avec l'email pour nom :
      // les abonnés (navbar, accueil) reçoivent le pseudo maintenant.
      this.notifyProfileChanged();
    }

    analyticsService.capture("signed_up", { method: "email" });
    rememberAuthMethod("email");
    return {
      id: cred.user.uid,
      name: displayName || cred.user.displayName || cred.user.email || "",
      email: cred.user.email || email,
    };
  }

  async signInWithEmail(email: string, password: string): Promise<User> {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    analyticsService.capture("signed_in", { method: "email" });
    rememberAuthMethod("email");
    return {
      id: cred.user.uid,
      name: cred.user.displayName || cred.user.email || "",
      email: cred.user.email || email,
    };
  }

  /**
   * L'email de réinitialisation du mot de passe, par Firebase Auth. Comme la
   * connexion par email, il passe par le SDK web, même dans l'app native
   * (skipNativeAuth) ; le lien mène à la page d'action de Firebase, que l'app
   * ne s'approprie pas (voir scripts/lib/app-links.mjs, `/__/auth/`).
   *
   * `languageCode` : la langue de l'interface, pour que l'email parte dans la
   * même. Une adresse sans compte ne se distingue pas d'une autre : avec la
   * protection contre l'énumération, Firebase ne le dit pas, et sans elle, son
   * `auth/user-not-found` est tu ici (isPasswordResetSilent).
   */
  async sendPasswordReset(email: string, languageCode: string): Promise<void> {
    auth.languageCode = languageCode;
    try {
      await sendPasswordResetEmail(auth, email);
    } catch (error) {
      if (isPasswordResetSilent(authErrorCode(error))) return;
      throw error;
    }
  }

  /** An account made with a password, whose address nobody has vouched for. */
  needsEmailVerification(): boolean {
    const user = auth.currentUser;
    return !!user?.email && !user.emailVerified && this.hasPasswordProvider();
  }

  /** Firebase's verification email, in the language of the interface. */
  async sendEmailVerification(languageCode: string): Promise<void> {
    if (!auth.currentUser) throw new AuthFlowError("noCurrentUser");
    auth.languageCode = languageCode;
    await sendEmailVerification(auth.currentUser);
  }

  /**
   * The account, once its address is verified, or null. The link opens in a
   * browser, where this session learns nothing of it: the account is read
   * again, then the token renewed, since the rules of Firestore only trust the
   * address the token says is verified (one hour late otherwise).
   */
  async refreshEmailVerification(): Promise<User | null> {
    const user = auth.currentUser;
    if (!user) return null;
    if (!user.emailVerified) await reload(user);
    if (!user.emailVerified) return null;
    await user.getIdToken(true);
    return toUser(user);
  }

  async signInWithGooglePopup(): Promise<User> {
    if (isNativeApp) {
      return this.signInWithGoogleNative();
    }
    const result = await signInWithPopup(auth, googleAuthProvider);
    analyticsService.capture("signed_in", { method: "google" });
    rememberAuthMethod("google");
    return toUser(result.user);
  }

  // App native : le plugin ouvre le sélecteur de compte Google natif et rend
  // les credentials (skipNativeAuth dans capacitor.config.ts) ; la connexion
  // Firebase se fait ensuite dans le SDK JS de la webview, pour que
  // onAuthStateChanged & co continuent de fonctionner comme sur le web.
  private async signInWithGoogleNative(): Promise<User> {
    const cred = await signInWithCredential(auth, await this.googleCredentialNative());
    analyticsService.capture("signed_in", { method: "google" });
    rememberAuthMethod("google");
    return toUser(cred.user);
  }

  /** The account picker of the system, down to the credential Firebase takes. */
  private async googleCredentialNative(): Promise<OAuthCredential> {
    const result = await this.pickGoogleAccountNative();
    const idToken = result.credential?.idToken;
    if (!idToken) {
      throw new AuthFlowError("googleSignInIncomplete");
    }
    return GoogleAuthProvider.credential(idToken, result.credential?.accessToken);
  }

  // Sur Android, le plugin passe par le Credential Manager, qui est cassé sur
  // certains appareils (Play Services obsolète, gestionnaire de mots de passe
  // tiers type Samsung Pass...) : l'appel échoue sans qu'aucune UI n'apparaisse.
  // Dans ce cas, on retente avec le sélecteur de compte Google classique
  // (useCredentialManager: false). On ne retente pas si l'utilisateur a
  // simplement annulé le sélecteur.
  private async pickGoogleAccountNative() {
    try {
      return await FirebaseAuthentication.signInWithGoogle();
    } catch (error) {
      if (appPlatform !== "android" || isAuthCancellation(error)) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      console.warn("Credential Manager indisponible, repli sur le sélecteur classique:", error);
      // Suivi du bug « bouton Google inerte » : mesure combien d'appareils
      // passent par le repli, et avec quelle erreur d'origine.
      analyticsService.capture("google_signin_fallback_used", {
        credential_manager_error: message,
      });
      return FirebaseAuthentication.signInWithGoogle({ useCredentialManager: false });
    }
  }

  // Connexion Apple. Requise par Apple (règle 4.8) sur l'app iOS dès lors que
  // l'on propose un autre login tiers (Google). Affichée côté UI uniquement sur iOS.
  async signInWithApple(): Promise<User> {
    const provider = new OAuthProvider("apple.com");

    if (isNativeApp) {
      // Flux natif iOS : la feuille "Sign in with Apple" du système, puis
      // bridge du credential (avec le rawNonce, spécificité Apple) vers le
      // SDK JS. La popup Firebase ne fonctionne pas en webview.
      const result = await FirebaseAuthentication.signInWithApple();
      const idToken = result.credential?.idToken;
      if (!idToken) {
        throw new AuthFlowError("appleSignInIncomplete");
      }
      const credential = provider.credential({
        idToken,
        rawNonce: result.credential?.nonce ?? undefined,
      });
      const cred = await signInWithCredential(auth, credential);
      analyticsService.capture("signed_in", { method: "apple" });
      rememberAuthMethod("apple");
      return toUser(cred.user);
    }

    provider.addScope("email");
    provider.addScope("name");
    const result = await signInWithPopup(auth, provider);
    analyticsService.capture("signed_in", { method: "apple" });
    rememberAuthMethod("apple");
    return toUser(result.user);
  }

  /**
   * Change le nom d'affichage du compte connecté. Ce nom est public (créateur
   * de session, participant) : il passe donc par la modération, comme à
   * l'inscription.
   */
  async updateDisplayName(name: string): Promise<User> {
    const user = auth.currentUser;

    if (!user) {
      throw new AuthFlowError("noCurrentUser");
    }

    const displayName = name.trim();
    if (!displayName) {
      throw new AuthFlowError("emptyDisplayName");
    }

    moderationService.assertClean(displayName);

    await updateProfile(user, { displayName });
    this.notifyProfileChanged();
    return toUser(user);
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const user = auth.currentUser;

    if (!user || !user.email) {
      throw new AuthFlowError("noCurrentUser");
    }

    const credential = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, credential);

    await updatePassword(user, newPassword);
  }

  /**
   * Deletes the account, then what it leaves on the server.
   *
   * In that order: until Firebase has deleted the account, nothing is erased,
   * so a network lost on the way leaves everything in place, and one can try
   * again. Every wait is bounded. When the answer does not come, the request
   * may have been received all the same: Firebase is asked whether the account
   * is still there, and without an answer to that either, the error says so
   * (isUnanswered), never that it is done or that it is not.
   */
  async deleteAccount(password?: string): Promise<void> {
    const user = auth.currentUser;

    if (!user) {
      throw new AuthFlowError("noCurrentUser");
    }

    if (password && user.email) {
      const credential = EmailAuthProvider.credential(user.email, password);
      await this.confirmWith(user, credential);
    }

    // Firebase refuses deleteUser without a recent sign-in (five minutes).
    // Checked before anything leaves, with the same error code, so that the
    // screen offers to sign in again.
    //
    // Both instants come from the server (the token has just been renewed):
    // the clock of the device plays no part.
    const { authTime, issuedAtTime, token } = await withTimeout(
      user.getIdTokenResult(true),
      ACCOUNT_TIMEOUT_MS,
      "token",
    );
    if (new Date(issuedAtTime).getTime() - new Date(authTime).getTime() > RECENT_LOGIN_MS) {
      throw new RecentLoginRequiredError();
    }

    // Before the account goes: Firebase only takes it from an existing one.
    await this.revokeAppleAccess(token);

    this.deletionAsked = { uid: user.uid, idToken: token };
    const deletion = deleteUser(user);
    try {
      await withTimeout(deletion, ACCOUNT_TIMEOUT_MS, "account deletion");
    } catch (error) {
      if (!isUnanswered(error)) {
        this.deletionAsked = null;
        throw error;
      }
      // The answer may still come, once the screen has stopped waiting.
      void deletion.then(
        () => this.leaveDeletedAccount(),
        () => {},
      );
      if (await this.finishUnansweredDeletion()) return;
      throw error;
    }
    await this.leaveDeletedAccount();
  }

  /**
   * A deletion was asked for and its answer never came: did it go through? To
   * be asked before confirming again, since Firebase would answer that the
   * password is wrong, or the account another one, for an account that is gone.
   * Rejects when Firebase stays out of reach.
   */
  async finishUnansweredDeletion(): Promise<boolean> {
    const user = auth.currentUser;
    if (!user || this.deletionAsked?.uid !== user.uid) return false;
    try {
      await withTimeout(reload(user), ACCOUNT_TIMEOUT_MS, "account check");
      return false;
    } catch (error) {
      // What the SDK makes of USER_NOT_FOUND here. It has signed out by itself.
      if (authErrorCode(error) !== "auth/user-token-expired") throw error;
    }
    await this.leaveDeletedAccount();
    return true;
  }

  /** The account no longer exists: once per deletion, whoever learns it first. */
  private async leaveDeletedAccount(): Promise<void> {
    const gone = this.deletionAsked;
    if (!gone) return;
    this.deletionAsked = null;
    // Nothing to serve at the next launch.
    writeLastKnownUser(null);
    clearPreferencesCache(gone.uid);
    // Before the reset: the event stays attached to the deleted account. Then,
    // as on signing out, the next ones are anonymous, and the native layer
    // forgets the account (the next Google sign-in would skip the picker, for
    // an account that no longer exists).
    analyticsService.capture("account_deleted");
    analyticsService.reset();
    await Promise.all([
      eraseAccountData(gone.uid, gone.idToken),
      isNativeApp ? this.signOutNative() : undefined,
    ]);
  }

  /**
   * Withdraws the access the person gave to the app on their Apple account,
   * which Apple asks of every app that deletes accounts (App Store review
   * guideline 5.1.1(v)). It takes the authorization code of the confirmation
   * that has just happened, valid once and for five minutes.
   *
   * Best effort, bounded: an unreachable server must not keep an account the
   * person asked to delete.
   */
  private async revokeAppleAccess(idToken: string): Promise<void> {
    const authorizationCode = this.appleAuthorizationCode;
    this.appleAuthorizationCode = null;
    if (!authorizationCode) return;
    try {
      const { revokeAppleAuthorization } = await import("./appleRevocation");
      await revokeAppleAuthorization(authorizationCode, idToken);
    } catch (error) {
      console.error("Apple token revocation failed:", error);
      analyticsService.captureException(error, { flow: "apple_token_revocation" });
    }
  }

  /**
   * Also signs the native layer out (otherwise the next Google sign-in would
   * skip the account picker). Bounded: Play Services can stay silent, and the
   * person is waiting to leave.
   */
  private async signOutNative(): Promise<void> {
    await withTimeout(
      FirebaseAuthentication.signOut(),
      NATIVE_SIGN_OUT_TIMEOUT_MS,
      "native sign-out",
    ).catch(() => {});
  }

  /** Who they are, confirmed with Firebase before a deletion. */
  private async confirmWith(user: FirebaseUser, credential: AuthCredential): Promise<void> {
    await withTimeout(
      reauthenticateWithCredential(user, credential),
      ACCOUNT_TIMEOUT_MS,
      "reauthentication",
    );
  }

  async reauthenticateWithGoogle(): Promise<void> {
    const user = auth.currentUser;

    if (!user) {
      throw new AuthFlowError("noCurrentUser");
    }

    // `reauthenticateWith...`, not `signInWith...`: it fails when the account
    // picked is not the current one. Otherwise the deletion that follows
    // could hit another Google account.
    if (isNativeApp) {
      // No popup in the webview: the account picker of the system, as when
      // signing in.
      await this.confirmWith(user, await this.googleCredentialNative());
      return;
    }
    await reauthenticateWithPopup(user, googleAuthProvider);
  }

  // Ré-authentification Apple avant suppression de compte : même exigence de
  // connexion récente que Google, mais via la feuille Apple (native) ou la
  // popup Apple (web).
  async reauthenticateWithApple(): Promise<void> {
    const user = auth.currentUser;

    if (!user) {
      throw new AuthFlowError("noCurrentUser");
    }

    const provider = new OAuthProvider("apple.com");

    if (isNativeApp) {
      const result = await FirebaseAuthentication.signInWithApple();
      const idToken = result.credential?.idToken;
      if (!idToken) {
        throw new AuthFlowError("appleReauthIncomplete");
      }
      const credential = provider.credential({
        idToken,
        rawNonce: result.credential?.nonce ?? undefined,
      });
      await this.confirmWith(user, credential);
      // Kept for the deletion that follows (see revokeAppleAccess).
      this.appleAuthorizationCode = result.credential?.authorizationCode ?? null;
      return;
    }

    await reauthenticateWithPopup(user, provider);
  }

  isGoogleUser(): boolean {
    const user = auth.currentUser;

    if (!user) return false;

    return user.providerData.some((provider) => provider.providerId === "google.com");
  }

  isAppleUser(): boolean {
    const user = auth.currentUser;

    if (!user) return false;

    return user.providerData.some((provider) => provider.providerId === "apple.com");
  }

  hasPasswordProvider(): boolean {
    const user = auth.currentUser;

    if (!user) return false;

    return user.providerData.some((provider) => provider.providerId === "password");
  }

  async logout(): Promise<void> {
    // La copie locale des préférences (lecture quotidienne hors ligne) ne
    // survit pas à la déconnexion : elle sera reconstruite au prochain login.
    const uid = auth.currentUser?.uid;
    if (uid) clearPreferencesCache(uid);
    // Compte optimiste purgé tout de suite (sans attendre l'événement de
    // déconnexion) : si l'app se ferme en plein logout, le prochain
    // lancement ne fera pas semblant d'être connecté.
    writeLastKnownUser(null);
    if (isNativeApp && uid) {
      // L'appareil ne reçoit plus les rappels du compte qui part (voir
      // pushService.detachDevice) ; avant signOut, que l'écriture soit encore
      // permise. Chargé à la demande : Firestore n'est pas du premier
      // chargement.
      const { pushService } = await import("./pushService");
      await pushService.detachDevice(uid).catch(() => {});
    }
    if (isNativeApp) await this.signOutNative();
    await signOut(auth);
    // Capturé avant le reset pour rester rattaché au compte qui se déconnecte.
    analyticsService.capture("signed_out");
    // Déconnexion explicite : les événements suivants repartent anonymes.
    analyticsService.reset();
  }
}

export const authService = new AuthService();
