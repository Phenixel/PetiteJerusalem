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
  failed=() failure=0
  for name in "${RETRIED[@]}"; do
    deploy "functions:$name" --force || { failure=$?; failed+=("$name"); }
  done

  # One of them may not exist yet, and the CLI would then refuse the whole
  # deployment for it. The site is already online and calls the others: they
  # are deployed by name, and the run still ends in error.
  if [ "$failure" -ne 0 ]; then
    others=$(node -e '
      const [lib, failed] = process.argv.slice(1);
      const code = require(require("node:path").resolve(lib));
      const names = Object.keys(code).filter((name) => code[name]?.__endpoint);
      const left = names.filter((name) => !failed.split(" ").includes(name));
      if (!left.length) process.exit(1);
      console.log(left.map((name) => `functions:${name}`).join(","));
    ' "${FUNCTIONS_LIB:-$(dirname "$0")/../functions/lib/index.js}" "${failed[*]}") || {
      echo "::error::The other functions could not be listed: none was deployed."
      exit "$failure"
    }
    echo "::error::Not deployed: ${failed[*]}. The other functions go without it."
    deploy "$others"
    exit "$failure"
  fi
fi

deploy "$what"
