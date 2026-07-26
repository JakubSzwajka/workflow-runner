# The format

Four nouns: **steps**, **gates**, **paths**, **handoff**. Everything else is a field on one of
those.

The format is deliberately small. A new top-level key needs a reason in
[open-questions.md](open-questions.md) first.

> The fields below are descriptive, not yet validated by anything. `examples/` is the spec.

---

## `name`

What the workflow is called. Used for run directories and in the viewer.

---

## `on`

How a run picks a path. Maps a trigger to a path name.

```yaml
on:
  ticket: full
  bug:    fix
```

Optional. Without it, a run names its path explicitly.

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
    repeat_with: check                            # loop with another step
    skip_when: the change is a one-liner          # when this step is noise
```

| Field | Meaning |
|---|---|
| `do` | what the step is for. Prose, aimed at whoever executes it |
| `produce` | the artifacts. A step that produces nothing probably is not a step |
| `done_when` | the exit condition, in terms a reviewer could check |
| `gate` | a gate that must pass before the thread continues |
| `repeat_with` | pair with another step and loop — `build ⟳ check` |
| `skip_when` | conditions under which this step is skipped entirely |

Extra fields are allowed and passed through to the step. `incident.yaml` uses
`first_look_at:` and `sections:`; `research.yaml` uses `lenses:`. If one keeps showing up
across workflows, promote it.

---

## `gates`

Gates are the only things that can stop a thread. Steps do work; gates decide whether the work
continues. Keeping those separate is what keeps the format small.

```yaml
gates:
  critique:
    ask: another pass to find what is wrong with the plan
    pass_when: no blocking problems left
    on_fail: back to plan
    rounds: up to 3
    blocking: true
```

| Field | Meaning |
|---|---|
| `ask` | the judgment being made, phrased as a question |
| `pass_when` | the condition for continuing |
| `on_fail` | where the thread goes instead |
| `rounds` | how many attempts before escalating |
| `blocking` | the run pauses and waits for a human |

**A blocking gate is a pause, not a prompt.** The runner writes `awaiting: <gate>` to the
journal and exits cleanly. `resume` picks it up later. Otherwise a run dies every time the
laptop closes.

Who answers a gate — an agent, a human, a shell exit code — is
[open](open-questions.md#5-gate-authorship).

---

## `paths`

Named subsets of steps, in order.

```yaml
paths:
  full:  [orient, decide, plan, build, check, present, record]
  quick: [orient, build, check, present, record]
```

Paths are how one workflow serves several sizes of work without growing a second workflow.

---

## `parallel`

Which steps may fan out, and which must not.

```yaml
parallel:
  allowed: [orient, critique, check]
  never:   [build]
```

The rule behind it: **fan out where many workers converge on one conclusion — reading,
critique, verification. Never on the step that produces the thing being reviewed.** Parallel
building produces work that no gate ever saw.

---

## `handoff`

How a run survives losing its context.

```yaml
handoff:
  when: context runs low
  produce: handoff.md
  contract: a fresh thread continues from this file alone
```

Long threads always run out of room eventually. Writing the handoff *before* the wall — rather
than reconstructing it after — turns data loss into a baton pass.
