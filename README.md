# workflow-runner

Define a thread of work as YAML. Run it. Watch it.

Status: **concept**. No code yet — the docs are ahead of the implementation on purpose.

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

---

## The format

Four nouns. That's the whole language.

- **steps** — do something, produce something
- **gates** — the only things that can stop the thread
- **paths** — named subsets of steps
- **handoff** — how a run survives losing its context

```yaml
name: my-workflow

on:
  ticket: plan-and-build
  bug:    fix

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
    repeat_with: check

  check:
    do: prove it works for real
    produce: evidence
    gate: evidence_exists

gates:
  critique:
    ask: another pass to find what's wrong with the plan
    pass_when: no blocking problems left
    on_fail: back to plan

  evidence_exists:
    pass_when: before/after or passing tests attached

paths:
  plan-and-build: [explore, plan, build, check]
  fix:            [explore, build, check]

parallel:
  allowed: [explore, critique, check]
  never:   [build]        # parallel building skips the gates
```

Full examples in [`examples/`](examples/).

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

## Build order

Deliberately slow. Steps 1–2 are where the design either holds or doesn't, and they cost
almost nothing to throw away.

1. **Schema + validator.** No execution. `wf validate workflow.yaml` prints the resolved step graph.
2. **Runner with a shell adapter only.** Steps run `echo`. Proves the graph, gates, and journal
   with zero AI in the loop.
3. **Agent adapter.** Now it's real.
4. **`wf watch`** — the dumbest possible journal tail.
5. **The nice viewer.** Only now.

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

- [VISION.md](VISION.md) — why this exists, what it refuses to be
- [AGENTS.md](AGENTS.md) — routing map for agents working in this repo
- [docs/open-questions.md](docs/open-questions.md) — what is deliberately undecided
- [examples/](examples/) — workflow definitions to steal from
