# Firebase CI/CD: service account permissions

The workflow [.github/workflows/deploy.yml](../.github/workflows/deploy.yml)
publishes **on each `vX.Y.Z` tag** (full release, with the mobile apps)
**or `web-vX.Y.Z` tag** (the site alone: front-end fix, content, SEO,
without a mobile release; the `v*` pattern does not match `web-v*`, so the
mobile workflows do not run), in this order:

1. the Firestore rules **and** indexes;
2. the site (hosting), then a check that the new version is indeed the one
   served in production;
3. an IndexNow ping (`scripts/indexnow.mjs`), non-blocking
   (`continue-on-error`): a refusal from IndexNow must not fail a
   deployment whose site is already live;
4. the Storage rules;
5. the Cloud Functions;
6. only when step 2 had to save a rewrite to a function that did not exist
   yet: the site once more (see below).

The Firestore rules come first because the new site may write what the old
rules refuse, while the new rules always accept what the published apps and
the site still online write. They are tried three times
(`scripts/firebase-deploy.sh`), so that a transient failure does not cost the
release of the site. If they still fail, the run stops there and the previous
site stays online, whichever rules are in place.

The functions declared with `retry: true` go before the others, alone and with
`--force`: the CLI refuses to create one otherwise. They are listed in the same
script (`RETRIED`), and a test compares the list with the code. `--force` is not
given to the whole deployment, where it would delete, unasked, every function
the code no longer has. When one of them cannot be deployed, the others are, by
name, and the step still fails: the site is already online and calls them. Run
the job again once the cause is fixed.

### New indexes

`firebase deploy` asks for the indexes and returns; Firestore builds them in
the background, from a few minutes to longer on a large collection (state in
the console, Firestore, Indexes). Until one is ready, the queries that need it
fail with `failed-precondition`, and those only. So the site can be live before
its new indexes: a query that needs a new one falls back on another, or is run
again later (the triggers with `retry: true` do that on their own). To avoid
the gap, deploy them a while before the tag:

```bash
firebase deploy --only firestore:indexes --project petite-jerusalem-dev
```

An index already there costs nothing: nothing is rebuilt.

### Rewrites to new functions

A Hosting rewrite to a function is resolved when the site is released. If
the function does not exist yet (a new function added with its rewrite,
like `mcp`), firebase-tools warns « Unable to find a valid endpoint for
function » and saves the rewrite in a form that cannot reach a 2nd gen
function: the path answers an error until the site is released again. The
workflow spots that warning and releases the site a second time after the
functions, now that they exist. The files are already uploaded, so only the
configuration changes. `deploy-staging.yml` does the same on staging.

### The weekly refresh

`refresh-seo.yml` builds the release that is online again, so that the pages
with dates stay true. Which one that is comes from GitHub, not from the tags:
`scripts/deployed-tag.mjs` takes the run of `deploy.yml` that last passed its
« Deploy hosting » step. A tag whose release stopped before it (an approval
refused, rules that failed) is left alone; one that stopped after it, on its
functions for instance, is online and is the one refreshed. A release run
again by hand counts from that new attempt: to go back to an older version
for good, re-run its release. A rollback made in the Firebase console is not
seen, and the next refresh undoes it. When the answer cannot be read, the
refresh fails and the site stays as it is.

## Where the credentials are

No job that holds Google credentials runs the site's npm tree. Building the
site executes several hundred packages; one of them hijacked, in the same
job as the deploy key, would leave with it. So each deploying workflow has
two jobs:

- the build job installs and builds, with a read-only token and no Google
  credentials, and hands over a tar of `dist` as an artifact (a tar because
  `upload-artifact` leaves out hidden folders, and `dist/.well-known` is
  one);
- the deploy job installs the Firebase CLI from its lockfile and, where
  functions are deployed, the functions' own dependencies without their
  install scripts; then it takes the site, and authenticates **last**.

The deploy job does not trust what it is handed. The `unpack-site` action
downloads the archive in a folder of its own and refuses it, before writing
anything, unless it holds a `dist` folder of plain files: no other file, no
link, no path that leaves. Everything else the deploy job uses, `firebase.json`
first of all since it may hold commands the CLI runs, comes from git. The
weekly refresh publishes the pages of the release that is online: it reads
that release's `firebase.json` from git too, and the release is found by a job
that runs no npm code. No cache is restored in a deploy job.

What this does not protect from:

- **The site itself.** A hijacked package can still change the pages it
  builds; it cannot reach the credentials.
- **The functions' dependencies and the CLI's**, which do run next to the
  credentials (deploying the functions loads their code). Their lockfiles
  decide which versions.
- **Whoever can push to the repository.** A preview runs the workflow,
  `firebase.json` and the local actions of the pull request's own checkout,
  next to the credentials. Forks get none. The federation below narrows what
  a pull request's credentials can do.

`src/__tests__/workflows.test.ts` holds this (and `unpackSite.test.ts` tries hostile archives), along with actions pinned to a
commit, the single way in for the site, a time limit and explicit permissions on every job, and no text
written by a third party pasted into a script.

### The Firebase CLI

`.github/firebase-cli/` holds its version and the lockfile of its whole
dependency tree; the `install-firebase-cli` action installs exactly that. To
move to another version:

```bash
cd .github/firebase-cli
npm install --save-exact --ignore-scripts firebase-tools@<version>
rm -rf node_modules
```

Dependabot proposes the updates (`.github/dependabot.yml`), one grouped pull
request a month at most for each of the site, the functions, the CLI and the
actions, a week after a version came out. Its pull requests get no preview:
GitHub gives them no secret.

### The key today, no key tomorrow

Everything goes through a single service account, whose JSON key is in the
GitHub secret `FIREBASE_SERVICE_ACCOUNT`:

```
github-action-769913390@petite-jerusalem-dev.iam.gserviceaccount.com
```

The key never expires, works from anywhere, and opens everything the
account can do. `scripts/setup-production-iam.sh` prepares its replacement,
the identity federation staging already uses: GitHub signs who is running,
Google trades that for a token of one hour. The script grants the right to a
**workflow file on a kind of ref**, not to the repository:

| Workflow | From | Acts as |
|---|---|---|
| `deploy.yml` | a `v*` or `web-v*` tag | the deploy account above |
| `refresh-seo.yml` | `main` | `github-hosting@`, Hosting only |
| `preview.yml` | a pull request | `github-hosting@`, Hosting only |
| `release-info.yml` | a tag or `main` | `github-release-info@`, Firestore documents only |
| `collect-stats.yml` | `main` | `github-stats@`, Firestore documents only |

A copy of `deploy.yml` pushed to a branch gets nothing. The workflows know
both ways: they use the key until the `PROD_WIF_PROVIDER` repository variable
exists. For the owner, in order:

1. `bash scripts/setup-production-iam.sh` prints every command, and
   `--confirmer` applies them.
2. Set the variable with the command the script ends on.
3. Re-run the Preview Deploy of an open pull request, then run
   `refresh-seo.yml` and `collect-stats.yml` by hand: all must be green.
4. Let the next release go through. If its deploy job stops at
   « Authenticate to Google Cloud », nothing has been deployed: delete the
   variable and re-run the job, it takes the key again.
5. Then delete the key and the secret, with the commands the script prints.

Two limits to know. `roles/firebasehosting.admin` is the narrowest role
that deploys a preview, and it also allows releasing the live site: Google
has no role for channels alone. Taking production out of pull requests for
good means deploying previews to the staging project, with staging data: a
choice for the owner. And the Hosting-only account cannot declare a preview's
address to Firebase Auth (that role would also manage the accounts): Google
sign-in then refuses to open on a new preview, email and password still work.

### Who can release

Pushing a `v*` or `web-v*` tag deploys to production, and `v*` also ships
the apps. Today anyone, or any token, that can push to the repository can
push that tag. Two settings close it, both on GitHub, both for the owner:

1. **Tag ruleset.** Settings, Rules, Rulesets, New tag ruleset. Name
   « release tags », enforcement active, bypass list: « Repository admin »
   only. Target tags: include `v*` and `web-v*`. Rules: restrict creations,
   restrict updates, restrict deletions. The same from a terminal:

   ```bash
   gh api -X POST repos/Phenixel/PetiteJerusalem/rulesets --input - <<'JSON'
   {
     "name": "release tags",
     "target": "tag",
     "enforcement": "active",
     "bypass_actors": [{ "actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always" }],
     "conditions": { "ref_name": { "include": ["refs/tags/v*", "refs/tags/web-v*"], "exclude": [] } },
     "rules": [{ "type": "creation" }, { "type": "update" }, { "type": "deletion" }]
   }
   JSON
   ```

2. **`production` environment.** The deploy job of `deploy.yml` names it;
   GitHub creates it, with no rule, at the first release. Settings,
   Environments, `production`: under « Deployment branches and tags »,
   choose « Selected branches and tags » and add the tags `v*` and `web-v*`;
   under « Required reviewers », add yourself to approve each release by
   hand (optional: the release then waits for that click). `refresh-seo.yml`
   does not use it: it runs from `main`, unattended, twice a week.

Also worth turning on, in Settings, Advanced Security, free on a public
repository: Dependabot alerts and security updates (without them
`dependabot.yml` only brings the monthly updates), secret scanning and push
protection.

## The deploy account

For a long time this account could deploy hosting **and nothing else**: the
rules and functions failed with a 403, and had to be pushed by hand after
each change. The roles below fix that; they are recorded here so they can
be replayed as is if the account is ever recreated.

### Service account roles

| Role | Why |
|---|---|
| `roles/firebaserules.admin` | Compile, test and publish the Firestore **and** Storage rules. The account had no `firebaserules` permission: the CI failed as soon as the test call was made (`firebaserules.googleapis.com/…:test`). |
| `roles/datastore.indexAdmin` | Create the indexes declared in `firestore.indexes.json`. The account only had `roles/datastore.viewer`, read-only. |
| `roles/firebase.developViewer` | Read the default bucket (`firebasestorage.defaultBucket.get`), which firebase-tools checks before deploying the Storage rules. Deliberately chosen instead of `roles/firebase.developAdmin` or `roles/firebase.admin`: writing the rules already goes through `firebaserules.admin`, so a read permission is enough here. |
| `roles/datastore.user` | Write to Firestore: the information item for each version, published by `.github/workflows/release-info.yml` (`scripts/admin.mjs info:depuis-release`, see `docs/backoffice-cli.md`). Read and write of documents only, neither rules nor indexes. |

## Service agent roles

Deploying the Cloud Functions failed with "*We failed to modify the IAM
policy*": firebase-tools was trying to grant roles to the project's service
agents itself, at deploy time. Giving it that power would have meant
assigning `roles/resourcemanager.projectIamAdmin` to the CI account, that
is, allowing it to grant itself **any role** on the project, for a key that
lives in a GitHub secret.

The three bindings firebase-tools asked for were therefore set once and for
all, by hand:

| Principal | Role |
|---|---|
| `152837353533-compute@developer.gserviceaccount.com` | `roles/run.invoker` |
| `152837353533-compute@developer.gserviceaccount.com` | `roles/eventarc.eventReceiver` |
| `service-152837353533@gcp-sa-pubsub.iam.gserviceaccount.com` | `roles/iam.serviceAccountTokenCreator` |

The Eventarc agent (`service-152837353533@gcp-sa-eventarc…`) receives
`roles/eventarc.serviceAgent` automatically when it is created: nothing to
do.

## Replaying everything

```bash
PROJECT=petite-jerusalem-dev
CI_SA=github-action-769913390@petite-jerusalem-dev.iam.gserviceaccount.com
COMPUTE_SA=152837353533-compute@developer.gserviceaccount.com
PUBSUB_SA=service-152837353533@gcp-sa-pubsub.iam.gserviceaccount.com

# CI service account
for role in roles/firebaserules.admin roles/datastore.indexAdmin roles/firebase.developViewer; do
  gcloud projects add-iam-policy-binding "$PROJECT" \
    --member="serviceAccount:$CI_SA" --role="$role"
done

# Service agents (deploying functions without IAM permission on the project)
gcloud projects add-iam-policy-binding "$PROJECT" \
  --member="serviceAccount:$COMPUTE_SA" --role="roles/run.invoker"
gcloud projects add-iam-policy-binding "$PROJECT" \
  --member="serviceAccount:$COMPUTE_SA" --role="roles/eventarc.eventReceiver"
gcloud projects add-iam-policy-binding "$PROJECT" \
  --member="serviceAccount:$PUBSUB_SA" --role="roles/iam.serviceAccountTokenCreator"
```

To check a permission without waiting for a tag, authenticate **as the
service account**, not as an owner, otherwise the test proves nothing. While
the key exists:

```bash
gcloud auth activate-service-account --key-file=<clé.json>
export GOOGLE_APPLICATION_CREDENTIALS=<clé.json>
firebase deploy --only firestore:rules,firestore:indexes --project petite-jerusalem-dev
firebase deploy --only storage --project petite-jerusalem-dev
firebase deploy --only functions --project petite-jerusalem-dev
```

## If a run fails

The rules and functions steps are **blocking**: a red run signals a real
problem, not a tolerated lack of permissions. The Firestore rules and indexes
run before the site, which is not released without them; the Storage rules and
the functions run after it, and never hold it back. Running the failed jobs
again from the Actions tab is safe: every step can run twice.

A 403 that reappears means one of the bindings above was dropped (account
recreated, role removed): replay the matching `gcloud` block. The
firebase-tools error message names the exact missing permission; that is
what tells you which role to restore, not the other way around.
