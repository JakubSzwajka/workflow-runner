---
name: workflow-runner
description: Author and run `wf` workflows — YAML files where each step runs a shell command or asks a human, the run pauses by exiting the process, and `wf resume` picks it up later from an append-only journal. Use when the user wants a repeatable multi-step process with real checkpoints (release, migration, deploy, incident runbook, review loop), wants a process that can stop overnight and continue, asks to "make this a workflow", mentions `wf`/workflow-runner/`run.jsonl`, or when a long procedure keeps getting done half-right from memory. Not for one-off scripts, parallel work, or anything needing a DAG.
---

# Authoring `wf` workflows

`wf` runs a YAML file of steps. Each step either **runs a command** or **asks a human**. When it
hits a question, the process **exits** — and `wf resume` continues it hours or days later from
the journal.

Repo: `~/DEV/priv/workflow-runner`. Full docs: `docs/what-is-this.md`.

## When this is the right tool

**Good fit** — a process with more than three steps where at least one point genuinely needs a
human to look before continuing, and where being interrupted is normal.

**Bad fit** — say so and suggest a plain script instead:

- one-off, no checkpoints → a shell script
- needs parallelism, a DAG, or scheduling → not supported, and not soon
- every step is automatic with no human judgment anywhere → that's CI

Only reach for a workflow if the *stopping* matters. If nothing ever stops, the journal is the
only thing you're gaining, and that's usually not enough.

## The format

Four fields. That's all there is.

```yaml
name: release

steps:
  - id: build
    run: npm run build

  - id: test
    run: npm test
    on_fail: build          # ← backward jump

  - id: review
    ask: does the changelog read right?
    on_fail: build

  - id: publish
    run: npm publish
```

| Field | Meaning |
|---|---|
| `id` | unique; how `on_fail` refers to it |
| `run` | shell command. Exit 0 continues, non-zero fails |
| `ask` | a question for a human. The run pauses and the **process exits** |
| `on_fail` | id of an **earlier** step to jump back to |

A step has `run` **or** `ask`, never both. Steps are an ordered list — order is the flow.

## Commands

```bash
wf validate <file.yaml>       # parse and check, no execution
wf run <file.yaml>            # start
wf status                     # where is it stuck
wf resume --pass              # answer the pending question, continue
wf resume --fail "reason"     # answer it the other way → follows on_fail
wf resume                     # after an error: retries the failed step
wf report                     # self-contained HTML
```

`status`, `resume` and `report` act on the most recent run **in the current directory** when
given no argument. Runs land in `./runs/` where you invoke it — add that to `.gitignore`.

Always `wf validate` a workflow you just wrote before running it.

## How to design one

**Start from where you'd want to stop.** Write the `ask:` steps first, then fill in the
commands between them. A workflow is mostly defined by its checkpoints; the commands are the
easy part.

**One command per step.** `run: npm run build && npm test` gives you one line in the report and
one exit code. Two steps give you two durations, two outputs, and the ability to jump back to
just one of them.

**`on_fail` must point backwards.** Pointing at a later step skips work silently. The validator
catches self-reference but not "later", so check it yourself — the useful mental model is a
loop: `test` fails → back to `build` → forward through `test` again.

**Prefer `run:` over `ask:` wherever a command can decide.** A command gate costs nothing and
never gets tired. `ask:` is for judgment only a human has: does this read right, is this the
correct customer, does the layout look broken.

**Phrase `ask:` as a real question.** It's what you'll see days later with no context. "does the
migration output look sane — check row counts against the pre-flight" beats "review".

**Name steps as things, not stages.** `check-row-counts` tells you what failed. `step3` doesn't.

**A step without `on_fail` that fails will pause the whole run.** That's often correct — it
means "a human must look at this." Use `on_fail` when a retry could plausibly fix it.

## Patterns worth copying

**Verify-then-commit** — the human sees the result before it's irreversible. The single most
useful shape:

```yaml
steps:
  - id: migrate-dry-run
    run: ./migrate.sh --dry-run
  - id: inspect
    ask: do the row counts match the pre-flight numbers?
  - id: migrate
    run: ./migrate.sh --commit
```

The safety property: `inspect` has **no `on_fail`**, so answering `wf resume --fail "counts are
off"` halts the run outright. The destructive step never executes. Leave `on_fail` off any gate
that guards something irreversible — a jump back would mean "try again", which is not what you
want in front of a migration.

**Retry loop** — `check` decides, `fix` gets another go:

```yaml
steps:
  - id: fix
    run: ./repair.sh
  - id: check
    run: ./verify.sh
    on_fail: fix
```

**Reject sends you back** — `--fail` follows `on_fail`, so a "no" re-enters the loop:

```yaml
  - id: review
    ask: does the generated copy sound like us?
    on_fail: regenerate
```

**Record as you go** — write the artifact during the run, not at the end, because incident
threads get interrupted:

```yaml
  - id: note-findings
    run: $EDITOR incident.md
```

## Gotchas

- **`run:` executes from the directory you invoked `wf` in**, not from the workflow file's
  directory. Use paths relative to the project root.
- **The workflow file is re-read on every resume.** Editing a step that hasn't finished works.
  Editing one that *already finished* does nothing — it stays done. Start a fresh run instead.
- **`ask:` cannot be combined with `run:`.** A question that follows a command is two steps.
- **Steps are sequential.** No parallelism, at all.
- **Postponed fields error by name.** `retries`, `gate`, `produce`, `done_when`, `do` and others
  are recognised and rejected with an explanation, so don't work around them — they're
  deliberately absent.

## Reading a finished run

The journal is the truth. `runs/<id>/run.jsonl`, one JSON object per line:

```bash
# where is it stuck?
tail -1 runs/*/run.jsonl

# what ran, and how long did each take?
jq -r 'select(.type=="step.finished") | "\(.step)\t\(.ms)ms"' runs/*/run.jsonl

# every human decision, with reasons
jq -r 'select(.type=="gate.answered") | "\(.step)\t\(.result)\t\(.reason // "")"' runs/*/run.jsonl

# how long did it sit waiting for a human?
jq -r 'select(.type=="run.paused" or .type=="gate.answered") | "\(.ts) \(.type)"' runs/*/run.jsonl
```

Each attempt keeps its own directory — `runs/<id>/steps/<step>/<n>/` with `command.txt` and
`output.txt`. Nothing is overwritten, so a failed attempt stays readable next to the one that
worked.

`wf report` renders all of it as a single self-contained HTML file.

## Writing one for a user

1. Ask what the process is and **where they'd want to stop and look**. If they can't name a
   stopping point, question whether this needs a workflow.
2. Draft the YAML, checkpoints first.
3. `wf validate` it.
4. Dry-run it if the commands are safe — or stub them with `echo` and run it once to prove the
   flow before wiring in anything destructive. This is worth doing whenever a step is
   irreversible.
5. Show the report.

Keep it short. A workflow with fifteen steps is usually three workflows, or one script with two
checkpoints.
