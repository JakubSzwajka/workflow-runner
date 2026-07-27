# workflow-runner

Define a thread of work as YAML. Run it. Watch it.

Status: **MVP works.** Shell steps only — the agent adapter is next.

```bash
npm install
npm run wf -- run examples/demo.yaml     # runs, jumps back on failure, then parks
npm run wf -- resume --pass              # a brand new process picks it up
npm run wf -- report                     # self-contained HTML from the journal
```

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

One noun. A step either **runs a command** or **asks a human**, and `on_fail` lets it jump back.

```yaml
name: demo

steps:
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

Gates started as a separate concept and collapsed into steps once there was a runner to test
the idea against — an `ask:` step *is* a human gate. Four fields: `id`, `run`, `ask`,
`on_fail`.

Fields get added when a workflow actually needs one, not in anticipation. The waiting list is
in [docs/open-questions.md](docs/open-questions.md), and all of it is additive — asking for a
postponed field tells you so by name:

```
$ wf validate broken.yaml
wf: invalid workflow:
  step `build`: `retries` postponed — a failing step pauses the run
```

---

## Layout

| File | Job |
|---|---|
| `src/schema.ts` | parse + validate. Pure functions, no I/O |
| `src/journal.ts` | append, read, and replay events → state |
| `src/shell.ts` | the one adapter |
| `src/run.ts` | the executor loop |
| `src/report.ts` | events → HTML. **Imports nothing from the runner** |
| `src/cli.ts` | argument parsing, five commands |

`replay()` is the only clever part. `wf run` on a fresh journal and `wf resume` on a
half-finished one enter the identical loop — resuming isn't a feature, it's what happens when
the journal isn't empty.

## Commands

```bash
npm run wf -- validate <file.yaml>       parse and check, no execution
npm run wf -- run <file.yaml>            start a run
npm run wf -- status                     where is it stuck
npm run wf -- resume --pass              answer the pending question
npm run wf -- resume --fail "reason"     answer it the other way
npm run wf -- report [--out file.html]   self-contained HTML
```

`resume`, `status` and `report` act on the most recent run when given no argument.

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

## What's next

1. **`claude -p` as the second adapter.** Only then is there enough evidence to know what an
   adapter interface should look like — designing one against a single implementation is
   guesswork, so `shell.ts` stays deliberately un-abstracted.
2. **Cache invalidation.** Edit a step's definition, resume, and the old result is silently
   reused. See [docs/open-questions.md](docs/open-questions.md).

---

## Three things it gets right

1. **A pause is not a prompt.** An `ask:` step writes `awaiting` to the journal and the process
   *exits*. `wf resume` picks it up hours later. A run doesn't die when you close the laptop.
2. **Every attempt gets a directory** — `runs/<id>/steps/<step>/<n>/` with the command and its
   output. Nothing is overwritten, so a failed attempt stays readable as evidence.
3. **Resume replays the journal.** Finished steps aren't re-run; execution restarts at the
   first step the journal doesn't show finishing.

---

## Docs

- [docs/what-is-this.md](docs/what-is-this.md) — **start here.** What it is, and what it makes possible
- [docs/mvp.md](docs/mvp.md) — what got built, and what it deliberately cuts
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
