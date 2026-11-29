#!/usr/bin/env bash
# Structural coverage on temporary copies of exact Git trees; no production changes.
set -euo pipefail
root=$(pwd)
base="$1"
head=$(git rev-parse HEAD)
python="$root/.venv/bin/python"
reports="$RUNNER_TEMP/structural-coverage"
mkdir -p "$reports"
for label in base head; do
  ref="$base"; if [ "$label" = head ]; then ref="$head"; fi
  work=$(mktemp -d "$RUNNER_TEMP/coverage-$label-XXXXXX")
  out="$reports/$label"; mkdir -p "$out"
  git archive "$ref" | tar -x -C "$work"
  node "$root/tests/coverage-structural.cjs" instrument "$work" "$out/meta.json" "$ref"
  (
    cd "$work"
    python3 build.py
    export HDBMS_COVERAGE_NODE="$out"
    export NODE_OPTIONS="--require=$root/tests/coverage-structural.cjs"
    for test in numeric47.test n3.test preview49.test editor60.test cash-money.test pages-data.test cash-delivery.test; do
      if [ -f "tests/$test.cjs" ]; then node --max-old-space-size=1024 "tests/$test.cjs"; fi
    done
    for mode in bytes nodes codec; do node --max-old-space-size=1024 tests/n3-resources.cjs "$mode"; done
    node --max-old-space-size=1024 tests/n3-cash.cjs
    node examples/cash/build-pages.cjs "$work/coverage-cash.html"
    export HDBMS_CASH_DEMO="$work/coverage-cash.html" HDBMS_COVERAGE_BROWSER="$out"
    "$python" "$root/tests/coverage-browser.py" tests/browser_n3.py
    if [ -f tests/browser_preview49.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_preview49.py; fi
    if [ -f tests/browser_editor60.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_editor60.py; fi
  )
  rm -rf "$work"
done
node tests/coverage-structural.cjs report "$reports/base" "$reports/head" "$reports/report.json"
