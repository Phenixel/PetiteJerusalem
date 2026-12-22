#!/usr/bin/env bash
# Deploys one part of the backend, and tries again when it fails: a function
# still busy with another operation, an API that answers 5xx. For the CI
# (deploy.yml, deploy-staging.yml), where one bad minute would otherwise hold
# back everything that comes after it.
#
#   bash scripts/firebase-deploy.sh <what> <project>
#   bash scripts/firebase-deploy.sh firestore:rules,firestore:indexes my-project
set -u
what=${1:?what to deploy} project=${2:?project}
pause=${RETRY_SECONDS:-30}

deploy() { # what, options...
  local what=$1 attempt code; shift
  for attempt in 1 2 3; do
    firebase deploy --only "$what" --project "$project" --non-interactive "$@" && return 0
    code=$?
    [ "$attempt" -lt 3 ] || break
    echo "Deployment of $what: attempt $attempt failed (exit $code), again in ${pause}s."
    sleep "$pause"
  done
  echo "::error::Deployment of $what failed three times."
  return "$code"
}

# The functions declared with `retry: true`. The CLI refuses to create one
# without --force, which also deletes, unasked, every function the code no
# longer has: these go first and alone, where it can only touch them. Once
# they exist, the deployment of all the functions asks for nothing.
RETRIED=(onAccountDeleted)
if [ "$what" = functions ]; then
  for name in "${RETRIED[@]}"; do
    deploy "functions:$name" --force || exit
  done
fi

deploy "$what"
