# workflow-runner

Define a thread of work as YAML. Run it. Watch it.

Status: **concept**. No code yet — the docs are ahead of the implementation on purpose.
TypeScript when it exists. Start at [docs/mvp.md](docs/mvp.md).

---

## The idea in one picture

```
workflow.yaml ──► runner ──► spawns agents (one per step)
                    │
                    └──► run.jsonl ◄── viewer reads this (live tail, or after the fact)
```

One decision holds the whole design up: **the runner never draws, the viewer never executes.**
They meet at an append-only event log. That makes "watch it live" and "post-mortem a run"
the same feature, and lets either side be rewritten without touching the other.

An event is one line appended every time something happens. The runner keeps no state that
isn't written down first, so the file *is* the run:

```jsonl
{"ts":"14:32:01","seq":2,"type":"step.started","step":"orient","attempt":1}
{"ts":"14:35:40","seq":3,"type":"step.finished","step":"orient","produced":["steps/orient/1/notes.md"],"ms":219000}
{"ts":"14:48:14","seq":7,"type":"gate.checked","gate":"critique","by":"agent","result":"fail","reason":"3 blocking problems"}
{"ts":"15:40:10","seq":11,"type":"run.paused","awaiting":"human_approval"}
```

That one file gives you the viewer (tail it), `status` (read the last line), `resume` (replay
it), and "why did this take four days?" (read the timestamps) — for free.
Full contract in [docs/journal.md](docs/journal.md).

---

## The format

Four nouns. That's the whole language.

- **steps** — do something, produce something
- **gates** — the only things that can stop the thread
- **paths** — named subsets of steps
- **handoff** — how a run survives losing its context

```yaml
name: my-workflow

steps:
  explore:
    do: understand the current state
    produce: notes
    done_when: you can state the problem with file references

  plan:
    do: write the spec and the breakdown
    produce: [spec, tasks]
    gate: critique

  build:
    do: implement one task at a time
    produce: [code, tests]

  check:
    do: prove it works for real
    produce: evidence
    gate: tests_pass

gates:
  critique:
    ask: another pass to find what's wrong with the plan   # no command → pauses for a human
    on_fail: back to plan

  tests_pass:
    run: npm test                                          # exit 0 passes
    on_fail: back to build

paths:
  default: [explore, plan, build, check]
  quick:   [explore, build, check]
```

That's the whole v0 format — four keys, seven fields. Fields get added when a workflow
actually needs one, not in anticipation; the waiting list is in
[docs/open-questions.md](docs/open-questions.md), and all of it is additive.

Full examples in [`examples/`](examples/), field reference in [`docs/format.md`](docs/format.md).

---

## Planned layout

Nothing here yet. This is the shape being built toward.

| Piece | Job | Why it's separate |
|---|---|---|
| `schema/` | parse + validate YAML, resolve `paths` into a step graph | pure functions, no I/O, trivially testable |
| `runner/` | walk the graph, spawn an agent per step, enforce gates | the only thing with side effects |
| `journal/` | append `run.jsonl` — step started/finished, artifacts, gates | single source of truth for run state |
| `adapters/` | how to actually invoke a step (`claude -p`, `codex`, plain shell) | keeps the runner agent-agnostic |
| `viewer/` | tail the journal, draw it | swappable: TUI first, web later |
| `cli/` | `run`, `resume`, `status`, `watch` | thin — just wires the above |

---

## What's actually different about it

**Control flow lives outside the agent.** Everywhere else, the workflow sits *inside* the
model's context — the plan is in the prompt, and a gate is an instruction asking the agent to
stop and wait. That holds until the instruction drifts out of attention, or the agent decides
it knows better, or the process dies.

Here a step is a headless one-shot invocation. When a gate is reached there is no agent
running: the process writes `awaiting` to the journal and exits. Stopping isn't a behaviour
the model complies with — it's the absence of a running process.

Which makes it agent-agnostic almost for free (`claude -p`, `codex exec`, `npm test` — same
shape, ~20 lines per adapter), and means the context wall rarely gets reached at all, since
every step starts fresh. See [docs/prior-art.md](docs/prior-art.md) for what else was checked.

## Build order

Deliberately slow, and shell-only until the mechanics hold. Details in
[docs/mvp.md](docs/mvp.md).

1. **`wf validate`** — parse, resolve step ids, reject broken jumps. No execution.
2. **`wf run` + journal** — sequential shell steps, append events, exit on a human gate.
3. **`wf resume`** — replay the journal, skip finished steps, continue.
4. **`wf report`** — HTML from a journal file, runner nowhere in the process.
5. **Second adapter (`claude -p`)** — only now, when there's something to plug into.

Steps 1–3 are where the design either holds or doesn't, and they cost almost nothing to throw
away. Everything through step 4 runs `npm test` and `echo` — no API calls, millisecond tests.

---

## Three things to get right early

1. **Gates are pauses, not prompts.** A blocking gate writes `awaiting: <gate>` to the journal
   and the process exits cleanly. `resume` picks it up. Otherwise a run dies every time you
   close the laptop.
2. **Every step gets a directory** — `runs/<id>/<step>/` with its output, artifacts, and the
   prompt it was given. Runs stay inspectable without the viewer.
3. **Resume replays the journal, it does not re-run.** Completed steps return cached output.
   This is what makes iterating on a workflow bearable: edit step 4, rerun, steps 1–3 are free.

---

## Docs

- [docs/mvp.md](docs/mvp.md) — **what to build first**, and what it deliberately cuts
- [VISION.md](VISION.md) — why this exists, what it refuses to be
- [docs/journal.md](docs/journal.md) — the event contract everything else builds against
- [docs/format.md](docs/format.md) — the full format, field by field
- [docs/prior-art.md](docs/prior-art.md) — what already exists, and the gap that's left
- [docs/open-questions.md](docs/open-questions.md) — what is settled, and what is deliberately not
- [examples/](examples/) — workflow definitions to steal from
- [AGENTS.md](AGENTS.md) — routing map for agents working in this repo

> Note: `format.md` and `examples/` describe the fuller format with separate `gates:`.
> MVP collapses gates into steps — see [docs/mvp.md](docs/mvp.md). The two reconverge once
> there's a runner to reconverge against.
