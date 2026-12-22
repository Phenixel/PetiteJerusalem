// @vitest-environment node
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/** scripts/firebase-deploy.sh, with a `firebase` that fails as often as told. */
const script = resolve(__dirname, "../../scripts/firebase-deploy.sh");

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "firebase-deploy-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

function deploy(failures: number) {
  const calls = join(folder, "calls");
  const fake = join(folder, "firebase");
  writeFileSync(
    fake,
    `#!/bin/sh\necho "$@" >> "${calls}"\n[ "$(wc -l < "${calls}")" -gt ${failures} ] || exit 2\n`,
  );
  chmodSync(fake, 0o755);
  const { status, stdout } = spawnSync("bash", [script, "firestore:rules", "demo-pj"], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${folder}:${process.env.PATH}`, RETRY_SECONDS: "0" },
  });
  return { status, stdout, calls: readFileSync(calls, "utf8").trim().split("\n") };
}

describe("a deployment of the CI", () => {
  it("runs once when it passes", () => {
    const { status, calls } = deploy(0);
    expect(status).toBe(0);
    expect(calls).toEqual(["deploy --only firestore:rules --project demo-pj --non-interactive"]);
  });

  it("gets over a transient failure", () => {
    expect(deploy(2)).toMatchObject({ status: 0, calls: { length: 3 } });
  });

  it("fails for good after three, with the CLI's own code", () => {
    const { status, stdout, calls } = deploy(9);
    expect({ status, tries: calls.length }).toEqual({ status: 2, tries: 3 });
    expect(stdout).toContain("::error::");
  });
});
