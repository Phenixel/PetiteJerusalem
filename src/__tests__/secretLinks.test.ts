import { describe, expect, it } from "vitest";
import { redactSecrets, withoutSecrets } from "../services/secretLinks";
import { authorOfLink } from "../../functions/src/studioLink";

/** A studio link opens an author's space: whoever reads the address can act in their name. */
const TOKEN = "0123456789abcdef".repeat(4);

describe("an address that is a key", () => {
  it("loses the token, whatever the form it is written in", () => {
    for (const text of [
      `https://petite-jerusalem.fr/studio/${TOKEN}`,
      `/studio/${TOKEN}`,
      `/studio/short-one?x=1#y`,
      `https://petite-jerusalem.fr/login?redirect=%2Fstudio%2F${TOKEN}`,
      `studioUploads/${TOKEN}/file.mp3`,
      `Firebase Storage: object 'studioUploads%2F${TOKEN}%2Ffile.mp3' (storage/unauthorized)`,
      `a bare ${TOKEN.toUpperCase()} in a sentence`,
    ]) {
      const clean = withoutSecrets(text);
      expect(clean.toLowerCase()).not.toContain(TOKEN);
      expect(clean).not.toContain("short-one");
    }
    expect(withoutSecrets(`/studio/short-one?x=1`)).toBe("/studio/[private]?x=1");
  });

  it("stays as it is without one", () => {
    for (const text of [
      "/studio",
      "/studio/session",
      "/studio/session?x=1",
      "https://petite-jerusalem.fr/chiourim/Paracha",
      `${TOKEN}0`,
    ]) {
      expect(withoutSecrets(text)).toBe(text);
    }
  });

  it("is cleaned at any depth, without touching the value given", () => {
    const at = new Date();
    const given = { a: [{ url: `/studio/${TOKEN}` }], at, same: { b: 1 } };
    const copy = JSON.stringify(given);
    const clean = redactSecrets(given);
    expect(JSON.stringify(clean)).not.toContain(TOKEN);
    expect(clean.at).toBe(at);
    expect(clean.same).toBe(given.same);
    expect(JSON.stringify(given)).toBe(copy);
    expect(redactSecrets(given.same)).toBe(given.same);
  });
});

describe("a studio link, on the server", () => {
  const link = { active: true, auteurId: "rav", auteurName: "Rav" };
  const now = Date.UTC(2026, 11, 22);

  it("opens the author's space, with or without an end date", () => {
    expect(authorOfLink(link, now)).toEqual({ auteurId: "rav", auteurName: "Rav" });
    expect(authorOfLink({ ...link, expiresAt: { toMillis: () => now + 1 } }, now)).not.toBeNull();
    expect(authorOfLink({ active: true, auteurId: "rav" }, now)?.auteurName).toBe("rav");
  });

  it("no longer opens anything once expired, revoked or incomplete", () => {
    expect(authorOfLink({ ...link, expiresAt: { toMillis: () => now } }, now)).toBeNull();
    expect(authorOfLink({ ...link, active: false }, now)).toBeNull();
    expect(authorOfLink({ active: true }, now)).toBeNull();
    expect(authorOfLink(undefined, now)).toBeNull();
  });
});
