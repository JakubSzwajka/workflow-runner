---
name: workflow-runner
description: Author and run `wf` workflows — YAML files where each step runs a shell command, prompts an agent (claude/codex, headless and one-shot), or asks a human; the run pauses by exiting the process and `wf resume` picks it up later from an append-only journal. Use when the user wants a repeatable multi-step process with real checkpoints (release, migration, deploy, incident runbook), wants agent work with gates that hold rather than gates the model can talk itself past, wants a plan→critique→approve loop, wants a process that can stop overnight and continue, asks to "make this a workflow", or mentions `wf`/workflow-runner/`run.jsonl`. Not for one-off scripts, parallel work, or anything needing a DAG.
---

# Authoring `wf` workflows

`wf` runs a YAML file of steps. Each step **runs a command**, **prompts an agent**, or **asks a
human**. When it
hits a question, the process **exits** — and `wf resume` continues it hours or days later from
the journal.

Repo: `~/DEV/priv/workflow-runner`. Full docs: `docs/what-is-this.md`.

## When this is the right tool

**Good fit** — a process with more than three steps where at least one point genuinely needs a
human to look before continuing, and where being interrupted is normal. Also: any agent work
where a checkpoint has to actually hold, since the gate lives in the runner rather than in a
prompt the model can drift past.

**Bad fit** — say so and suggest a plain script instead:

- one-off, no checkpoints → a shell script
- needs parallelism, a DAG, or scheduling → not supported, and not soon
- every step is automatic with no human judgment anywhere → that's CI

Only reach for a workflow if the *stopping* matters. If nothing ever stops, the journal is the
only thing you're gaining, and that's usually not enough.

## The format

A step does exactly one of three things: runs a command, prompts an agent, or asks a human.

```yaml
name: release
intent: what to release, in a sentence     # optional; declaring it requires --intent

steps:
  - id: build
    run: npm run build

  - id: test
    run: npm test
    on_fail: build          # ← backward jump
    max: 3                  # ← ceiling on that loop

  - id: notes
    agent: draft the release notes from the commits since the last tag
    produce: NOTES.md       # must exist afterwards, or the step failed

  - id: review
    ask: do the release notes read right?
    on_fail: notes

  - id: publish
    run: npm publish
```

| Field | Meaning |
|---|---|
| `id` | unique; how `on_fail` refers to it |
| `run` | shell command. Exit 0 continues, non-zero fails |
| `agent` | a prompt. Runs headlessly through a provider |
| `provider` | which agent CLI runs it — defaults to config's `default_provider` |
| `ask` | a question for a human. The run pauses and the **process exits** |
| `produce` | file(s) the step must leave in its own directory. Not valid on `ask:` |
| `on_fail` | id of an **earlier** step to jump back to |
| `max` | attempts this step gets before the run parks. Defaults to config's `max_attempts` (3) |

On the workflow itself: `name`, and optionally `intent` — a description of what the run needs,
whose presence makes `--intent "…"` required.

One of `run` / `agent` / `ask` per step, never two. Steps are an ordered list — order is the
flow.

## The intent

```bash
wf run release --intent "cut 2.4 — the per-tenant limits and the migration behind them"
```

One sentence, given at the start, that every step is told: `$WF_INTENT` for `run:` steps, named
in the preamble for `agent:` ones. It is what lets one workflow serve many jobs — write steps
that say *what kind of work* to do and let the intent say *which work*.

Declare `intent:` on any workflow whose steps would otherwise have to name a particular ticket,
release or incident. The value is the sentence the user sees when they forget it, so write it
as an instruction: `intent: the change to make, in a sentence`.

## Agent steps

Full detail in `docs/agents.md`. What matters when authoring:

**The canonical shape is agent → agent-critique → human.** This is what the tool is for:

```yaml
- id: draft
  agent: write the migration plan
  produce: plan.md
- id: critique
  agent: find blocking problems
  produce: findings.md
  on_fail: draft
- id: sign-off
  ask: does the plan hold up?
  on_fail: draft
```

**Never route a verdict through an exit code.** An `agent:` step's exit code is whatever the
provider CLI returned — it reports whether the CLI ran, not what the model concluded. The
runner asks every agent step for `PASS` or `BLOCK` in `verdict.txt` and reads that instead; a
step that answers BLOCK, or answers nothing, fails and follows its `on_fail`. You do not write
this into the prompt and you cannot turn it off. Prompts that still say *"exit 1 if any are
blocking"* are describing a mechanism that no longer decides anything.

**Always pair `agent:` with `produce:`.** A model will exit 0 having done nothing, and it will
also answer PASS having done nothing. `produce:` is the independent check: the file must exist
and have something in it, whatever the verdict says.

**Say what to write, not how to fail.** The critique's findings belong in a named file because
that file is what the retried step reads — `wf` hands it over as `$WF_RETRY_ARTIFACTS` and
names it in the prompt. The *reason* travels separately, out of `verdict.txt`, so the redraft
gets the critic's own words rather than "it exited 1".

**A workflow of agents with no `ask:` step has nothing that can stop a confidently wrong
model.** The verdict makes disagreement route correctly; it cannot make an answer true. `wf run`
says so when it starts, and the fix is a human gate placed where a "no" is cheapest.

**Artifacts are files, never values.** Steps pass nothing to each other. An agent writes into
`$WF_STEP_DIR` and reads earlier output from `$WF_PREV_DIRS` (latest attempt per step, oldest
first). Write prompts that say *which file* to produce and *what to look for* in prior ones.

**A parked run tells the human what to read.** `wf status` lists every `produce:` artifact so
far (latest attempt per step) and `wf report` links them. Nothing extra to declare — which is
why `produce:` is worth setting even on steps whose output only a human will read.

**A retried step is told why.** `$WF_RETRY_FROM`, `$WF_RETRY_ARTIFACTS` and `$WF_RETRY_REASON`, plus a
paragraph in the prompt naming the rejecting step and pointing at what it wrote. A human's
`--fail "reason"` reaches the agent verbatim, so reasons are worth writing properly.

**Every agent loop has a ceiling.** A step gets `max:` attempts, falling back to config's
`max_attempts` (3). Hitting it parks the run rather than failing it — read what the attempts
produced, then either raise `max:` and `wf resume`, or start again knowing more. Set `max:`
explicitly on loops you expect to be slow to converge; keep it low on expensive ones.

**Providers** live in `~/.wf/config.yaml`, or `./.wf/config.yaml` for one project — the repo one
shadows the global, same rule as workflows. `claude` and `codex` are built in; `provider:` on a
step overrides the default.

**To try a workflow without spending anything**, point a provider at a script that echoes `$1`
and writes the expected file. The repo's `sandbox/` is exactly that, set up and ready.

## Where things live

```
./.wf/workflows/<name>.yaml    this repo — committed, reviewed, the usual case
./.wf/runs/                    this repo's runs — add `.wf/runs/` to .gitignore
~/.wf/workflows/<name>.yaml    global — available in every repo
```

A repo workflow **shadows** a global one of the same name. Put project-specific things
(`release`, `migrate`, `seed-data`) in the repo; put how-you-work things that don't depend on a
project's tooling (`incident`, `new-project`) in global. A global workflow running `npm test`
breaks the first time it's used in a Python repo.

Running a global workflow still writes its journal into the **current** repo — definitions are
global, runs never are.

## Commands

```bash
wf list                       # what workflows exist here, repo and global
wf validate <name|file>       # parse and check, no execution
wf run <name|file>            # start
wf run <name> --intent "…"    # start it against a particular job
wf status                     # where is it stuck
wf resume --pass              # answer the pending question, continue
wf resume --fail "reason"     # answer it the other way → follows on_fail
wf resume                     # after an error: retries the failed step
wf resume --from <step>       # redo a finished step, and everything after it
wf resume --ignore-changes    # …or keep the old result and carry on
wf report [--out file.html]   # self-contained HTML
wf serve [--port 7777]        # browse every run in this directory
wf serve --stop               # stop the one serving here
```

`status`, `resume` and `report` act on the most recent run **in the current directory**. You
must `cd` to a repo to resume its parked run.

A path still works anywhere a name does, and wins if it exists.

Always `wf validate` a workflow you just wrote before running it.

**When creating the first workflow in a repo:** make `.wf/workflows/`, and add `.wf/runs/` to
`.gitignore` — check it isn't already there first. Definitions get committed; runs don't.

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
  directory. Use paths relative to the project root. This is why a global workflow must not
  assume a project's tooling.
- **The workflow file is re-read on every resume.** Editing a step that hasn't finished just
  works. Editing one that *already finished* makes `wf resume` stop and name it — redo it with
  `wf resume --from <step>`, or keep the old result with `wf resume --ignore-changes`. Changing
  only `on_fail:` or `max:` doesn't count as a change.
- **`ask:` cannot be combined with `run:`.** A question that follows a command is two steps.
- **Steps are sequential.** No parallelism, at all.
- **A `run:` containing `: ` breaks YAML.** `run: echo "FAILED: nope"` fails to parse with a
  confusing "nested mappings" error. Use a block scalar for anything non-trivial:
  ```yaml
  run: >-
    some command && echo "with: a colon"
  ```
- **A step that runs `wf` creates a second run**, and bare `wf resume`/`status` take the *most
  recent* — which will be the inner one. Either name the run explicitly
  (`wf resume <run-id>`) or run the nested workflow from a temp directory.
- **Postponed fields error by name.** `retries`, `gate`, `done_when`, `do`, `repeat_with`,
  `skip_when` and others are recognised and rejected with an explanation, so don't work around
  them — they're deliberately absent.

## Reading a finished run

The journal is the truth. `.wf/runs/<id>/run.jsonl`, one JSON object per line:

```bash
# where is it stuck?
tail -1 .wf/runs/*/run.jsonl

# what ran, and how long did each take?
jq -r 'select(.type=="step.finished") | "\(.step)\t\(.ms)ms"' .wf/runs/*/run.jsonl

# every human decision, with reasons
jq -r 'select(.type=="gate.answered") | "\(.step)\t\(.result)\t\(.reason // "")"' .wf/runs/*/run.jsonl

# how long did it sit waiting for a human?
jq -r 'select(.type=="run.paused" or .type=="gate.answered") | "\(.ts) \(.type)"' .wf/runs/*/run.jsonl

# what was each run for?
jq -r 'select(.type=="run.started") | "\(.run)\t\(.intent // "—")"' .wf/runs/*/run.jsonl

# which loops ran out of attempts?
jq -r 'select(.type=="loop.ceiling") | "\(.step)\t\(.attempts)/\(.max)"' .wf/runs/*/run.jsonl
```

Each attempt keeps its own directory — `.wf/runs/<id>/steps/<step>/<n>/` with `command.txt`,
`output.txt` and, for `agent:` steps, `prompt.txt` — exactly what the model was sent. Nothing is
overwritten, so a failed attempt stays readable next to the one that worked.

`wf report` renders all of it as a single self-contained HTML file.

## Showing a run to a human

`wf serve` is the better answer whenever someone has to *read* a run rather than glance at it —
which is most of the time, because a parked run is waiting on someone to read `plan.md` and
decide.

```bash
wf serve                 # http://127.0.0.1:7777, every run in this directory
wf serve --port 7778     # a second one, or when 7777 is taken
wf serve --stop          # stop the one serving here
```

- **It is read-only, deliberately.** No pass/fail buttons — the page shows the
  `wf resume --pass` to paste. Suggesting a button is suggesting an architecture change.
- **Artifacts open in a drawer**, markdown rendered, next to the timeline that produced them.
  This is what to point someone at when a run parks, rather than a path to `cat`.
- **It cleans up after itself**: one server per directory, and it exits after 30 minutes with
  nobody watching (`--idle 0` to disable). Starting one and forgetting is the expected usage.

Prefer it over `wf report` when the run is live or parked; `wf report` is for the artifact you
send someone or keep — one file, no server, works in ten years.

## Writing one for a user

1. Ask what the process is and **where they'd want to stop and look**. If they can't name a
   stopping point, question whether this needs a workflow.
2. Draft the YAML, checkpoints first, into `workflows/<name>.yaml` (or `~/.wf/workflows/` if
   it's genuinely project-independent).
3. `wf validate <name>` it.
4. Dry-run it if the commands are safe — or stub them with `echo` and run it once to prove the
   flow before wiring in anything destructive. This is worth doing whenever a step is
   irreversible.
5. Show the report.

Keep it short. A workflow with fifteen steps is usually three workflows, or one script with two
checkpoints.
