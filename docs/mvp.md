# MVP

**Status: built.** ~1,200 lines of TypeScript including tests, one runtime dependency
(`yaml`), 28 tests, no build step — see [install.md](install.md).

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

`paths`, `produce`, `done_when`, `handoff`, `parallel`, loops with ceilings, retries, and the
agent adapter. All additive.

**Including the agent adapter.** MVP runs shell commands only. That isn't a limitation to
apologise for: if the mechanics work with `test` and `echo`, they work with `claude -p`, and
the whole suite runs in 250ms without an API call.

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

```
src/schema.ts    parse + validate. Pure functions, no I/O
src/journal.ts   append, read, and replay events → State
src/shell.ts     the one adapter
src/run.ts       the executor loop
src/report.ts    events → HTML. Imports nothing from the runner
src/cli.ts       argument parsing, five commands
```

`replay()` is the only clever part, and it's ~50 lines: fold events forward, `step.finished`
advances the cursor, `step.failed` with a `jump_to` rewinds it, a trailing `run.paused` sets
`awaiting`. **`wf run` on a fresh journal and `wf resume` on a half-finished one enter the
identical loop** — resuming isn't a feature, it's what happens when the journal isn't empty.

---

## What's next

1. **`claude -p` as the second adapter.** Only now does `shell.ts` become `adapters/`, and only
   now is there enough evidence to know what the interface should be.
2. **Cache invalidation** — see [open-questions.md](open-questions.md). Editing a step
   definition and resuming silently reuses the old result.
3. **`handoff.md`** — inert until steps are agents.

The adapter **abstraction** stays undesigned on purpose. One implementation is not enough
evidence to draw a seam.
