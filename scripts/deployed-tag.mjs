/**
 * Which release is online: the tag refresh-seo.yml rebuilds twice a week.
 *
 *   GH_TOKEN=... GITHUB_REPOSITORY=owner/name node scripts/deployed-tag.mjs
 *
 * Not the newest tag: its release may have stopped (a refused approval,
 * Firestore rules that failed), and the refresh would then publish a site
 * nobody released, without its rules. Nor the newest run of deploy.yml that is
 * all green: one whose functions failed has put its site online already, and
 * the refresh would bring the previous one back. So: the run that last passed
 * its "Deploy hosting" step, which only comes after the rules. A release
 * started again by hand counts from that new attempt, so going back to an
 * older version by running its release again is followed too.
 *
 * Prints `tag=` and `sha=`, for $GITHUB_OUTPUT. The commit is the one that was
 * deployed: a tag moved since then would name another. Anything unreadable
 * stops here, with an error: there is no guess to fall back on.
 */
import { execFileSync } from "node:child_process";

/** The step of deploy.yml that puts the site online (kept by workflows.test.ts). */
const RELEASE_STEP = "Deploy hosting";
/** Runs looked at, the most recent ones: a release can be run again for 30 days. */
const RUNS = 30;

const repository = process.env.GITHUB_REPOSITORY;

function read(path) {
  return JSON.parse(
    execFileSync("gh", ["api", `repos/${repository}/actions/${path}`], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    }),
  );
}

/** When this run last put its site online, over all its attempts; null if never. */
function releasedAt(run) {
  const { jobs } = read(`runs/${run.id}/jobs?filter=all&per_page=100`);
  const times = jobs
    .flatMap((job) => job.steps ?? [])
    .filter((step) => step.name === RELEASE_STEP && step.conclusion === "success")
    .map((step) => Date.parse(step.completed_at));
  return times.length ? Math.max(...times) : null;
}

try {
  if (!repository) throw new Error("GITHUB_REPOSITORY is not set");
  const { workflow_runs: runs } = read(`workflows/deploy.yml/runs?event=push&per_page=${RUNS}`);
  const [last] = runs
    .map((run) => ({ run, at: releasedAt(run) }))
    .filter(({ at }) => at !== null)
    .sort((a, b) => b.at - a.at);
  if (!last) throw new Error(`none of the last ${runs.length} runs of deploy.yml released a site`);
  const { head_branch: tag, head_sha: sha } = last.run;
  if (!/^(web-)?v\d[\w.-]*$/.test(tag)) throw new Error(`unexpected tag: ${tag}`);
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`unexpected commit: ${sha}`);
  console.error(`Online: ${tag} (${sha}), released on ${new Date(last.at).toISOString()}.`);
  console.log(`tag=${tag}\nsha=${sha}`);
} catch (error) {
  console.error(`::error::Cannot tell which release is online: ${error.message}`);
  process.exitCode = 1;
}
