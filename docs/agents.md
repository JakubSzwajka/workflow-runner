# Agent steps

A step whose work is a **prompt** rather than a command.

```yaml
- id: draft
  agent: write the migration plan
  produce: plan.md

- id: critique
  agent: find blocking problems in the plan. exit 1 if any are blocking.
  provider: codex          # overrides the default
  produce: findings.md
  on_fail: draft           # ← back around the loop

- id: sign-off
  ask: does the plan hold up?
  on_fail: draft
```

That's the pattern the whole tool exists for: **agent proposes, agent critiques, human decides**
— with the loop enforced by the runner rather than by an instruction a model might drift away
from. When `sign-off` is reached, no agent is running to overrule it.

---

## Providers

`agent:` resolves to a command through config, in three layers — nearest wins:

```
built-ins        →  ~/.wf/config.yaml  →  ./.wf/config.yaml
claude, codex        every repo            this repo
```

```yaml
default_provider: claude
providers:
  claude: claude -p {prompt}
  codex:  codex exec {prompt}
  pi:     pi run {prompt}
```

`{prompt}` is substituted with the **shell-quoted** prompt; a template without the placeholder
gets it appended. Quoting is not optional — prompts contain quotes, `$`, backticks and
newlines, and any one of them unquoted is a broken command at best.

Every layer is optional, and each merges over the last rather than replacing it: a repo config
that only adds one provider keeps the global default. Same shadowing rule as workflows, and it
is what lets `sandbox/` swap in a fake agent without leaking anywhere else.

## Trying a workflow for free

Point a provider at a script:

```yaml
# ./.wf/config.yaml — applies here only
default_provider: fake
providers:
  fake: ./fake-agent.sh {prompt}
```

```bash
#!/bin/bash
echo "$1"                                   # the full prompt, preamble included
echo "output" > "$WF_STEP_DIR/plan.md"      # satisfy produce:
exit 0                                      # or exit 1 to exercise a loop
```

The repo's [`sandbox/`](../sandbox/) is this, already built: a fake project with fake providers
and an agent that writes whatever the preamble demanded and fails on demand
(`touch .fail-<step>`). Every agent feature described here was verified there, and the repo's
own `check` workflow runs it as a real end-to-end test.

---

## What the agent is told

Every `agent:` prompt is prefixed with a preamble, written to `prompt.txt` in the step
directory so you can always see exactly what was sent:

```
You are step 2 of 4 in the workflow "release".

This is a headless, one-shot run inside an automated workflow. Nobody is reading your
output live and nobody will answer questions. If you need a decision you cannot make,
do not guess and do not ask — write what you know and exit with a non-zero status,
explaining what is blocked. A later step or a human will pick it up.

This run was started to: cut 2.4 — the per-tenant limits and the migration behind them
Everything you do serves that.

Write any files you produce into: /path/to/.wf/runs/<id>/steps/critique/1
This step MUST leave this file there, or it counts as failed:
  - findings.md

Earlier steps left their output in these directories, newest last:
  - /path/to/.wf/runs/<id>/steps/draft/2

The task:
<your agent: text>
```

**"Nobody will answer questions" is the load-bearing line.** Without it, an agent that hits a
decision either stalls or invents an answer. With it, the failure becomes a non-zero exit —
which `on_fail` can route and a human can pick up.

Steps also get environment variables, for `run:` steps and any script the agent shells out to:

| Variable | Meaning |
|---|---|
| `WF_INTENT` | what the run was started to do, from `--intent`. Empty when there wasn't one |
| `WF_STEP_DIR` | this step's own directory — write output here |
| `WF_PREV_DIRS` | colon-separated directories of earlier *successful* steps, oldest first |
| `WF_RUN_DIR` | the run's root |
| `WF_RETRY_FROM` | on a retry: the step that sent us back. Empty otherwise |
| `WF_RETRY_ARTIFACTS` | on a retry: that step's `produce:` files, colon-separated |
| `WF_RETRY_DIR` | on a retry: its whole directory, if you want the raw output too |
| `WF_RETRY_REASON` | on a retry: why, in one line |

A parked run lists its artifacts in `wf status`, so a human is told what to read before
answering — the same `produce:` files, no extra declaration.

`WF_PREV_DIRS` holds the **latest attempt per step**. After a backward jump the superseded
attempt is still on disk as evidence, but it isn't offered to the next step — otherwise an
agent will happily read a stale file.

---

## What a retried step is told

This is the part that makes a loop worth having.

When `on_fail` sends the thread back, the step it lands on is running *again for a reason* —
and that reason lives in the step that rejected it. But that step **failed**, so its directory
is deliberately absent from `WF_PREV_DIRS`. Without something else, the redraft would be blind:
same prompt, same inputs, no idea what was wrong. A loop that costs twice as much and learns
nothing.

So a retried step gets the rejection spelled out, in its prompt as well as its environment:

```
This is attempt 2. A previous attempt was rejected by step "critique" because it exited 1.
It wrote:
  - /path/.wf/runs/<id>/steps/critique/1/findings.md
Read that first and address it specifically. Do not simply repeat your previous attempt.
```

It names the **file**, not the directory. A step directory also holds `command.txt`,
`output.txt` and `prompt.txt` — this tool's plumbing, which nobody asked for. `produce:` already
declares what matters, so it does the narrowing; there is no `artifacts:` field because there
doesn't need to be one.

Which is why `produce: findings.md` on a critique step matters: **write the findings, then exit
non-zero.** The file survives in the failed attempt's directory and becomes the next draft's
input. A critic that only exits 1 tells the redraft nothing.

A human rejection travels the same way — `wf resume --fail "missing the rollback section"`
reaches the agent verbatim:

```
This is attempt 2. A previous attempt was rejected by step "sign-off" because missing the
rollback section. Address that specifically. Do not simply repeat your previous attempt.
```

The two channels stay separate on purpose: `WF_PREV_DIRS` is *what earlier steps produced*,
`WF_RETRY_ARTIFACTS` is *why you are here again*. Merging them would let a stale draft and a live
critique look alike.

---

## One handoff, three directions

Passing work forward, sending it back, and parking it for a human are the same operation with
different targets. Seeing that keeps the format from growing a separate mechanism for each:

| Handoff | to | why (runtime) | artifacts |
|---|---|---|---|
| **forward** | the next step | it succeeded | `produce:` files, via `WF_PREV_DIRS` |
| **backward** | the `on_fail` target | exit code, or missing files | its `produce:` files, via `WF_RETRY_ARTIFACTS` |
| **to a human** | you | the `ask:` text | listed by `wf status`, linked by `wf report` |

**`produce:` is the single declaration of what an artifact is.** It does four jobs — the
existence assertion, the forward handoff, the backward handoff, and what a human is told to
read. There is deliberately no second field for "things to show", "things to pass" or "things
to hand back": one name, or the concepts drift apart.

It's also what keeps a handoff from needing to be an object. The obvious next step would be
`on_fail: {target: draft, artifacts: [findings.md]}` — but the narrowing is already declared, so
`on_fail: draft` stays a string and the format doesn't double in size to say something it
already knows.

What *isn't* declared is the payload: which step rejected this, why, and what it wrote. That is
only knowable at runtime, so it travels through the environment and the preamble rather than
through the workflow file. A `prompt:` written months earlier cannot say "the plan is missing a
rollback section".

## Artifacts are files, not values

Nothing is passed between steps. A step writes files into its own directory; later steps get
**paths** and read what they need.

That keeps prompts bounded no matter how long the run gets, and it keeps steps honest about
their dependencies — a step that never opens a prior file didn't need it.

`produce:` is an assertion, checked after the step exits:

```yaml
produce: plan.md
produce: [plan.md, risks.md]     # a list works too
```

**Exit 0 with a missing file counts as a failure.** This matters far more for agents than for
commands: a shell command's exit code means something, while a model will cheerfully exit 0
having done nothing. The journal records exactly what was missing:

```json
{"type":"step.failed","step":"draft","code":0,"missing":["plan.md"]}
```

---

## What `produce:` does not prove

That a file exists. Not that it's any good.

Real verification is a *step*, and the format already has two kinds:

```yaml
- id: critique
  agent: find blocking problems. exit 1 if any are blocking.
  on_fail: draft            # an agent checks the agent

- id: sign-off
  ask: does this hold up?   # a human checks both
  on_fail: draft
```

---

## The ceiling on a loop

Two agents can disagree for a long time, and every round costs money you are not watching. So
every step has a ceiling on its attempts:

```yaml
- id: critique
  agent: find blocking problems. exit 1 if any are blocking.
  produce: findings.md
  on_fail: draft
  max: 3            # this step's own ceiling
```

Without `max:`, a step falls back to `max_attempts:` from config, which defaults to **3**:

```yaml
# ~/.wf/config.yaml
max_attempts: 3
```

Hitting the ceiling **parks the run** — the same pause a human gate uses — rather than failing
it. A loop that ran out is something to look at, not an error to report:

```
  ⏸  draft stopped after 3 attempts
      raise `max:` on the step and `wf resume`, or start a fresh run
```

The workflow file is re-read on every resume, so raising `max:` and running `wf resume` really
does carry on from where it stopped, with everything the earlier attempts wrote still on disk.

Config is only consulted once a step is on its second attempt, so a workflow that never loops
never reads it at all.

---

## The intent of a run

An `agent:` step is told what the whole run is for, not just its own task:

```bash
wf run release --intent "cut 2.4 — the per-tenant limits and the migration behind them"
```

That sentence is spelled out in every preamble and handed to `run:` steps as `$WF_INTENT`. It
is what lets one workflow serve any number of jobs instead of naming a particular one.

A workflow can require it by declaring what it wants:

```yaml
name: release
intent: what to release, in a sentence
```

Presence makes `--intent` required and the text is the error you get without one, so a run
that would have had every agent guessing fails before it spends anything.

---

