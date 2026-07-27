#!/bin/bash
# A stand-in for a real agent CLI. Costs nothing, behaves predictably.
#
#   - writes every file the prompt says it MUST produce
#   - echoes what it was handed, so you can see the preamble and retry context
#   - fails on demand: create .fail-<step> and it exits 1 the first time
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

# Fail once if asked to, so you can watch a loop without editing anything.
if [ -f "$here/.fail-$step" ]; then
  rm "$here/.fail-$step"
  echo "[$step] BLOCKING problem (scripted failure — will pass next time)"
  exit 1
fi
exit 0
