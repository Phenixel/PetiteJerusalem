import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Auth, Persistence, PopupRedirectResolver } from "firebase/auth";
import { onDemandPopup, withoutPolling } from "../firebase/authPieces";
// The browser build, the one the site and the app ship: the bare import gives
// the Node build here, which has neither of the two classes.
import * as browserSdk from "../../node_modules/@firebase/auth/dist/esm/index.js";

/**
 * The two pieces of Firebase Auth we change (src/firebase/authPieces.ts), on
 * the REAL classes of the installed SDK: they rest on names that are not in
 * its public types, and an update may rename them.
 */

const sdk = browserSdk as unknown as {
  browserPopupRedirectResolver: PopupRedirectResolver & {
    prototype: { _initialize: (auth: Auth) => Promise<unknown> };
  };
  indexedDBLocalPersistence: Persistence;
};

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const CHROME =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

function browse(userAgent: string): void {
  Object.defineProperty(window.navigator, "userAgent", { value: userAgent, configurable: true });
}

type Instance = { _shouldInitProactively: boolean };
const create = (piece: unknown) => new (piece as new () => Instance)();
const auth = {} as Auth;

describe("the popup of the sign-in with Google, on the site", () => {
  const initialize = vi.spyOn(sdk.browserPopupRedirectResolver.prototype, "_initialize");
  beforeEach(() => {
    initialize.mockReset().mockResolvedValue({});
  });

  it("the SDK's own resolver does load itself at startup on a phone", () => {
    browse(IPHONE);
    expect(create(sdk.browserPopupRedirectResolver)._shouldInitProactively).toBe(true);
  });

  it("ours does not, on any browser", () => {
    for (const userAgent of [IPHONE, CHROME]) {
      browse(userAgent);
      const popup = onDemandPopup(sdk.browserPopupRedirectResolver);
      expect(create(popup.resolver)._shouldInitProactively).toBe(false);
    }
    expect(initialize).not.toHaveBeenCalled();
  });

  it("gets ready on demand, where the browser would block a late popup", async () => {
    browse(IPHONE);
    const popup = onDemandPopup(sdk.browserPopupRedirectResolver);
    create(popup.resolver);
    await popup.preload(auth);
    expect(initialize).toHaveBeenCalledWith(auth);
  });

  it("does not load anything ahead on a desktop browser, as the SDK decides", async () => {
    browse(CHROME);
    const popup = onDemandPopup(sdk.browserPopupRedirectResolver);
    create(popup.resolver);
    await popup.preload(auth);
    expect(initialize).not.toHaveBeenCalled();
  });

  it("an offline preload stays silent: the tap tries again", async () => {
    browse(IPHONE);
    initialize.mockRejectedValue(new Error("auth/network-request-failed"));
    const popup = onDemandPopup(sdk.browserPopupRedirectResolver);
    create(popup.resolver);
    await expect(popup.preload(auth)).resolves.toBeUndefined();
  });
});

describe("the account kept in IndexedDB, in the app", () => {
  type Polling = {
    type: string;
    pollTimer: unknown;
    _get: () => Promise<unknown>;
    _addListener: (key: string, listener: () => void) => void;
    _removeListener: (key: string, listener: () => void) => void;
  };

  function listen(persistence: Persistence): Polling {
    const instance = new (persistence as unknown as new () => Polling)();
    instance._get = () => Promise.resolve(null);
    instance._addListener("firebase:authUser", () => {});
    return instance;
  }

  it("the SDK's own persistence polls its base as soon as Auth listens", () => {
    vi.useFakeTimers();
    try {
      expect(listen(sdk.indexedDBLocalPersistence).pollTimer).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("ours never does, and stays the same storage", () => {
    const ours = withoutPolling(sdk.indexedDBLocalPersistence);
    const instance = listen(ours);
    expect(instance.pollTimer).toBeNull();
    // `type` is what initializeAuth reads on the class, `_shouldAllowMigration`
    // and the rest come with the inheritance.
    expect(ours.type).toBe("LOCAL");
    expect(instance).toBeInstanceOf(sdk.indexedDBLocalPersistence as unknown as new () => object);
  });
});
