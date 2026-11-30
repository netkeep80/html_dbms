#!/usr/bin/env bash
# Structural coverage on temporary copies of exact Git trees; no production changes.
set -euo pipefail
root=$(pwd)
base="$1"
head=$(git rev-parse HEAD)
python="$root/.venv/bin/python"
reports="$RUNNER_TEMP/structural-coverage"
mkdir -p "$reports"
"$python" -m pip install --disable-pip-version-check coverage==7.13.3
"$python" "$root/tests/coverage-builder.test.py"
for label in base head; do
  ref="$base"; if [ "$label" = head ]; then ref="$head"; fi
  work=$(mktemp -d "$RUNNER_TEMP/coverage-$label-XXXXXX")
  out="$reports/$label"; mkdir -p "$out"
  git archive "$ref" | tar -x -C "$work"
  "$python" "$root/tests/coverage-builder.py" measure "$work" "$out" "$ref"
  node "$root/tests/coverage-structural.cjs" instrument "$work" "$out/meta.json" "$ref"
  (
    cd "$work"
    python3 build.py
    export HDBMS_COVERAGE_NODE="$out"
    export NODE_OPTIONS="--require=$root/tests/coverage-structural.cjs"
    for test in numeric47.test n3.test preview49.test editor60.test editor60-mixed.test compact58.test cash-money.test pages-data.test cash-delivery.test; do
      if [ -f "tests/$test.cjs" ]; then node --max-old-space-size=1024 "tests/$test.cjs"; fi
    done
    for mode in bytes nodes codec; do node --max-old-space-size=1024 tests/n3-resources.cjs "$mode"; done
    if [ -f tests/editor60-resources.cjs ]; then
      for mode in draft detail search nodes history replay-limit; do node --max-old-space-size=1024 tests/editor60-resources.cjs "$mode"; done
    fi
    if [ -f tests/compact58.test.cjs ]; then node --max-old-space-size=1024 tests/compact58.test.cjs resources; fi
    node --max-old-space-size=1024 tests/n3-cash.cjs
    node examples/cash/build-pages.cjs "$work/coverage-cash.html"
    export HDBMS_CASH_DEMO="$work/coverage-cash.html" HDBMS_COVERAGE_BROWSER="$out"
    "$python" "$root/tests/coverage-browser.py" tests/browser_n3.py
    if [ -f tests/browser_preview49.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_preview49.py; fi
    if [ -f tests/browser_editor60.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_editor60.py; fi
    if [ -f tests/browser_editor60_wide.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_editor60_wide.py; fi
    if [ -f tests/browser_editor60_faults.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_editor60_faults.py; fi
    if [ -f tests/browser_editor60_boundaries.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_editor60_boundaries.py; fi
    if [ -f tests/browser_compact58.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_compact58.py; fi
  )
  rm -rf "$work"
done
builder_status=0
"$python" tests/coverage-builder.py report "$reports/base" "$reports/head" "$reports/builder-report.json" || builder_status=$?
# Collect the seven outside modules on distinct exact BASE/HEAD copies.
# Apply the same changed-code and no-regression gate to their original maps.
for label in base head; do
ref="$base"; out="$reports/outside-base"
if [ "$label" = head ]; then ref="$head"; out="$reports/outside"; fi
work=$(mktemp -d "$RUNNER_TEMP/coverage-outside-XXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir -p "$out"
git archive "$ref" | tar -x -C "$work"
node "$root/tests/coverage-structural.cjs" instrument-outside "$work" "$out/meta.json" "$ref"
(
  cd "$work"
  python3 build.py
  export HDBMS_COVERAGE_NODE="$out"
  export NODE_OPTIONS="--require=$root/tests/coverage-structural.cjs"
  node --max-old-space-size=1024 tests/cash-money.test.cjs
  node --max-old-space-size=1024 tests/pages-data.test.cjs
  node --max-old-space-size=1024 tests/cash-delivery.test.cjs
  node examples/cash/build-pages.cjs "$work/coverage-cash.html"
  export HDBMS_CASH_DEMO="$work/coverage-cash.html" HDBMS_COVERAGE_BROWSER="$out"
  "$python" "$root/tests/coverage-browser.py" tests/browser_n3.py
)
rm -rf "$work"
done
node "$root/tests/coverage-structural.cjs" report-outside "$reports/outside" "$reports/outside-report.json"
node tests/coverage-structural.cjs report "$reports/base" "$reports/head" "$reports/report.json" "$reports/outside-base" "$reports/outside"
exit "$builder_status"
