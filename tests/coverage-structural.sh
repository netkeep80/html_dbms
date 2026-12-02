#!/usr/bin/env bash
# Structural coverage on temporary copies of exact Git trees; no production changes.
set -euo pipefail
root=$(pwd)
base="$1"
head=$(git rev-parse HEAD)
python="$root/.venv/bin/python"
reports="$RUNNER_TEMP/structural-coverage"
mkdir "$reports"
"$python" -m pip install --disable-pip-version-check coverage==7.13.3
"$python" "$root/tests/coverage-builder.test.py"
labels=(base head)
# The migration compares against the already measured immutable R0 BASE.
# Use its original verified archive rather than re-running retired format tests.
if ! git merge-base --is-ancestor 1dc68c5e6fb48c923cc8186559ad8852d02f4e89 "$base"; then
  test "$base" = 5c624bb45e9affacf70ccc9edc0163af0898776f
  archive=$(mktemp "$RUNNER_TEMP/historical-baseline-XXXXXX.zip")
  curl --fail --silent --show-error --location \
    -H "Authorization: Bearer ${GH_TOKEN:?historical baseline requires actions read}" \
    -H 'Accept: application/vnd.github+json' \
    "${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/artifacts/15536563621/zip" -o "$archive"
  echo "49d4ccea50195bfe56db6fe074573a87720053d2d0a3cc30518825f215f0ae87  $archive" | sha256sum --check
  unzip -tq "$archive"
  unzip -q "$archive" 'base/*' -d "$reports"
  "$python" -c 'import json,sys; assert json.load(open(sys.argv[1]))["ref"] == sys.argv[2]' "$reports/base/meta.json" "$base"
  rm "$archive"
  labels=(head)
fi
for label in "${labels[@]}"; do
  ref="$base"; if [ "$label" = head ]; then ref="$head"; fi
  work=$(mktemp -d "$RUNNER_TEMP/coverage-$label-XXXXXX")
  out="$reports/$label"; mkdir "$out"
  printf 'O1 TREE START %s %s\n' "$label" "$(date -u +%FT%T.%NZ)"
  git archive "$ref" | tar -x -C "$work"
  "$python" "$root/tests/coverage-builder.py" measure "$work" "$out" "$ref"
  node "$root/tests/coverage-structural.cjs" instrument "$work" "$out/meta.json" "$ref"
  (
    cd "$work"
    python3 build.py
    export HDBMS_COVERAGE_NODE="$out"
    export NODE_OPTIONS="--require=$root/tests/coverage-structural.cjs"
    # Run native PULL checkpoints first, once per tree. On success retain
    # every resource/replay and remaining browser obligation.
    node examples/cash/build-pages.cjs "$work/coverage-cash.html"
    export HDBMS_CASH_DEMO="$work/coverage-cash.html" HDBMS_COVERAGE_BROWSER="$out"
    "$python" "$root/tests/coverage-browser.py" tests/browser_n3.py
    for test in numeric47.test n3.test preview49.test editor60.test editor60-mixed.test compact58.test cash-money.test pages-data.test cash-delivery.test; do
      if [ -f "tests/$test.cjs" ]; then node --max-old-space-size=1024 "tests/$test.cjs"; fi
    done
    for mode in bytes nodes codec; do node --max-old-space-size=1024 tests/n3-resources.cjs "$mode"; done
    if [ -f tests/editor60-resources.cjs ]; then
      for mode in draft detail search nodes history replay-limit; do node --max-old-space-size=1024 tests/editor60-resources.cjs "$mode"; done
    fi
    if [ -f tests/compact58.test.cjs ]; then node --max-old-space-size=1024 tests/compact58.test.cjs resources; fi
    node --max-old-space-size=1024 tests/n3-cash.cjs
    if [ -f tests/browser_preview49.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_preview49.py; fi
    if [ -f tests/browser_editor60.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_editor60.py; fi
    if [ -f tests/browser_editor60_wide.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_editor60_wide.py; fi
    if [ -f tests/browser_editor60_faults.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_editor60_faults.py; fi
    if [ -f tests/browser_editor60_boundaries.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_editor60_boundaries.py; fi
    if [ -f tests/browser_compact58.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_compact58.py; fi
  )
  rm -rf "$work"
  printf 'O1 TREE END %s %s\n' "$label" "$(date -u +%FT%T.%NZ)"
done
builder_status=0
"$python" tests/coverage-builder.py report "$reports/base" "$reports/head" "$reports/builder-report.json" || builder_status=$?
node "$root/tests/coverage-structural.cjs" report-outside "$reports/head" "$reports/outside-report.json"
node "$root/tests/coverage-structural.cjs" report-all "$reports/base" "$reports/head" "$reports/report.json"
exit "$builder_status"
