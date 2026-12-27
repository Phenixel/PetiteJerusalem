// @vitest-environment node
import { spawnSync } from "node:child_process";
import { chmodSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/** The deploy scripts of the CI, with a `firebase` that answers as told. */
const script = resolve(__dirname, "../../scripts/firebase-deploy.sh");
const hostingScript = resolve(__dirname, "../../scripts/deploy-hosting.sh");

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "firebase-deploy-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** `refused`: what the CLI never manages to deploy, whatever the attempt. */
function deploy(failures: number, what = "firestore:rules", refused = "nothing") {
  const calls = join(folder, "calls");
  const fake = join(folder, "firebase");
  writeFileSync(
    fake,
    `#!/bin/sh\necho "$@" >> "${calls}"\ncase "$3" in ${refused}) exit 3;; esac\n` +
      `[ "$(wc -l < "${calls}")" -gt ${failures} ] || exit 2\n`,
  );
  // The built functions: what exports something else than a function is left out.
  const lib = join(folder, "lib.cjs");
  writeFileSync(
    lib,
    ["onAccountDeleted", "mcp", "studioListDrafts"]
      .map((name) => `exports.${name} = Object.assign(() => {}, { __endpoint: {} });`)
      .join("\n") + "\nexports.LIMIT = 3;\n",
  );
  chmodSync(fake, 0o755);
  const { status, stdout } = spawnSync("bash", [script, what, "demo-pj"], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${folder}:${process.env.PATH}`,
      RETRY_SECONDS: "0",
      FUNCTIONS_LIB: lib,
    },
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

  // Without --force the CLI refuses to create a function that retries; with
  // it, it deletes unasked what the code no longer has.
  it("forces the functions that retry, alone, before all the functions", () => {
    const { status, calls } = deploy(0, "functions");
    expect(status).toBe(0);
    expect(calls).toEqual([
      "deploy --only functions:onAccountDeleted --project demo-pj --non-interactive --force",
      "deploy --only functions --project demo-pj --non-interactive",
    ]);
  });

  // The site is online by then, and calls the others.
  it("deploys the others by name when one of them cannot be, and still fails", () => {
    const { status, stdout, calls } = deploy(0, "functions", "functions:onAccountDeleted");
    expect(status).toBe(3);
    expect(calls).toHaveLength(4);
    expect(calls[3]).toBe(
      "deploy --only functions:mcp,functions:studioListDrafts --project demo-pj --non-interactive",
    );
    expect(stdout).toContain("::error::Not deployed: onAccountDeleted.");
  });

  it("fails when nothing can be deployed", () => {
    expect(deploy(9, "functions")).toMatchObject({ status: 2, calls: { length: 6 } });
  });

  it("knows every function that retries", () => {
    const retried = globSync(resolve(__dirname, "../../functions/src/**/*.ts")).flatMap((file) =>
      readFileSync(file, "utf8")
        .split(/^export const /m)
        .slice(1)
        .filter((body) => /\bretry: true\b/.test(body))
        .map((body) => body.match(/^\w+/)![0]),
    );
    const listed = readFileSync(script, "utf8").match(/^RETRIED=\((.*)\)$/m)![1];
    expect(listed.split(" ").sort()).toEqual(retried.sort());
  });
});

describe("the release of the site", () => {
  const MISSING =
    "hosting[pj]: Unable to find a valid endpoint for function `mcp`, but still including it";

  function release(says: string, exit: number, ...args: string[]) {
    const fake = join(folder, "firebase");
    writeFileSync(fake, `#!/bin/sh\ncat <<'END' >&2\n${says}\nEND\nexit ${exit}\n`);
    chmodSync(fake, 0o755);
    const output = join(folder, "output");
    writeFileSync(output, "");
    // As a step of a workflow runs it: `bash -e`, without pipefail.
    const step = join(folder, "step.sh");
    writeFileSync(step, `bash "${hostingScript}" demo-pj ${args.join(" ")}\n`);
    const { status, stdout } = spawnSync("bash", ["-e", step], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${folder}:${process.env.PATH}`, GITHUB_OUTPUT: output },
    });
    return { status, stdout, output: readFileSync(output, "utf8") };
  }

  it("passes with the CLI, and shows what it says", () => {
    const { status, stdout, output } = release("Deploy complete!", 0);
    expect({ status, output }).toEqual({ status: 0, output: "" });
    expect(stdout).toContain("Deploy complete!");
  });

  it("fails with the CLI, whatever it says of the functions", () => {
    expect(release("HTTP Error: 403", 2)).toMatchObject({ status: 2, output: "" });
    expect(release(`${MISSING}\nHTTP Error: 500`, 1)).toMatchObject({ status: 1, output: "" });
  });

  it("asks for a second release when a function is not there yet", () => {
    expect(release(MISSING, 0)).toMatchObject({ status: 0, output: "rerelease=true\n" });
  });

  it("refuses a missing function once they are deployed", () => {
    expect(release(MISSING, 0, "--functions-deployed")).toMatchObject({ status: 1, output: "" });
    expect(release("Deploy complete!", 0, "--functions-deployed")).toMatchObject({ status: 0 });
  });

  it("gets over the one failure that leaves the site online", () => {
    const active = "Error: version abc is the current active version";
    expect(release(active, 1)).toMatchObject({ status: 0, output: "" });
    expect(release(`${MISSING}\n${active}`, 1)).toMatchObject({ output: "rerelease=true\n" });
  });
});
