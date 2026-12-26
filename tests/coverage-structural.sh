#!/usr/bin/env bash
# Structural coverage on temporary copies of exact Git trees; no production changes.
set -euo pipefail
# Run both independent trees on the same runner. The caller must not test
# this function in an if/|| condition: each worker needs ordinary errexit.
run_pair() {
  local worker="$1" bp hp bs=0 hs=0
  "$worker" base & bp=$!
  "$worker" head & hp=$!
  wait "$bp" || bs=$?
  wait "$hp" || hs=$?
  printf 'COVERAGE PAIR STATUS base=%s head=%s\n' "$bs" "$hs"
  (( bs == 0 && hs == 0 ))
}

# Exercise overlap and both individual failure paths with real child shells.
if [ "${1:-}" = --parallel-probe ]; then
  probe_dir="$2"; fail="$3"
  probe() (
    local label="$1" other=base
    if [ "$label" = base ]; then other=head; fi
    touch "$probe_dir/$label.started"
    for ((i=0;i<200;i++)); do
      if [ -f "$probe_dir/$other.started" ]; then break; fi
      sleep 0.02
    done
    test -f "$probe_dir/$other.started"
    if [ "$label" = "$fail" ]; then false; fi
    touch "$probe_dir/$label.done"
  )
  run_pair probe
  exit
fi
if [ "${1:-}" = --parallel-selftest ]; then
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  for fail in none base head; do
    mkdir "$tmp/$fail"
    status=0
    bash "$0" --parallel-probe "$tmp/$fail" "$fail" || status=$?
    test -f "$tmp/$fail/base.started"
    test -f "$tmp/$fail/head.started"
    if [ "$fail" = none ]; then
      test "$status" = 0
      test -f "$tmp/$fail/base.done"
      test -f "$tmp/$fail/head.done"
    else
      test "$status" != 0
      test ! -e "$tmp/$fail/$fail.done"
      if [ "$fail" = base ]; then test -f "$tmp/$fail/head.done"; else test -f "$tmp/$fail/base.done"; fi
    fi
  done
  echo 'COVERAGE PAIR SELFTEST PASS: overlap and each failed worker block the report'
  exit
fi

# Conservative admission for the GitHub-hosted Linux VM only. No test
# timeouts or resource limits are enlarged; small/unknown runners stay serial.
parallel_ready() {
  local cpus mem quota period max current
  [ "${COVERAGE_FORCE_SERIAL:-0}" != 1 ] || return 1
  [ "${RUNNER_ENVIRONMENT:-}" = github-hosted ] && [ "${RUNNER_OS:-}" = Linux ] || return 1
  cpus=$(nproc) || return 1
  mem=$(awk '$1=="MemAvailable:" {print $2}' /proc/meminfo) || return 1
  [[ "$cpus" =~ ^[0-9]+$ && "$mem" =~ ^[0-9]+$ ]] || return 1
  (( cpus >= 4 && mem >= 8388608 )) || return 1
  if [ -r /sys/fs/cgroup/cpu.max ]; then
    read -r quota period </sys/fs/cgroup/cpu.max || return 1
    if [ "$quota" != max ]; then
      [[ "$quota" =~ ^[0-9]+$ && "$period" =~ ^[0-9]+$ ]] || return 1
      (( period > 0 && quota >= 4 * period )) || return 1
    fi
  fi
  if [ -r /sys/fs/cgroup/memory.max ]; then
    read -r max </sys/fs/cgroup/memory.max || return 1
    if [ "$max" != max ]; then
      read -r current </sys/fs/cgroup/memory.current || return 1
      [[ "$max" =~ ^[0-9]+$ && "$current" =~ ^[0-9]+$ ]] || return 1
      (( max - current >= 8589934592 )) || return 1
    fi
  fi
  printf 'COVERAGE PAIR ADMITTED cpus=%s availableKiB=%s\n' "$cpus" "$mem"
}

root=$(pwd)
base="$1"
head=$(git rev-parse HEAD)
python="$root/.venv/bin/python"
reports="$RUNNER_TEMP/structural-coverage"
mkdir "$reports"
"$python" -m pip install --disable-pip-version-check coverage==7.13.3
"$python" "$root/tests/coverage-builder.test.py"
bash "$root/tests/coverage-structural.sh" --parallel-selftest
labels=(base head)
reuse_env=$(mktemp "$RUNNER_TEMP/coverage-inputs-XXXXXX.json")
trap 'rm -f "$reuse_env"' EXIT
# Unknown environment or evidence means ordinary measurement, never a pass.
if ! "$python" "$root/tests/coverage-reuse.py" environment "$reuse_env"; then
  rm -f "$reuse_env"
  echo 'BASE REUSE DISABLED: environment not identified'
fi
# The accepted historical R0 exception remains exactly as before.
# The historical archive is pinned in Git, not an expiring Actions artifact.
if [ "$base" = 5c624bb45e9affacf70ccc9edc0163af0898776f ]; then
  archive=$(mktemp "$RUNNER_TEMP/historical-baseline-XXXXXX.tar.xz")
  evidence=7723ea08320b04c10e46f65ca38aaad68c281dbe
  git fetch --no-tags origin refs/heads/evidence/r0-5c624bb
  git show "$evidence:r0-raw.tar.xz" > "$archive"
  echo "f00341f23e741acc62ffc40690cffe2e558c273d011cf7252fb8f847f56d1d81  $archive" | sha256sum --check
  tar -xJf "$archive" -C "$reports"
  "$python" -c 'import json,sys; assert json.load(open(sys.argv[1]))["ref"] == sys.argv[2]' "$reports/base/meta.json" "$base"
  rm "$archive"
  labels=(head)
elif [ -f "$reuse_env" ] && [ -n "${GH_TOKEN:-}" ] && [ "${COVERAGE_FORCE_FULL:-0}" != 1 ] &&
     "$python" "$root/tests/coverage-reuse.py" restore "$base" "$reuse_env" "$reports/base"; then
  labels=(head)
else
  echo 'BASE EVIDENCE COLD MISS: full measurement'
fi
# The read-only Actions token is needed only for evidence retrieval, not tests.
unset GH_TOKEN
measure_tree() (
  local label="$1" ref="$base" work out tmp=""
  if [ "$label" = head ]; then ref="$head"; fi
  work=$(mktemp -d "$RUNNER_TEMP/coverage-$label-XXXXXX")
  trap 'rm -rf "$work"; if [ -n "$tmp" ]; then rm -rf "$tmp"; fi' EXIT
  tmp=$(mktemp -d "/tmp/hdbms-$label-XXXXXX")
  export TMPDIR="$tmp"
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
    for test in numeric47.test n3.test preview49.test history-move.test editor60.test editor60-mixed.test compact58.test cash-money.test pages-data.test cash-delivery.test; do
      if [ -f "tests/$test.cjs" ]; then node --max-old-space-size=1024 "tests/$test.cjs"; fi
    done
    for mode in bytes nodes codec; do node --max-old-space-size=1024 tests/n3-resources.cjs "$mode"; done
    if [ -f tests/editor60-resources.cjs ]; then
      for mode in draft detail search nodes history replay-limit; do node --max-old-space-size=1024 tests/editor60-resources.cjs "$mode"; done
    fi
    if [ -f tests/compact58.test.cjs ]; then node --max-old-space-size=1024 tests/compact58.test.cjs resources; fi
    node --max-old-space-size=1024 tests/n3-cash.cjs
    if [ -f tests/browser_history_move.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_history_move.py; fi
    if [ -f tests/browser_preview49.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_preview49.py; fi
    if [ -f tests/browser_editor60.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_editor60.py; fi
    if [ -f tests/browser_editor60_wide.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_editor60_wide.py; fi
    if [ -f tests/browser_editor60_faults.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_editor60_faults.py; fi
    if [ -f tests/browser_editor60_boundaries.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_editor60_boundaries.py; fi
    if [ -f tests/browser_compact58.py ]; then "$python" "$root/tests/coverage-browser.py" tests/browser_compact58.py; fi
  )
  printf 'O1 TREE END %s %s\n' "$label" "$(date -u +%FT%T.%NZ)"
)
if [ "${#labels[@]}" = 2 ] && parallel_ready; then
  echo 'COVERAGE PAIR MODE parallel'
  run_pair measure_tree
else
  echo 'COVERAGE PAIR MODE serial-or-restored'
  for label in "${labels[@]}"; do measure_tree "$label"; done
fi
builder_status=0
"$python" tests/coverage-builder.py report "$reports/base" "$reports/head" "$reports/builder-report.json" || builder_status=$?
node "$root/tests/coverage-structural.cjs" report-outside "$reports/head" "$reports/outside-report.json"
node "$root/tests/coverage-structural.cjs" report-all "$reports/base" "$reports/head" "$reports/report.json"
# Seal only newly measured HEAD after both strict reports passed. A sealing
# failure leaves the ordinary evidence intact but cannot enable future reuse.
if [ "$builder_status" = 0 ] && [ -f "$reuse_env" ]; then
  if ! "$python" "$root/tests/coverage-reuse.py" seal "$head" "$reuse_env" "$reports/head"; then
    rm -f "$reports/head/reuse.json"
    echo 'HEAD EVIDENCE NOT SEALED: future BASE will be measured'
  fi
fi
exit "$builder_status"
