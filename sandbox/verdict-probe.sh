#!/bin/bash
# Does a real provider actually write verdict.txt?
#
# The sandbox proves the *runner*: that a BLOCK routes, that silence fails, that
# the reason reaches the next attempt. It can never prove the *provider*, because
# the fake agent is written to cooperate. This asks the real ones.
#
# This is the load-bearing assumption of the whole verdict contract. If a
# provider only complies 90% of the time, one step in ten fails for no reason and
# "no verdict" stops meaning "blocked". Measure it before believing the docs.
#
#   ./verdict-probe.sh                 # every provider in ~/.wf/config.yaml
#   ./verdict-probe.sh codex 20        # one provider, 20 rounds
#
# NOTE: this costs real money — one short agent call per round. It is not part of
# `wf run check` for that reason, and it deliberately runs from a temp directory
# so nothing here is touched.

set -u

only=${1:-}
rounds=${2:-10}

repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# The global config, not the sandbox's — the sandbox points everything at the
# fake agent, which is the one thing this must not measure.
config="$HOME/.wf/config.yaml"
if [ ! -f "$config" ]; then
  echo "no ~/.wf/config.yaml — nothing real to probe" >&2
  exit 1
fi

providers=$(sed -n '/^providers:/,/^[^ ]/p' "$config" | grep -oE '^  [a-zA-Z0-9_-]+:' | tr -d ' :')
[ -n "$only" ] && providers=$only

cat > "$work/probe.yaml" <<'YAML'
name: probe
steps:
  - id: trivial
    agent: >
      Write the single word "ok" into note.md. Do nothing else — this is a
      liveness probe, not a task. Then answer as the instructions above require.
    produce: note.md
YAML

echo
echo "  ${rounds} rounds per provider, from ${work}"
echo

for provider in $providers; do
  wrote=0 passed=0 malformed=0 absent=0

  for i in $(seq 1 "$rounds"); do
    run=$work/$provider-$i
    mkdir -p "$run"
    ( cd "$run" && cp "$work/probe.yaml" . \
      && sed "s/^  - id: trivial/  - id: trivial\n    provider: $provider/" probe.yaml > p.yaml \
      && node "$repo/src/cli.ts" run p.yaml >/dev/null 2>&1 )

    verdict=$(find "$run/.wf/runs" -name verdict.txt 2>/dev/null | head -1)
    if [ -z "$verdict" ]; then
      absent=$((absent + 1))
      continue
    fi
    wrote=$((wrote + 1))
    head=$(head -1 "$verdict" | tr -d '[:space:]' | tr '[:lower:]' '[:upper:]')
    case "$head" in
      PASS) passed=$((passed + 1)) ;;
      BLOCK) ;;                       # a legitimate answer, just not the expected one here
      *) malformed=$((malformed + 1)) ;;
    esac
  done

  printf '  %-10s wrote %d/%d   PASS %d   malformed first line %d   no file %d\n' \
    "$provider" "$wrote" "$rounds" "$passed" "$malformed" "$absent"
done

echo
echo "  Anything below ~98% in the 'wrote' column means \"no verdict\" is noise"
echo "  rather than a blocked step, and the contract needs a repair prompt."
echo
