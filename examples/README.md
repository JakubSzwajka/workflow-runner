# Examples

Three, on purpose. One to learn the mechanics, one that shows the whole format at realistic
size, and one that disagrees with it.

| File | What it's for |
|---|---|
| [demo.yaml](demo.yaml) | **start here** — 5 shell steps, runs with no setup |
| [sdlc.yaml](sdlc.yaml) | the full thing: a ticket → an open PR, 12 steps, all three kinds |
| [incident.yaml](incident.yaml) | the counter-example: what to do when stopping to think is wrong |

## Start with demo

```bash
wf run examples/demo.yaml
```

It fails on purpose: `check` jumps back to `prepare`, which runs again as attempt 2, then the
run parks at a human gate and the process exits. Answer it in a fresh terminal:

```bash
wf resume --fail "wrong colour"   # → jumps back to prepare, parks again
wf resume --pass                  # → finishes
wf report                         # → self-contained HTML
```

Fifteen seconds, no agent CLI needed, and it's the entire thesis.

## Then read sdlc.yaml

A change from reading the ticket to opening the pull request:

```
orient → plan → critique → APPROVE-PLAN → implement ⇄ typecheck,test,lint → self-review → SHIP-IT → commit → pr
             └────↩────┘        └────↩────┘              └───────↩───────┘        └────↩────┘
```

Everything in the format is in there, and each piece is there for a reason:

- **Two human gates, placed where "no" is cheapest.** `approve-plan` sits before any code
  exists — rejecting there costs one replan; rejecting after implementation costs the
  implementation. `ship-it` sits before the only step that leaves your machine.
- **Three automatic loops in between**, so a human is never asked to catch what a command or a
  second model catches for free.
- **`critique` and `self-review` use a different provider** than the step they're checking. A
  critique from the same model that wrote the plan tends to agree with it.
- **Cheap checks first** — `typecheck` before `test` before `lint`. A type error shouldn't wait
  behind a slow suite when both send you to the same place.
- **`self-review` reads the diff, not the plan.** Reviewing is a different job from writing, and
  it catches different things.

## And incident.yaml disagrees on purpose

Same tool, opposite instincts. There is **no checkpoint before `mitigate`** — during an outage,
stopping the bleed outranks stopping to think — and the human gate sits at the *end*, on the
follow-ups. The write-up is produced while the thread is still live, because incident threads
are the ones most likely to be interrupted and a post-mortem reconstructed from memory is worth
much less.

Where you put the gates *is* the design. These two disagree because the situations do.

## Running the agent ones without spending anything

Point a provider at a script (see [docs/agents.md](../docs/agents.md)):

```yaml
# ~/.wf/config.yaml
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

You get the real control flow with none of the cost. That's how `sdlc.yaml` was verified — both
loops, both gates, twenty rows in the report.
