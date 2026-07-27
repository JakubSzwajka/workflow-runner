# What is this, and what does it give us?

Start here. Everything else in `docs/` assumes you've read this.

---

## In one paragraph

You write down a process as a list of steps. Each step **runs a command**, **prompts an agent**,
or **asks a human**. The tool executes them in order, writes every single thing that happens to
a log file, and — when it reaches a question — **stops and exits**. Later, in a completely
different terminal, on a different day, you answer the question and it carries on from exactly
where it left off. Afterwards you can render the whole thing as a web page: what ran, how long
it took, what failed, what you decided and why.

That's it. The rest is consequences.

---

## The mental model

```
   your process, as a file              what actually happens
   ─────────────────────────            ────────────────────────────────

   steps:                               ▶  setup      ✓ 0.3s
     - id: setup                        ▶  prepare    ✓ 1.2s
       run: ./setup.sh                  ▶  check      ✗ exit 1
                                        ↩  back to prepare
     - id: prepare                      ▶  prepare    ✓ 0.9s   (attempt 2)
       run: ./build.sh                  ▶  check      ✓ 0.4s
                                        ⏸  review: does this look right?
     - id: check                        ─────────────────────────────────
       run: ./test.sh                      process exits. laptop closes.
       on_fail: prepare                     three hours pass.
                                        ─────────────────────────────────
     - id: review                       $ wf resume --pass
       ask: does this look right?       ▶  ship       ✓ 2.1s
                                        ✓  run finished
     - id: ship
       run: ./deploy.sh                 $ wf report  →  report.html
```

Two things are load-bearing:

**The pause is real.** When it hits `review`, there is no process left running. Nothing is
waiting in memory, no session is held open, no model is being asked politely to stop. The
program ended. That's why it survives you closing the laptop.

**Everything is written down.** Not as a summary at the end — as it happens, one line per
event. That file is the run. Delete everything else and you could rebuild the state from it.

---

## What that gives you

**A checklist that actually stops.** Release processes, database migrations, deploys — anything
where step 4 should not happen until a human has looked at step 3. Encode it once and the
stopping is enforced, not remembered.

**A runbook that writes its own post-mortem.** Run an incident procedure through it and the
journal *is* the timeline — every command, every timestamp, every decision with its reason. No
reconstructing it from memory afterwards.

**An answer to "why did this take four days?"** Read the timestamps. The gap between
`run.paused` and `gate.answered` is exactly how long something sat waiting for a human, and
that's usually where the four days went.

**A process you can hand over.** A half-finished run is a directory. Someone else can `wf
status` it, see what it's waiting on, and continue.

**Retry loops that don't lie.** `on_fail` jumps back, and every attempt is kept — attempt 1's
output is still there next to attempt 2's. A flaky step's history is visible instead of
overwritten.

---

## And with agent steps

A step's work can be a prompt instead of a command:

```yaml
- id: draft
  agent: write the migration plan
  produce: plan.md
- id: critique
  agent: find blocking problems, and write them to findings.md
  produce: findings.md
  on_fail: draft            # ← the redraft reads findings.md
- id: sign-off
  ask: does the plan hold up?
```

**Agent work with checkpoints that hold.** Every other tool puts the workflow *inside* the
model's context — the plan is in the prompt, and a gate is an instruction asking the agent to
stop and wait. That works until the instruction drifts out of attention, or the model decides
it knows better, or the process dies. Here the control flow is outside: when `sign-off` is
reached there is no agent running to overrule it.

**No context wall.** Each step is a fresh one-shot invocation. Continuity lives in the journal
and in files on disk, not in a conversation that grows until it collapses. Long work stops
being a race against the window.

**Mixed agents in one process.** A provider is one line of config. `claude -p` writes the plan,
`codex exec` reviews it, `npm test` proves it — same workflow, no integration work, because each
is just a command that runs and exits.

**Proof that the work happened.** A shell command's exit code means something. An agent CLI's
does not — it reports whether the CLI ran, not what the model concluded, so a model can find
blocking problems, say so, and still exit 0. Two checks close that gap: `produce:` files must
exist and be non-empty, and every agent step must answer `PASS` or `BLOCK` in a file the runner
reads. A step that answers BLOCK follows its `on_fail`; a step that answers nothing fails too,
because silence is not consent.

**A workflow you can argue with.** Once the process is a file, you can diff it. You can notice
that a gate has never once failed, or that one step always needs two attempts, or that the
critique round hasn't caught anything in six runs. None of that is visible when the process
lives in your head.

Detail in [agents.md](agents.md).

---

## What it deliberately doesn't do

- **No parallelism.** Steps run in order, one at a time.
- **No DAG.** A list with backward jumps, not a graph.
- **No daemon, no database.** A YAML file, a directory, a log. `wf serve` is a local page over
  that log, started when you want to read a run and gone half an hour after you stop looking —
  nothing runs between runs.
- **No scheduling.** It runs when you run it.
- **Not CI.** CI runs on a machine's schedule against a fixed pipeline. This runs on yours and
  expects to stop and wait for you.

Most of these are postponed rather than refused — see
[open-questions.md](open-questions.md). But the tool is more useful small, and every one of
them can be added later without breaking a workflow written today.

---

## Try it

```bash
npm install && npm install -g .
wf run examples/demo.yaml
```

It fails on purpose, jumps back, retries, and then parks at a question. Close the terminal if
you like. Then:

```bash
wf resume --fail "not quite"   # → jumps back, runs again, parks again
wf resume --pass               # → finishes
wf report                      # → open the HTML
```

About fifteen seconds, and it's the entire idea.

---

## Where to go next

| | |
|---|---|
| [agents.md](agents.md) | agent steps: providers, the preamble, artifacts, retries |
| [using-in-a-repo.md](using-in-a-repo.md) | where workflows live, repo vs global |
| [install.md](install.md) | global install, no build step |
| [journal.md](journal.md) | the event log — the contract everything else reads |
| [mvp.md](mvp.md) | what got built first, and why it was cut that way |
| [../VISION.md](../VISION.md) | why it exists and what it refuses to become |
| [prior-art.md](prior-art.md) | Goose, LangGraph, Temporal, and the gap they leave |
| [open-questions.md](open-questions.md) | what's deliberately undecided |
| [../examples/](../examples/) | demo, sdlc, and incident |
