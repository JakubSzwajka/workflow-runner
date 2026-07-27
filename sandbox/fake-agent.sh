#!/bin/bash
# A stand-in for a real agent CLI. Costs nothing, behaves predictably.
#
#   - writes every file the prompt says it MUST produce
#   - answers PASS in verdict.txt, which is what the preamble demands
#   - echoes what it was handed, so you can see the preamble and retry context
#   - blocks on demand: create .fail-<step> and it answers BLOCK the first time
#   - ignores the contract on demand: .silent-<step> writes no verdict at all
#
# Both failure modes exit 0 on purpose, because that is the failure the verdict
# contract exists for — a model that finds a blocking problem, says so in prose,
# and still exits 0 because the CLI ran fine. The runner catches it by reading
# the answer instead of the exit code.
#
# .silent-<step> is the other half: a provider that ignores the instruction
# entirely. Silence is not consent, so that step fails too.
#
# The step name is the directory two levels up from $WF_STEP_DIR:
#   .wf/runs/<id>/steps/<step>/<attempt>

step=$(basename "$(dirname "$WF_STEP_DIR")")
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

echo "[$step] attempt $(basename "$WF_STEP_DIR")"

if [ -n "$WF_RETRY_REASON" ]; then
  echo "[$step] sent back by '$WF_RETRY_FROM': $WF_RETRY_REASON"
  for a in ${WF_RETRY_ARTIFACTS//:/ }; do
    echo "[$step]   reading $(basename "$a"): $(head -1 "$a")"
  done
fi

# Produce whatever the preamble said was required.
if [ -f "$WF_STEP_DIR/prompt.txt" ]; then
  sed -n '/MUST leave/,/^$/p' "$WF_STEP_DIR/prompt.txt" | grep -oE '^  - .+' | sed 's/^  - //' | while read -r f; do
    echo "written by $step on $(basename "$WF_STEP_DIR")" > "$WF_STEP_DIR/$f"
    echo "[$step]   wrote $f"
  done
fi

# Ignore the verdict contract entirely, so you can watch the runner refuse to
# read silence as success. Sticky rather than one-shot: a provider that does not
# follow the instruction does not start following it on the second attempt.
if [ -f "$here/.silent-$step" ]; then
  echo "[$step] (writing no verdict at all)"
  exit 0
fi

# Block once if asked to, so you can watch a loop without editing anything.
if [ -f "$here/.fail-$step" ]; then
  rm "$here/.fail-$step"
  echo "[$step] BLOCKING problem (scripted failure — will pass next time)"
  {
    echo "BLOCK"
    echo "$step was told to block once, so it did. The next attempt passes."
  } > "$WF_STEP_DIR/verdict.txt"
  exit 0
fi

echo "PASS" > "$WF_STEP_DIR/verdict.txt"
exit 0
