import { readFileSync } from "node:fs";
import { join } from "node:path";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { MIN_WEBVIEW_VERSION } from "../../scripts/lib/webview.mjs";

/**
 * The page of the Android app for a WebView too old to run it. Nobody will
 * notice when it breaks: it only opens where nothing else does.
 */

const source = readFileSync(join(__dirname, "../../native/web/webview.html"), "utf8").replace(
  "__MIN_WEBVIEW__",
  String(MIN_WEBVIEW_VERSION),
);

function open(chrome: number, language = "fr-FR", stored?: string, tried = true) {
  const left: string[] = [];
  const { window } = new JSDOM(source.replace("location.replace(", "window.__leave("), {
    url: "https://localhost/webview.html",
    runScripts: "dangerously",
    beforeParse(page) {
      Object.defineProperty(page.navigator, "userAgent", {
        value: `Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 Chrome/${chrome}.0.4430.91 Mobile`,
      });
      Object.defineProperty(page.navigator, "language", { value: language });
      if (stored) page.localStorage.setItem("petite-jerusalem-locale", stored);
      if (tried) page.sessionStorage.setItem("pj-webview-retry", "1");
      Object.assign(page, { __leave: (to: string) => left.push(to) });
    },
  });
  const shown = [...window.document.querySelectorAll("main")].filter(
    (main) => main.style.display !== "none",
  );
  return { window, left, shown };
}

describe("the page for an old WebView", () => {
  it("leads to the update, in the language of the app", () => {
    const { window, shown } = open(90, "en-US", "he");
    expect(shown.map((main) => main.id)).toEqual(["old"]);
    expect(window.document.documentElement.dir).toBe("rtl");
    expect(shown[0].querySelector("h1")!.textContent).toMatch(/[א-ת]/);
    expect(shown[0].querySelector("a")!.getAttribute("href")).toBe(
      "market://details?id=com.google.android.webview",
    );
  });

  // Seen on WebView 91: « try again » opened the app without its stylesheet.
  it("has no way back to the app while the WebView is too old", () => {
    const links = [...open(90).shown[0].querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(links.every((href) => href?.startsWith("market://"))).toBe(true);
  });

  it.each(["fr-FR", "en-GB", "he-IL", "iw", "de-DE"])("leaves no text empty in %s", (language) => {
    const { window } = open(90, language);
    const empty = [...window.document.querySelectorAll("h1, p, a")].filter(
      (element) => !element.textContent?.trim(),
    );
    expect(empty.map((element) => element.id)).toEqual([]);
  });

  it("a recent WebView goes back to the app at once, but only once", () => {
    expect(open(MIN_WEBVIEW_VERSION, "fr-FR", undefined, false).left).toEqual(["/"]);
    const again = open(MIN_WEBVIEW_VERSION);
    expect(again.left).toEqual([]);
    expect(again.shown.map((main) => main.id)).toEqual(["failed"]);
  });

  it("reads the language where the app keeps it", () => {
    expect(readFileSync(join(__dirname, "../i18n.ts"), "utf8")).toContain(
      '"petite-jerusalem-locale"',
    );
  });
});
