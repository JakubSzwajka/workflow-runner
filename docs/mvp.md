# MVP

The smallest thing that is **not just a shell script**.

Two features earn the whole tool, and both need the journal:

1. **the pause** — stop for a human, exit the process, resume later
2. **the backward jump** — `on_fail` sends the thread back to an earlier step

Everything else in [format.md](format.md) is postponed.

---

## The format, at MVP

```yaml
name: minimal
steps:
  - id: build
    run: npm run build

  - id: test
    run: npm test
    on_fail: build          # ← the backward jump

  - id: review
    ask: does this look right?

  - id: commit
    run: git commit -am "ship"
```

**Gates disappear as a concept.** A step either `run:`s a command or `ask:`s a human — and an
`ask:` step *is* a human gate. Nothing is lost, because a gate was only ever "a step whose
output is a decision." Four nouns collapse to one.

| Field | Meaning |
|---|---|
| `id` | how `on_fail` refers to it |
| `run` | a command. Exit 0 continues |
| `ask` | a question. The run pauses and exits |
| `on_fail` | id of the step to jump back to |

Steps are an ordered list, not a map — order is the path, and `paths:` is postponed.

---

## Commands

```
wf run <file>              start a run
wf resume [run]            continue after a pause
wf resume --pass           answer the pending ask
wf resume --fail "reason"  answer it the other way
wf report [run]            write a self-contained HTML file
```

`--pass` / `--fail` rather than an interactive prompt: scriptable, works headless, and keeps
"a pause is not a prompt" true.

---

## What it proves

- **journal-as-truth** — nothing lives only in memory
- **pause and resume across process death** — the thing Goose cannot do
  ([prior-art.md](prior-art.md))
- **the viewer reads only the journal** — `report` never touches the runner
- **backward jumps** — the thing that makes it a workflow rather than `make`

## What it cuts

`paths`, `produce`, `done_when`, `handoff`, `parallel`, loops with ceilings, retries, and the
agent adapter. All additive.

**Including the agent adapter.** MVP runs shell commands only. That is not a limitation to
apologise for: if the mechanics work with `npm test` and `echo`, they work with `claude -p`,
and every test runs in milliseconds without an API call.

---

## Build order

1. **`wf validate`** — parse, resolve ids, reject an `on_fail` pointing at nothing. No
   execution. Pure functions over a parsed file.
2. **`wf run` + journal** — sequential shell steps, append events, exit on `ask:`.
3. **`wf resume`** — replay the journal, skip finished steps, continue.
4. **`wf report`** — HTML from a journal file, with the runner nowhere in the process.
5. **Second adapter (`claude -p`)** — only now, when there is something to plug into.

Steps 1–3 are where the design either holds or doesn't.

---

## The trap

`wf report` must read **only** the journal. The temptation is to have `run` emit HTML directly,
since it already holds the state — a day faster, and it quietly kills the property the whole
design rests on.

Worth an explicit test: generate a report from a journal file with no runner in the process.

---

## Deliberately not designed yet

The adapter **abstraction**. MVP has one adapter (shell); the second is `claude -p`. An
interface designed against one implementation is guesswork. Write the second one concretely,
then extract whatever is actually shared.
