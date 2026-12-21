import {
  account,
  admin,
  expect,
  fakeIdToken,
  GUEST,
  seedDoc,
  test,
  uniqueId,
  type Caller,
} from "../support/rules";

/**
 * storage.rules, asked over REST as a client without the app would. The
 * Storage emulator is optional: `npm run test:e2e` starts it when it can,
 * and these tests are skipped without it.
 */

const HOST = "http://localhost:8472";
const BUCKET = "petite-jerusalem-dev.appspot.com";
const HOUR = 3600 * 1000;

const reachable = await fetch(HOST)
  .then(() => true)
  .catch(() => false);

const headers = (caller: Caller): Record<string, string> =>
  caller === null
    ? {}
    : {
        Authorization: `Firebase ${fakeIdToken(typeof caller === "string" ? { uid: caller } : caller)}`,
      };

async function upload(caller: Caller, path: string, type = "audio/mpeg"): Promise<boolean> {
  const url = `${HOST}/v0/b/${BUCKET}/o?uploadType=media&name=${encodeURIComponent(path)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { ...headers(caller), "Content-Type": type },
    body: "sound",
  });
  expect([200, 403], await res.text()).toContain(res.status);
  return res.ok;
}

async function read(caller: Caller, path: string): Promise<boolean> {
  const url = `${HOST}/v0/b/${BUCKET}/o/${encodeURIComponent(path)}`;
  return (await fetch(url, { headers: headers(caller) })).ok;
}

test.describe("storage rules", () => {
  test.skip(!reachable, "the Storage emulator is not running");

  test("the audio of an unpublished lesson is the admin's alone", async () => {
    const path = `chiourimDrafts/draft-${uniqueId()}/lesson.mp3`;
    expect(await upload(GUEST, path)).toBe(false);
    expect(await upload(account(), path)).toBe(false);
    expect(await upload(admin(), path, "text/html")).toBe(false);
    expect(await upload(admin(), path)).toBe(true);
    expect(await read(GUEST, path)).toBe(false);
    expect(await read(account(), path)).toBe(false);
    expect(await read(admin(), path)).toBe(true);
  });

  test("a published lesson stays public to hear", async () => {
    const path = `chiourim/lesson-${uniqueId()}/lesson.mp3`;
    expect(await upload(admin(), path)).toBe(true);
    expect(await read(GUEST, path)).toBe(true);
  });

  test("a studio link uploads while it is active and not expired", async () => {
    const link = async (fields: Record<string, unknown>) => {
      const token = `token-${uniqueId()}`;
      await seedDoc("studioTokens", token, { auteurId: "a", ...fields });
      return upload(GUEST, `studioUploads/${token}/lesson.mp3`);
    };
    expect(await link({ active: true }), "an older link, without a date").toBe(true);
    expect(await link({ active: true, expiresAt: new Date(Date.now() + HOUR) })).toBe(true);
    expect(await link({ active: true, expiresAt: new Date(Date.now() - HOUR) })).toBe(false);
    expect(await link({ active: false })).toBe(false);
  });
});
