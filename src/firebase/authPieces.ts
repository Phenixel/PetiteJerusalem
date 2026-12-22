import type { Auth, Persistence, PopupRedirectResolver } from "firebase/auth";

/**
 * Two pieces of Firebase Auth, each with one behavior removed.
 *
 * Both classes come from the SDK, which hands them over as opaque values: the
 * methods overridden here (`_shouldInitProactively`, `_initialize`,
 * `startPolling`) are not in its public types. `authPieces.test.ts` checks
 * them against the browser build of the installed SDK, so that an update that
 * renames one fails the tests instead of silently bringing the cost back.
 */

type Constructor<T> = new () => T;

interface ResolverInternals {
  readonly _shouldInitProactively: boolean;
  _initialize(auth: Auth): Promise<unknown>;
}

interface PollingPersistence {
  startPolling(): void;
}

export interface OnDemandPopup {
  /** Given to `initializeAuth`, as the SDK's own resolver would be. */
  resolver: PopupRedirectResolver;
  /** Loads what the popup needs, on the pages that have a popup button. */
  preload(auth: Auth): Promise<void>;
}

/**
 * The popup resolver of the SDK, which no longer loads itself at startup.
 *
 * On every mobile browser and on Safari, Firebase opens its iframe and
 * Google's `gapi` script (about 130 KB) as soon as Auth starts, on every page
 * of the site, because those browsers refuse a popup opened too long after
 * the tap: the iframe has to be ready BEFORE the tap. That is only true of
 * the pages with a button that opens the popup, so they are the ones that ask
 * for it (`preload`, called by main.ts).
 *
 * Without the preload, the popup still works: the SDK loads the iframe on the
 * tap, as it does on desktop browsers.
 */
export function onDemandPopup(sdkResolver: PopupRedirectResolver): OnDemandPopup {
  const Base = sdkResolver as unknown as Constructor<ResolverInternals>;
  let instance: OnDemandResolver | null = null;

  class OnDemandResolver extends Base {
    constructor() {
      super();
      // The SDK keeps a single instance per class: this one.
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      instance = this;
    }
    override get _shouldInitProactively(): boolean {
      return false;
    }
    get wantsPreload(): boolean {
      return super._shouldInitProactively;
    }
  }

  return {
    resolver: OnDemandResolver as unknown as PopupRedirectResolver,
    async preload(auth) {
      // Desktop Chrome and Firefox accept the popup after the wait: nothing
      // to load for them, exactly as the SDK decides.
      if (!instance?.wantsPreload) return;
      // A failure (offline) is retried by the SDK on the tap itself.
      await instance._initialize(auth).catch(() => {});
    },
  };
}

/**
 * The SDK's IndexedDB persistence, without its polling.
 *
 * The SDK reads its whole base every 800 ms, for as long as the page lives,
 * to learn that ANOTHER tab signed in or out. The native app has one webview
 * and no other tab: 75 transactions a minute that can never find anything,
 * while a book stays open. The storage is untouched (same base, same key), so
 * an account signed in with an earlier version is found again, and going back
 * to one keeps it too.
 */
export function withoutPolling(sdkPersistence: Persistence): Persistence {
  const Base = sdkPersistence as unknown as Constructor<PollingPersistence>;
  class SingleTabPersistence extends Base {
    override startPolling(): void {}
  }
  return SingleTabPersistence as unknown as Persistence;
}
