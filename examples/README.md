# Examples

All six validate. Check any of them with `wf validate examples/<name>.yaml`.

| File | Steps | Runs with no setup? |
|---|---|---|
| [demo.yaml](demo.yaml) | shell only | **yes** — start here |
| [minimal.yaml](minimal.yaml) | shell + a human gate | yes, in a Node project |
| [agentic.yaml](agentic.yaml) | agent → agent-critique → human | needs an agent CLI |
| [feature.yaml](feature.yaml) | all three kinds | needs an agent CLI |
| [incident.yaml](incident.yaml) | agent-led diagnosis | needs an agent CLI |
| [research.yaml](research.yaml) | agent-heavy, ends in a document | needs an agent CLI |

## Start here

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

Fifteen seconds, and it's the entire thesis.

## Trying the agent ones without spending anything

Point a provider at a script (see [docs/agents.md](../docs/agents.md)):

```yaml
# ~/.wf/config.yaml
providers:
  fake: ./fake-agent.sh {prompt}
```

```bash
#!/bin/bash
echo "$1"                                   # see the full prompt, preamble included
echo "output" > "$WF_STEP_DIR/plan.md"      # satisfy produce:
```

Then `default_provider: fake` and run any of them. You get the real control flow with none of
the cost, which is also how the agent features here were tested.

## What to look for

**Where the human gate sits is the whole design.** `feature.yaml` puts it after the work is
proven but before anything is recorded. `incident.yaml` puts it last — during an outage,
stopping the bleed outranks the checkpoint. `research.yaml` puts it *first*, because a badly
framed question wastes everything downstream.

**The missing step is a statement.** `incident.yaml` has no planning checkpoint before
`mitigate`. That's deliberate, and it's an opinion about outages.

**Critics write before they exit.** Every `on_fail` loop has its critique step produce a file
*then* exit non-zero — that file is what the retried step reads. A critic that only exits 1
leaves the redraft blind and you pay for the same mistake twice.

**Prefer a command over a question where you honestly can.** `run: npm test` costs nothing and
never gets tired. Save `ask:` for judgment that needs a human.
