// @vitest-environment node
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/** scripts/deployed-tag.mjs, with a `gh` that answers from a list of runs. */
const script = resolve(__dirname, "../../scripts/deployed-tag.mjs");

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "deployed-tag-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

interface Run {
  tag: string;
  /** Each attempt: the outcome of "Deploy hosting" and its time, null if never reached. */
  attempts: ([outcome: string, at: string] | null)[];
}

const shaOf = (id: number) => String(id).repeat(40);

function online(runs: Run[] | null) {
  const answers: Record<string, unknown> = {};
  if (runs) {
    answers["workflows/deploy.yml/runs?event=push&per_page=30"] = {
      workflow_runs: runs.map(({ tag }, id) => ({ id, head_branch: tag, head_sha: shaOf(id) })),
    };
    runs.forEach(({ attempts }, id) => {
      answers[`runs/${id}/jobs?filter=all&per_page=100`] = {
        jobs: attempts.flatMap((step) => [
          { name: "build", steps: [{ name: "Checkout Repo", conclusion: "success" }] },
          {
            name: "deploy",
            steps: step
              ? [{ name: "Deploy hosting", conclusion: step[0], completed_at: step[1] }]
              : [],
          },
        ]),
      };
    });
  }
  writeFileSync(join(folder, "answers.json"), JSON.stringify(answers));
  const fake = join(folder, "gh");
  writeFileSync(
    fake,
    `#!${process.execPath}
const answer = require("${folder}/answers.json")[process.argv[3].replace("repos/o/r/actions/", "")];
if (!answer) { console.error("gh: Not Found (HTTP 404)"); process.exit(1); }
console.log(JSON.stringify(answer));
`,
  );
  chmodSync(fake, 0o755);
  const { status, stdout, stderr } = spawnSync(process.execPath, [script], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${folder}:${process.env.PATH}`, GITHUB_REPOSITORY: "o/r" },
  });
  return { status, stdout, stderr };
}

const released = (at: string): [string, string] => ["success", at];
const answer = (tag: string, id: number) => ({
  status: 0,
  stdout: `tag=${tag}\nsha=${shaOf(id)}\n`,
});

describe("the release that is online", () => {
  it("is the last one that put its site online, full or site only", () => {
    expect(
      online([
        { tag: "web-v4.0.6", attempts: [released("2026-12-09T18:50:00Z")] },
        { tag: "v4.0.3", attempts: [released("2026-12-08T16:05:00Z")] },
      ]),
    ).toMatchObject(answer("web-v4.0.6", 0));
  });

  it("is not a newer tag whose release stopped before the site", () => {
    expect(
      online([
        { tag: "v4.3.1", attempts: [null] },
        { tag: "v4.3.0", attempts: [["skipped", "2026-12-21T10:00:00Z"]] },
        { tag: "v4.2.1", attempts: [["failure", "2026-12-20T20:00:00Z"]] },
        { tag: "v4.2.0", attempts: [released("2026-12-20T18:12:01Z")] },
      ]),
    ).toMatchObject(answer("v4.2.0", 3));
  });

  it("follows a release run again by hand, from its new attempt", () => {
    expect(
      online([
        { tag: "v4.2.0", attempts: [released("2026-12-20T18:12:01Z")] },
        {
          tag: "v4.1.1",
          attempts: [released("2026-12-13T22:20:00Z"), released("2026-12-21T09:00:00Z")],
        },
      ]),
    ).toMatchObject(answer("v4.1.1", 1));
    // Run again, and stopped before the site: nothing changed online.
    expect(
      online([
        { tag: "v4.2.0", attempts: [released("2026-12-20T18:12:01Z")] },
        { tag: "v4.1.1", attempts: [released("2026-12-13T22:20:00Z"), null] },
      ]),
    ).toMatchObject(answer("v4.2.0", 0));
  });

  it("is never guessed", () => {
    for (const runs of [null, [], [{ tag: "v4.3.0", attempts: [null] }]]) {
      const { status, stdout, stderr } = online(runs);
      expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
      expect(stderr).toContain("::error::Cannot tell which release is online");
    }
    expect(
      online([{ tag: "main; id", attempts: [released("2026-12-20T18:12:01Z")] }]),
    ).toMatchObject({ status: 1, stdout: "" });
  });
});
