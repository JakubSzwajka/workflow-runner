# Vision

## Where this came from

This started as an audit of eight weeks of agent-assisted work on another repo
(`order-buddy`: 343 commits, 55 agent sessions, ~7,900 tool calls). The question was simple —
*is our work actually a single thread, or does it just feel like one?*

It is. Structurally, not accidentally:

- 55 transcripts, but only **43 distinct openings** — the duplicates were the same
  conversation forked when it ran out of context.
- Subagents: **0.7%** of all tool calls, and nearly all of them reading, never building.
- **One** worktree in eight weeks.
- 38 of 43 branches had `base date == tip date`. One branch, one day, merged, next.

And the thread had a shape that repeated 5–15 times *inside a single session*:

```
you → orient → decide → plan → [build ⟳ verify] → show → record → you
```

Two things stood out. The first: the loop is serialized around the human's review, and that
is not a bottleneck to remove — it is the quality mechanism. The second: the process left
more traces than the product did. The task-artifact directory was the most-touched path in
the repo, ahead of the application code.

That workflow was real, repeatable, and entirely implicit — living in habit, in a global
instructions file, and in the shape of a directory. **This repo is the attempt to make it
explicit, so it can be inspected, versioned, and improved.**

---

## What this is

A small tool for defining a thread of work as data, running it, and watching it happen.

The bet: if the workflow is a file, you can argue with it. You can diff it. You can notice
that a gate never fires, or that a step always fails on the first try, or that the critique
round found nothing useful the last six times. None of that is possible when the workflow
lives in your head.

## The one claim

**Control flow lives outside the agent.**

Every other tool in this space puts the workflow *inside* the model's context — the plan is in
the prompt, and a gate is an instruction asking the agent to stop and wait. That works, right
up until the instruction drifts out of attention, or the agent decides it knows better, or the
process dies.

Here, a step is a headless one-shot invocation that runs and exits. `claude -p`, `codex exec`,
`npm test` — same shape, and the runner does not care which. When a gate is reached there is
no agent running at all: the process writes `awaiting` to the journal and exits. Stopping is
not a behaviour the model has to comply with. It is the absence of a running process.

Two things fall out of that, both of which the design was otherwise going to have to work for:

- **Agent-agnostic for free.** An adapter turned out not to be a thing that needed writing —
  a provider is one line of config naming a command. The only real requirement is that an agent
  supports headless one-shot invocation; anything interactive-only cannot be a step, and that is
  the actual compatibility boundary.
- **The context wall stops being a problem.** Each step starts fresh; continuity lives in the
  journal and in files on disk, not in a conversation that grows until it dies.

See [docs/prior-art.md](docs/prior-art.md) for what was checked and what is genuinely missing
from it.

---

## Principles

**Only a step stops the thread.** This started as "gates are a separate concept", and the
runner disagreed: a gate was only ever a step whose output is a decision, so `ask:` became one
of the three things a step can do. Four nouns collapsed to one, and the format got smaller
rather than larger.

**The human checkpoint is a first-class step, not an interruption.** Blocking on review is
the point. The runner's job is to make stopping cheap and resuming free — not to route around
the human.

**The journal is the truth.** Not runner memory, not viewer state. Every question — what
happened, where is it stuck, what did step 4 actually output — is answered by reading an
append-only file.

**Parallel where it cannot skip a gate.** Exploration and critique and verification fan out
naturally: many readers, one conclusion. Building does not. Parallel builders produce work
that no gate ever saw.

**A run must survive the context wall.** Long threads always lose their context eventually —
unless no thread is long. One-shot steps mean the wall is rarely reached at all: continuity
lives in the journal and in files on disk, so a step that is genuinely too big is a step that
wants splitting, not a bigger window.

**Descriptive before enforcing.** A workflow file that documents how work actually flows is
already useful. Making it *bite* — blocking commits, failing runs — is a later, separate
decision.

---

## What this is not

- **Not a CI system.** CI runs on a machine's schedule against a fixed pipeline. This runs on
  a human's schedule and expects to stop and wait for them.
- **Not an orchestration framework.** No DAG solver, no distributed scheduling, no cluster.
  A thread of work, mostly in order, with a few places that fan out.
- **Not agent-specific.** A step invokes *something*, headlessly, once. That something is an
  adapter concern — `claude -p`, `codex exec`, or `bash`. The format should never learn the
  name of a model. The corollary: an agent that only works as an interactive session cannot
  be a step.
- **Not a prompt library.** Steps say what to do and what counts as done. They are not a place
  to hide prompt engineering.
- **Not a replacement for judgment.** The workflow encodes the *shape* of good work. It does
  not know whether this particular piece of work is any good — that is what the gates ask a
  human, or another agent, to decide.

---

## How we will know it worked

- A workflow file that someone edits *because they learned something*, rather than writing once
  and forgetting.
- A run that gets interrupted, resumed a day later, and finishes without anyone re-explaining
  anything.
- Being able to answer "why did this take four days?" by reading a journal instead of
  reconstructing it from memory.
