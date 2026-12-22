#!/usr/bin/env bash
# Releases the site already built in dist/ (deploy.yml, deploy-staging.yml,
# refresh-seo.yml), and fails when the CLI does, but for one known case.
#
#   bash scripts/deploy-hosting.sh <project> [--functions-deployed]
#
# A rewrite to a function that does not exist yet ("Unable to find a valid
# endpoint for function"): the CLI only warns, and the path answers an error
# until the site is released again. Before the functions, that is expected:
# `rerelease=true` goes to $GITHUB_OUTPUT, for the step that comes back after
# them with --functions-deployed. From then on it is an error.
set -uo pipefail
project=${1:?project} after=${2:-}
log=$(mktemp)

# pipefail: without it the status is the one of tee, always 0.
firebase deploy --only hosting --project "$project" --non-interactive 2>&1 | tee "$log"
code=$?

# firebase-tools now and then fails on the final release with this message
# although the content is online. That exact case only.
if [ "$code" -ne 0 ] && ! grep -q "is the current active version" "$log"; then
  echo "::error::The site was not released (exit $code)."
  exit "$code"
fi

if grep -q "Unable to find a valid endpoint for function" "$log"; then
  if [ "$after" = "--functions-deployed" ]; then
    echo "::error::A hosting rewrite still points at a function that does not exist."
    exit 1
  fi
  echo "rerelease=true" >> "${GITHUB_OUTPUT:-/dev/null}"
fi
