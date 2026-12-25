// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * What keeps the production credentials away from code nobody reviewed
 * (docs/firebase-ci-cd.md). A workflow is only exercised by a tag, a schedule
 * or a merge: a rule broken by an edit would show on the day of a release.
 */

const root = resolve(__dirname, "../..");
const folder = join(root, ".github/workflows");
const workflows = readdirSync(folder)
  .filter((name) => name.endsWith(".yml"))
  .map((name) => ({ name, text: readFileSync(join(folder, name), "utf8") }));

const actionsFolder = join(root, ".github/actions");
const localActions = readdirSync(actionsFolder).map((name) => ({
  name: `actions/${name}`,
  text: readFileSync(join(actionsFolder, name, "action.yml"), "utf8"),
}));

/** The jobs of a workflow, each with its own lines, comments left out. */
function jobsOf(text: string): { name: string; body: string }[] {
  const lines = text.split("\n").filter((line) => !/^\s*#/.test(line));
  const jobs: { name: string; body: string }[] = [];
  for (const line of lines.slice(lines.indexOf("jobs:") + 1)) {
    const header = /^ {2}([\w-]+):\s*$/.exec(line);
    if (header) jobs.push({ name: header[1], body: "" });
    else if (jobs.length > 0) jobs[jobs.length - 1].body += `${line}\n`;
  }
  return jobs;
}

const authenticated = workflows.flatMap(({ name, text }) =>
  jobsOf(text)
    .filter(({ body }) => body.includes("google-github-actions/auth@"))
    .map((job) => ({ ...job, workflow: name })),
);

describe("GitHub Actions workflows", () => {
  it("finds the jobs it checks", () => {
    expect(authenticated.map(({ workflow, name }) => `${workflow} ${name}`).sort()).toEqual([
      "collect-stats.yml collect",
      "deploy-staging.yml web",
      "deploy.yml deploy",
      "preview.yml deploy",
      "refresh-seo.yml refresh",
      "release-info.yml information",
    ]);
  });

  it("pins every action to a commit", () => {
    const loose = [...workflows, ...localActions].flatMap(({ name, text }) =>
      [...text.matchAll(/uses:\s*(\S+)/g)]
        .map((match) => match[1])
        .filter((used) => !used.startsWith("./") && !/@[0-9a-f]{40}$/.test(used))
        .map((used) => `${name}: ${used}`),
    );
    expect(loose).toEqual([]);
  });

  it("never runs the site's npm tree in a job that holds Google credentials", () => {
    for (const { workflow, name, body } of authenticated) {
      const commands = [...body.matchAll(/\bnpm (?:ci|install|run|i)\b.*|\bnpx\b.*/g)].map(
        (match) => match[0].trim(),
      );
      const allowed = ["npm ci --prefix functions --ignore-scripts"];
      expect({ workflow, name, extra: commands.filter((c) => !allowed.includes(c)) }).toEqual({
        workflow,
        name,
        extra: [],
      });
    }
  });

  it("installs nothing once the credentials are there", () => {
    for (const { workflow, name, body } of authenticated) {
      const after = body.slice(body.indexOf("google-github-actions/auth@"));
      expect({ workflow, name, late: /npm |npx |install-firebase-cli/.test(after) }).toEqual({
        workflow,
        name,
        late: false,
      });
    }
  });

  // What a build job hands over was made by code nobody reviewed: it reaches a
  // job with credentials through one door, which checks it.
  it("takes a site from a build job through unpack-site only", () => {
    for (const { name, text } of workflows) {
      for (const { name: job, body } of jobsOf(text)) {
        const other = body.match(
          /download-artifact|gh run download|\/artifacts\b|\btar +(?!-czf ).*|\bunzip\b|\bbsdtar\b/g,
        );
        expect({ name, job, other }).toEqual({ name, job, other: null });
      }
    }
    const takes = authenticated.filter(({ body }) =>
      body.includes("uses: ./.github/actions/unpack-site"),
    );
    expect(takes.map(({ workflow }) => workflow).sort()).toEqual([
      "deploy-staging.yml",
      "deploy.yml",
      "preview.yml",
      "refresh-seo.yml",
    ]);
    for (const { workflow, body } of takes) {
      const unpacked = body.indexOf("./.github/actions/unpack-site");
      const installs = Math.max(
        body.lastIndexOf("npm ci"),
        body.lastIndexOf("./.github/actions/install-firebase-cli"),
      );
      const order = [installs, unpacked, body.indexOf("google-github-actions/auth@")];
      expect({ workflow, order }).toEqual({ workflow, order: [...order].sort((a, b) => a - b) });
    }
  });

  // The new site may write what the old rules refuse.
  it("releases the site after its Firestore rules, and never without them", () => {
    const full = authenticated.filter(({ body }) => body.includes("firestore:rules"));
    expect(full.map(({ workflow }) => workflow).sort()).toEqual([
      "deploy-staging.yml",
      "deploy.yml",
    ]);
    for (const { workflow, body } of full) {
      const steps = body.split(/^ {6}- /m);
      const rules = steps.findIndex((step) =>
        step.includes("scripts/firebase-deploy.sh firestore:rules,firestore:indexes"),
      );
      const site = steps.findIndex((step) => step.includes("scripts/deploy-hosting.sh"));
      expect({ workflow, first: rules > 0 && rules < site }).toEqual({ workflow, first: true });
      expect(steps[rules]).not.toMatch(/continue-on-error|\|\|/);
      expect(steps[site]).not.toMatch(/^ {8}if:/m);
      // What scripts/deployed-tag.mjs looks for in the runs of deploy.yml.
      expect(steps[site]).toMatch(/^name: Deploy hosting$/m);
    }
  });

  // One bad minute of an API must not leave the site online without what it calls.
  it("deploys the backend through the script that tries again", () => {
    const alone = workflows.filter(({ text }) => /^[^#\n]*\bfirebase deploy\b/m.test(text));
    expect(alone.map(({ name }) => name)).toEqual([]);
  });

  // The shell of a step stops on an error (`-e`) but has no `pipefail`: in
  // `firebase deploy | tee log`, a failed release looked green.
  it("lets no pipe hide a failed command", () => {
    for (const { name, text } of [...workflows, ...localActions]) {
      const scripts = text.split(/^ *- (?=name:|uses:|run:|shell:)/m);
      const hidden = scripts.filter(
        (step) => /\|\s*tee\b/.test(step) && !/set -\w*o pipefail/.test(step),
      );
      expect({ name, hidden }).toEqual({ name, hidden: [] });
      // The one script that releases the site reads the CLI's own status.
      expect({ name, own: /firebase deploy [^\n]*hosting/.test(text) }).toEqual({
        name,
        own: false,
      });
    }
  });

  it("refreshes the release that is online, found by a job of its own", () => {
    const { text } = workflows.find(({ name }) => name === "refresh-seo.yml")!;
    const jobs = jobsOf(text);
    const readers = jobs.filter(({ body }) => /^ +actions: read$/m.test(body));
    expect(readers.map(({ name }) => name)).toEqual(["tag"]);
    expect(readers[0].body).toContain('node scripts/deployed-tag.mjs >> "$GITHUB_OUTPUT"');
    // The commit that was deployed, not a tag that may have moved since.
    expect(text).not.toContain("refs/tags/");
    expect(jobs.find(({ name }) => name === "build")!.body).toContain(
      "ref: ${{ needs.tag.outputs.sha }}",
    );
  });

  it("hands over the site and nothing else", () => {
    for (const { name, text } of workflows) {
      const packs = [...text.matchAll(/\btar -czf .*/g)].map((match) => match[0]);
      const other = packs.filter((line) => line !== 'tar -czf "$RUNNER_TEMP/site.tgz" dist');
      expect({ name, other }).toEqual({ name, other: [] });
    }
  });

  it("restores no cache beside the credentials", () => {
    for (const { workflow, name, body } of authenticated) {
      expect({ workflow, name, cache: /actions\/cache|^\s+cache:/m.test(body) }).toEqual({
        workflow,
        name,
        cache: false,
      });
      // From v5 on, setup-node may restore the npm cache without being asked.
      const major = Number(/actions\/setup-node@\S+ # v(\d+)/.exec(body)?.[1] ?? 0);
      expect({
        workflow,
        name,
        automatic: major >= 5 && !body.includes("package-manager-cache: false"),
      }).toEqual({ workflow, name, automatic: false });
    }
  });

  it("relies on no value computed by a job that runs the site's npm tree", () => {
    for (const { workflow, name, body } of authenticated) {
      const jobs = jobsOf(workflows.find((file) => file.name === workflow)!.text);
      const used = [...body.matchAll(/needs\.([\w-]+)\.outputs/g)].map((match) => match[1]);
      const unsafe = used.filter((job) =>
        /\bnpm |\bnpx /.test(jobs.find((other) => other.name === job)?.body ?? "npm "),
      );
      expect({ workflow, name, unsafe }).toEqual({ workflow, name, unsafe: [] });
    }
  });

  it("installs the Firebase CLI from its lockfile only", () => {
    for (const { name, text } of workflows) {
      expect({
        name,
        loose: /npm (?:install|i) .*firebase-tools|firebase-tools@/.test(text),
      }).toEqual({ name, loose: false });
    }
    const cli = JSON.parse(readFileSync(join(root, ".github/firebase-cli/package.json"), "utf8"));
    const lock = JSON.parse(
      readFileSync(join(root, ".github/firebase-cli/package-lock.json"), "utf8"),
    );
    const version = cli.dependencies["firebase-tools"];
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(lock.packages["node_modules/firebase-tools"].version).toBe(version);
  });

  it("bounds every job in time and in rights", () => {
    for (const { name, text } of workflows) {
      for (const job of jobsOf(text)) {
        // A called workflow sets its own limits.
        if (/^ {4}uses:/m.test(job.body)) continue;
        expect({ name, job: job.name, timeout: /timeout-minutes:/.test(job.body) }).toEqual({
          name,
          job: job.name,
          timeout: true,
        });
        expect({
          name,
          job: job.name,
          permissions: /^permissions:/m.test(text) || /^ {4}permissions:/m.test(job.body),
        }).toEqual({ name, job: job.name, permissions: true });
      }
    }
  });

  it("never pastes text written by someone else into a script", () => {
    // `${{ github.head_ref }}` inside `run:` is replaced before the shell
    // reads the line: a branch named `$(command)` would run it.
    const untrusted =
      /\$\{\{[^}]*(?:head_ref|head\.ref|event\.(?:issue|comment|review|release|pull_request\.(?:title|body))|inputs\.|ref_name)[^}]*\}\}/;
    for (const { name, text } of workflows) {
      const scripts = [...text.matchAll(/run: \|\n((?: {10,}.*\n|\n)+)|run: (?!\|)(.+)/g)].map(
        (match) => match[1] ?? match[2],
      );
      expect({ name, pasted: scripts.filter((script) => untrusted.test(script)) }).toEqual({
        name,
        pasted: [],
      });
    }
  });

  it("lets a production deploy use the key or the federation, never both", () => {
    for (const { workflow, body } of authenticated) {
      if (workflow === "deploy-staging.yml") continue;
      expect(body).toContain("workload_identity_provider: ${{ vars.PROD_WIF_PROVIDER }}");
      expect(body).toContain("!vars.PROD_WIF_PROVIDER && secrets.FIREBASE_SERVICE_ACCOUNT");
      expect(body).toMatch(/id-token: write/);
    }
  });
});
