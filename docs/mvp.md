# MVP

**Status: built, and since extended with [agent steps](agents.md).** TypeScript, one runtime
dependency (`yaml`), no build step — see [install.md](install.md).

This document records the *first* scope and why it was cut that way. What runs today is a
superset: `agent:`, `provider:` and `produce:` were added once the shell mechanics held.

The smallest thing that is **not just a shell script**. Two features earn the whole tool, and
both need the journal:

1. **the pause** — stop for a human, exit the process, resume later
2. **the backward jump** — `on_fail` sends the thread back to an earlier step

---

## The format

```yaml
name: demo
steps:
  - id: setup
    run: rm -rf .demo && mkdir -p .demo

  - id: prepare
    run: echo "try" >> .demo/tries

  - id: check
    run: test "$(wc -l < .demo/tries)" -ge 2
    on_fail: prepare          # ← the backward jump

  - id: review
    ask: does that look right?
    on_fail: prepare

  - id: done
    run: echo "shipped"
```

**Gates disappeared as a concept.** A step either `run:`s a command or `ask:`s a human — and an
`ask:` step *is* a human gate. Nothing was lost, because a gate was only ever "a step whose
output is a decision." Four nouns collapsed to one.

| Field | Meaning |
|---|---|
| `id` | how `on_fail` refers to it |
| `run` | a command. Exit 0 continues |
| `ask` | a question. The run pauses and the process exits |
| `on_fail` | id of the step to jump back to |

Steps are an ordered list, not a map — order is the path.

---

## Commands

```bash
wf validate examples/demo.yaml    # parse and check, no execution
wf run examples/demo.yaml         # start a run
wf status                         # where is it stuck
wf resume --pass                  # answer the pending question
wf resume --fail "wrong colour"   # answer it the other way
wf report                         # self-contained HTML
```

`--pass` / `--fail` rather than an interactive prompt: scriptable, works headless, and keeps
"a pause is not a prompt" true. With no arguments, `resume`/`status`/`report` act on the most
recent run.

---

## What it proves

Run `examples/demo.yaml` and you watch all four, in one go:

- **the backward jump** — `check` fails, `prepare` runs again as attempt 2
- **the pause** — the process *exits* at `review`. Not a prompt, not a spinner
- **resume across process death** — `wf resume` in a brand new process picks up mid-run
- **the viewer reads only the journal** — `wf report` never imports the runner

That last one is enforced by `tests/report.test.ts`, which renders HTML from a hand-written
fixture with no runner in the process at all.

---

## What it cuts

`paths`, `done_when`, `handoff`, `parallel`, retries, and — at first — the agent adapter and the
loop ceiling. All additive, which is why `agent:`, `max:` and `--intent` each slotted in later
without changing anything else.

**Cutting the agent adapter from v1 was the right call.** The mechanics got proven with `test`
and `echo`; when `agent:` arrived it was a command built from config, down the same code path.
The suite still makes no API call.

Postponed fields produce a *named* error rather than "unknown field", so they don't creep back
in one workflow at a time:

```
$ wf validate broken.yaml
wf: invalid workflow:
  step `build`: `retries` postponed — a failing step pauses the run
  step `build`: `gate` gates collapsed into steps — use `ask:` on a step of its own
```

---

## The shape of the code

Flat `src/`, one file per job — the current list is the layout table in
[README.md](../README.md#layout). Two properties of that shape were decided here and still
hold: **`report.ts` and `serve.ts` import nothing from the runner**, and `schema.ts` is pure
functions with no I/O.

`replay()` is the only clever part: fold events forward, `step.finished`
advances the cursor, `step.failed` with a `jump_to` rewinds it, a trailing `run.paused` sets
`awaiting`. **`wf run` on a fresh journal and `wf resume` on a half-finished one enter the
identical loop** — resuming isn't a feature, it's what happens when the journal isn't empty.

---

## What's next

Tracked in one place — [open-questions.md](open-questions.md). Restating it here is how two
lists drift apart.

The loop ceiling and cache invalidation that stood here are done: `max:` with a config default
of 3, and a `def` hash on `step.finished` that makes `wf resume` refuse to carry on with a
finished step whose definition has changed. Both were postponed on the grounds that resolving
them later would be additive, and both were — no journal reader needed changing, and a workflow
written before either still runs unedited.

The adapter **abstraction** stayed undesigned, and that turned out right: `agent:` needed a
config lookup and a preamble, not a plugin interface. `shell.ts` still just spawns a process.
