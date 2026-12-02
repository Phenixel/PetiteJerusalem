import { describe, expect, it } from "vitest";
import { APP_PROMPT_SNOOZE_MS, appPromptDue, isMobileDevice } from "../services/appPrompt";

/**
 * The window that offers the app on the website (AppDownloadPrompt): only on
 * a phone or a tablet, once, back sixty days after « Plus tard », never after
 * a store was opened, and never to a crawler.
 */
const CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const IPAD =
  "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
// A Mac, and an iPad in « desktop site » mode: same user agent.
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const LINUX =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const NOW = Date.parse("2026-11-23T12:00:00Z");

describe("appPromptDue", () => {
  it("comes on a first visit", () => {
    expect(appPromptDue(null, NOW, CHROME)).toBe(true);
  });

  it("waits sixty days after « Plus tard »", () => {
    expect(appPromptDue({ snoozedAt: NOW - 1000 }, NOW, CHROME)).toBe(false);
    expect(appPromptDue({ snoozedAt: NOW - APP_PROMPT_SNOOZE_MS }, NOW, CHROME)).toBe(true);
  });

  it("never comes back once a store was opened", () => {
    expect(appPromptDue({ done: true }, NOW, CHROME)).toBe(false);
  });

  it("is never shown to a crawler", () => {
    const googlebot =
      "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
    expect(appPromptDue(null, NOW, googlebot)).toBe(false);
  });

  it("comes on a phone and a tablet", () => {
    expect(appPromptDue(null, NOW, IPHONE, 5)).toBe(true);
    expect(appPromptDue(null, NOW, IPAD, 5)).toBe(true);
    expect(appPromptDue(null, NOW, MAC, 5)).toBe(true);
  });

  it("never comes on a computer", () => {
    expect(appPromptDue(null, NOW, MAC)).toBe(false);
    expect(appPromptDue(null, NOW, WINDOWS)).toBe(false);
    expect(appPromptDue(null, NOW, LINUX)).toBe(false);
    expect(appPromptDue(null, NOW, "")).toBe(false);
  });
});

describe("isMobileDevice", () => {
  it("reads phones and tablets", () => {
    expect(isMobileDevice(IPHONE)).toBe(true);
    expect(isMobileDevice(IPAD)).toBe(true);
    expect(isMobileDevice(CHROME)).toBe(true);
    // iPadOS 13+ gives a Mac user agent; only the touch screen tells it.
    expect(isMobileDevice(MAC, 5)).toBe(true);
  });

  it("leaves computers out", () => {
    expect(isMobileDevice(MAC)).toBe(false);
    expect(isMobileDevice(MAC, 1)).toBe(false);
    expect(isMobileDevice(WINDOWS)).toBe(false);
    expect(isMobileDevice(LINUX)).toBe(false);
  });
});
