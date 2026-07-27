# The format (superseded)

> **This describes the pre-MVP design.** Building the runner collapsed `gates:` into steps —
> an `ask:` step *is* a human gate — and dropped `paths:`. What actually runs today is in
> [mvp.md](mvp.md).
>
> Kept because the reasoning is still good, and because prose steps (`do:`) come back with the
> agent adapter. Read it for the *why*; read `mvp.md` for the *what*.

Four nouns: **steps**, **gates**, **paths** — and `handoff` once agents are involved.

This document describes **v0: the smallest format that can actually run.** Fields are added
when a real workflow needs them, not before. Everything postponed is listed at the bottom,
and all of it is additive — adding it later breaks nothing written today.

> `examples/` is the spec. If a change isn't reflected there, it didn't happen.

A workflow is a file. Run it by path: `wf run ./feature.yaml`. Where files should conventionally
live is [postponed](open-questions.md).

What a run produces is described in [journal.md](journal.md).

---

## `name`

What the workflow is called. Used for run directory names.

---

## `steps`

A step does something and produces something.

```yaml
steps:
  plan:
    do: write the spec and the task breakdown     # the instruction
    produce: [spec, tasks]                        # what must exist afterward
    done_when: every task names its target files  # how to know it is finished
    gate: critique                                # what must pass before moving on
```

| Field | Meaning |
|---|---|
| `do` | what the step is for. Prose, aimed at whoever executes it |
| `produce` | the artifacts. A step that produces nothing probably isn't a step |
| `done_when` | the exit condition, in terms a reviewer could check |
| `gate` | a gate that must pass before the thread continues |

Unknown fields are allowed and passed through to the step. That's the pressure valve: if a
workflow needs something the format doesn't have, it writes it anyway, and if the same field
shows up across several workflows it gets promoted.

---

## `gates`

Gates are the only things that can stop a thread. Steps do work; gates decide whether the work
continues. Keeping those separate is what keeps the format small.

Two kinds, told apart by which field is present:

```yaml
gates:
  tests_pass:
    run: npm test                    # a command. exit 0 passes.
    on_fail: back to build

  human_approval:
    ask: does this look right        # no command → the run pauses for a human
    on_fail: back to build
```

| Field | Meaning |
|---|---|
| `run` | shell command whose exit code decides |
| `ask` | the judgment being made, phrased as a question |
| `on_fail` | where the thread goes instead |

**A human gate is a pause, not a prompt.** The runner writes `awaiting: <gate>` to the journal
and exits cleanly. `wf resume` picks it up later. Otherwise a run dies every time the laptop
closes — and surviving that is half the point.

Agent-answered gates come with the agent adapter. They'll be `ask:` plus something naming the
agent; the two-kind rule above stays true.

---

## `paths`

Named subsets of steps, in order.

```yaml
paths:
  default: [explore, plan, build, check]
  quick:   [explore, build, check]
```

One path runs per invocation: `wf run ./feature.yaml --path quick`. Paths are how one workflow
serves several sizes of work without becoming two workflows.

---

## `handoff`

How a run survives losing its context.

```yaml
handoff:
  when: context runs low
  produce: handoff.md
  contract: a fresh thread continues from this file alone
```

Inert until the agent adapter exists — a shell step has no context to lose. Documented now
because it's a reason the tool exists, not an afterthought.

---

## Postponed

Not in v0. Each is additive, so adding it later breaks nothing.

| Field | Waiting on |
|---|---|
| `on:` (trigger → path) | more than one caller. `--path` covers it |
| `skip_when:` | a step that's actually noise often enough to matter |
| `repeat_with:` / `max:` | a real loop. Until one runs, the ceiling is a guess |
| `retries:` | a step that actually flakes |
| `by:` on gates | the agent adapter. Two kinds infer fine; three won't |
| `rounds:` on gates | a gate that needs more than one attempt |
| `parallel:` | anything running in parallel, which is build-order step 3+ |

The rule: **a field earns its place by being needed, not by being anticipated.**
