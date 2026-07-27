# Examples

## Runnable

**[demo.yaml](demo.yaml)** — the only one the runner executes today.

```bash
npm run wf -- run examples/demo.yaml
```

It fails on purpose. `check` jumps back to `prepare`, which runs again as attempt 2, and then
the run parks at a human gate and the process exits. Answer it in a fresh terminal:

```bash
npm run wf -- resume --fail "wrong colour"   # → jumps back to prepare, parks again
npm run wf -- resume --pass                  # → finishes
npm run wf -- report                         # → self-contained HTML
```

That sequence is the entire thesis in about fifteen seconds.

## Design sketches

**[minimal.yaml](minimal.yaml)** · **[feature.yaml](feature.yaml)** ·
**[incident.yaml](incident.yaml)** · **[research.yaml](research.yaml)**

These use the older format with separate `gates:` and prose `do:` steps. **They do not run.**
They're kept because the *shapes* are still the interesting part, and because prose steps come
back with the agent adapter — at which point they become runnable rather than aspirational.

### What to look for in them

**Where the human gate sits is the whole design.** `feature.yaml` puts it before `record`,
`incident.yaml` puts it last, `research.yaml` puts it first. Each is a claim about where a
checkpoint buys the most: before you commit, after the bleeding stops, before you waste a day
answering the wrong question.

**The missing step is a design statement.** `incident.yaml` has no `decide` step — that's the
claim that during an outage, stopping the bleed outranks the checkpoint.

**Gates carry the judgment.** *"Does this cause account for every symptom, or only the loudest
one?"* is a real question a real reviewer asks, not a status flag.

**Prefer a command over a question where you honestly can.** A `run:` gate costs nothing and
never gets tired. Save human gates for judgment that needs a human.
