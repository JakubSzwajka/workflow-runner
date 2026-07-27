# sandbox

A fake project for driving the CLI by hand. Nothing here is real: the agent is a shell script,
`npm test` is an `echo`, and the ticket is made up. Costs nothing, and you can break it freely.

```bash
cd sandbox
wf list
wf run sdlc --intent "add a per-tenant rate limit"
```

`sdlc` declares `intent:`, so it refuses to start without one — that refusal is itself worth
watching once.

## Why it works without touching your setup

`sandbox/.wf/config.yaml` points **every** provider at `./fake-agent.sh` — `fake`, `claude` and
`codex` alike — and a repo config shadows `~/.wf/config.yaml`. So a `claude` or `codex` step run
from here never reaches a real CLI, and your global config is untouched the moment you `cd` out.

If you edit that config to point at real binaries, everything below starts costing money and
writing to disk, and `wf run check` breaks — its `agent-path` step greps for output only the
fake agent produces. The real command lines are kept as comments there for when you want them.

## The fake agent

`fake-agent.sh` does three things:

- **writes whatever the preamble said it MUST produce** — so `produce:` is satisfied without you
  scripting each step
- **echoes its retry context** — you can watch `WF_RETRY_FROM` / `WF_RETRY_REASON` /
  `WF_RETRY_ARTIFACTS` arrive, and see it read the file that rejected it
- **answers PASS in `verdict.txt`** — what the preamble demands of an `agent:` step. A step
  that doesn't answer counts as failed, so this is what a compliant agent looks like
- **blocks on demand** — `touch .fail-<step>` and that step answers BLOCK once, then passes.
  It exits **0** while doing it, on purpose: that is the failure the verdict contract exists
  for, and you can watch the runner catch what the exit code missed

That last one is how you exercise a loop without editing a workflow:

```bash
touch .fail-critique      # critique blocks once → plan runs again, reading critique.md
touch .fail-self-review   # self-review blocks once → back to implement
wf run sdlc --intent "add a per-tenant rate limit"
```

## Things worth trying by hand

```bash
# the whole loop, both gates
touch .fail-critique && wf run sdlc --intent "add a per-tenant rate limit"
wf status                                   # the intent, what it's waiting on, what to read
wf resume --fail "should be per-tenant"     # rejection reaches the replan verbatim
wf resume --pass
wf report && open .wf/runs/*/report.html

# the pause really is a pause — kill the terminal here and come back tomorrow
wf run sdlc --intent "…"                    # parks at approve-plan, process exits

# the ceiling: set `max: 1` on plan in .wf/workflows/sdlc.yaml, touch .fail-critique,
# and the loop runs out instead of going round — the run parks, nothing is lost
wf status                                   # says which step ran out, and at what

# edit a step that already finished, then resume
#   → refused by name, with `wf resume --from <step>` offered

# a step that produces nothing
#   edit fake-agent.sh to `exit 0` before it writes, then watch produce: catch it

# read the run without the viewer
tail -1 .wf/runs/*/run.jsonl
jq -r 'select(.type=="gate.answered") | "\(.step)\t\(.result)\t\(.reason // "")"' .wf/runs/*/run.jsonl
```

## Resetting

```bash
rm -rf .wf/runs .fail-* .demo
```

`.wf/runs/` is gitignored; everything else here is committed on purpose so the sandbox is the
same for everyone.

## Keeping the workflows in step

`.wf/workflows/` holds copies of `examples/*.yaml`. If you change an example, copy it across:

```bash
cp ../examples/*.yaml .wf/workflows/
```

Copies rather than symlinks, deliberately — the sandbox is also the place to scribble on a
workflow without touching the examples the docs point at.
