#!/usr/bin/env bash
# Keyless CI for production: GitHub Actions proves who it is with its own
# OIDC token (Workload Identity Federation), as staging already does, instead
# of the long-lived JSON key of the FIREBASE_SERVICE_ACCOUNT secret. To be run
# by the owner (admin@phenixel.fr). See docs/firebase-ci-cd.md.
#
#   bash scripts/setup-production-iam.sh              # dry run: prints every command
#   bash scripts/setup-production-iam.sh --confirmer  # applies them
#
# Every command can be replayed. The script changes nothing in the workflows:
# they keep using the JSON key until the owner sets the PROD_WIF_PROVIDER
# variable, the last command it prints.
#
# What each workflow gets. The identity is the pair "workflow file, kind of
# ref", which GitHub signs: a copy of deploy.yml pushed to a branch, or a new
# workflow added by a pull request, is refused.
#
#   deploy.yml on a v* or web-v* tag  -> the existing deploy account
#   refresh-seo.yml on main           -> github-hosting@ (Hosting only)
#   preview.yml on a pull request     -> github-hosting@ (Hosting only)
#   release-info.yml on a tag or main -> github-release-info@ (Firestore documents only)
#   collect-stats.yml on main         -> github-stats@ (Firestore documents only)
set -euo pipefail

ACCOUNT=admin@phenixel.fr
PROJECT=petite-jerusalem-dev
NUMBER=152837353533
REPO=Phenixel/PetiteJerusalem
# The numeric id: a repository recreated under the same name has another one.
REPO_ID=769913390
POOL=github
PROVIDER=github
DEPLOY_SA="github-action-769913390@$PROJECT.iam.gserviceaccount.com"
HOSTING_SA="github-hosting@$PROJECT.iam.gserviceaccount.com"
RELEASE_INFO_SA="github-release-info@$PROJECT.iam.gserviceaccount.com"
STATS_SA="github-stats@$PROJECT.iam.gserviceaccount.com"
POOL_PATH="projects/$NUMBER/locations/global/workloadIdentityPools/$POOL"

apply=false
case "${1:-}" in
  "") ;;
  --confirmer) apply=true ;;
  *) echo "Usage: bash scripts/setup-production-iam.sh [--confirmer]" >&2; exit 2 ;;
esac

# Runs a command, or prints it in a form that can be pasted.
run() {
  if $apply; then "$@" >/dev/null; else printf '  '; printf '%q ' "$@"; echo; fi
}
gc() { run gcloud --account="$ACCOUNT" --project="$PROJECT" --quiet "$@"; }
exists() {
  $apply && gcloud --account="$ACCOUNT" --project="$PROJECT" --quiet "$@" >/dev/null 2>&1
}

service_account() { # name, display name
  exists iam service-accounts describe "$1@$PROJECT.iam.gserviceaccount.com" \
    || gc iam service-accounts create "$1" --display-name="$2"
}
grant() { # account, roles...
  local account=$1 role; shift
  for role in "$@"; do
    gc projects add-iam-policy-binding "$PROJECT" \
      --member="serviceAccount:$account" --role="$role" --condition=None
  done
}
trust() { # account, "workflow file/kind of ref"...
  local account=$1 origin; shift
  for origin in "$@"; do
    gc iam service-accounts add-iam-policy-binding "$account" \
      --role=roles/iam.workloadIdentityUser \
      --member="principalSet://iam.googleapis.com/$POOL_PATH/attribute.origin/$origin"
  done
}

$apply || echo "Dry run: nothing is changed. Add --confirmer to apply."

echo "1. APIs of the federation"
gc services enable iamcredentials.googleapis.com sts.googleapis.com

echo "2. Pool and provider"
exists iam workload-identity-pools describe "$POOL" --location=global \
  || gc iam workload-identity-pools create "$POOL" --location=global --display-name="GitHub Actions"
# attribute.origin: "deploy.yml/tag", "preview.yml/pull"... `tag` is a release
# tag, `main` the main branch, `pull` a pull request, `other` anything else.
MAPPING="google.subject=assertion.sub,attribute.origin=assertion.workflow_ref.extract('/.github/workflows/{file}@') + '/' + (assertion.ref.startsWith('refs/tags/v') || assertion.ref.startsWith('refs/tags/web-v') ? 'tag' : assertion.ref == 'refs/heads/main' ? 'main' : assertion.ref.startsWith('refs/pull/') ? 'pull' : 'other')"
CONDITION="assertion.repository_id == '$REPO_ID' && assertion.repository == '$REPO'"
if exists iam workload-identity-pools providers describe "$PROVIDER" --location=global --workload-identity-pool="$POOL"; then
  verb=update-oidc
else
  verb=create-oidc
fi
gc iam workload-identity-pools providers "$verb" "$PROVIDER" \
  --location=global --workload-identity-pool="$POOL" \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping="$MAPPING" --attribute-condition="$CONDITION"

echo "3. Hosting-only account (previews and weekly refresh)"
service_account github-hosting "GitHub Actions, Hosting only"
# The two viewers: firebase-tools resolves the rewrites to the functions.
# No Firebase Auth role: it would let a preview job manage the accounts. The
# CLI then warns that it could not authorize the preview's domain for sign-in.
grant "$HOSTING_SA" \
  roles/firebasehosting.admin \
  roles/cloudfunctions.viewer \
  roles/run.viewer \
  roles/serviceusage.serviceUsageConsumer

echo "4. Accounts that write to Firestore (release-info.yml, collect-stats.yml)"
service_account github-release-info "GitHub Actions, release note"
grant "$RELEASE_INFO_SA" roles/datastore.user
service_account github-stats "GitHub Actions, statistics"
grant "$STATS_SA" roles/datastore.user

echo "5. Which workflow may act as which account"
trust "$DEPLOY_SA" deploy.yml/tag
trust "$HOSTING_SA" refresh-seo.yml/main preview.yml/pull
trust "$RELEASE_INFO_SA" release-info.yml/tag release-info.yml/main
trust "$STATS_SA" collect-stats.yml/main

cat <<EOF

Then, to switch the workflows over (a few minutes later, the time for the
roles to spread):

  gh variable set PROD_WIF_PROVIDER --repo $REPO --body "$POOL_PATH/providers/$PROVIDER"

Check: re-run the Preview Deploy of an open pull request, then
  gh workflow run refresh-seo.yml --repo $REPO
  gh workflow run collect-stats.yml --repo $REPO
Back to the key at any time:
  gh variable delete PROD_WIF_PROVIDER --repo $REPO

Once a whole release has gone through without the key, retire it:
  gcloud --account=$ACCOUNT --project=$PROJECT iam service-accounts keys list \\
    --iam-account=$DEPLOY_SA --managed-by=user
  gcloud --account=$ACCOUNT --project=$PROJECT iam service-accounts keys delete <KEY_ID> --iam-account=$DEPLOY_SA
  gh secret delete FIREBASE_SERVICE_ACCOUNT --repo $REPO
EOF
