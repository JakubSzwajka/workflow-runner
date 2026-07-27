# The journal

Every run appends to one file. That file **is** the run — the runner holds no state in memory
that isn't written down first.

This is the contract the whole tool is built against: the runner writes it, the viewer reads
it, `resume` replays it, `status` reads its last line.

---

## Shape: flat and self-describing

One JSON object per line. Every event carries its own context at the top level — no nesting,
no payload envelope.

```jsonl
{"ts":"2026-07-26T14:32:01Z","seq":1,"run":"2026-07-26-1432-feature","type":"run.started","workflow":"feature","intent":"per-tenant rate limiting, 429 above the ceiling"}
{"ts":"2026-07-26T14:32:01Z","seq":2,"run":"2026-07-26-1432-feature","type":"step.started","step":"orient","attempt":1,"kind":"agent"}
{"ts":"2026-07-26T14:35:40Z","seq":3,"run":"2026-07-26-1432-feature","type":"step.finished","step":"orient","attempt":1,"ms":219000,"output":"steps/orient/1","def":"9f1c2ab77d40","produced":["steps/orient/1/notes.md"]}
{"ts":"2026-07-26T14:35:41Z","seq":4,"run":"2026-07-26-1432-feature","type":"step.started","step":"plan","attempt":1,"kind":"agent"}
{"ts":"2026-07-26T14:48:12Z","seq":5,"run":"2026-07-26-1432-feature","type":"step.finished","step":"plan","attempt":1,"ms":751000,"output":"steps/plan/1","def":"3d0e5b19aa82","produced":["steps/plan/1/spec.md"]}
{"ts":"2026-07-26T14:48:14Z","seq":6,"run":"2026-07-26-1432-feature","type":"step.failed","step":"critique","attempt":1,"code":1,"output":"steps/critique/1","jump_to":"plan"}
{"ts":"2026-07-26T14:48:14Z","seq":7,"run":"2026-07-26-1432-feature","type":"step.started","step":"plan","attempt":2,"kind":"agent"}
{"ts":"2026-07-26T15:40:10Z","seq":10,"run":"2026-07-26-1432-feature","type":"gate.awaiting","step":"approve-plan","ask":"is this the right change?"}
{"ts":"2026-07-26T15:40:10Z","seq":11,"run":"2026-07-26-1432-feature","type":"run.paused","awaiting":"approve-plan"}
```

**Why flat.** You can read a run with your eyes and query it with `jq` one-liners. Adding a
field never breaks an existing reader. The cost — no strict per-type schema — is real but
small at this size, and a validator can be bolted on later without changing the format.

Rejected: a `{type, meta, payload}` envelope (needs a parser to read by eye), and a derived
`state.json` snapshot alongside the log (two things that can disagree, and the snapshot is the
one that silently rots).

---

## Every event has

| Field | Meaning |
|---|---|
| `ts` | ISO 8601, UTC |
| `seq` | monotonic within the run — ordering that survives equal timestamps |
| `run` | run id, same as the directory name |
| `type` | dotted event name from the table below |

Everything else is type-specific and lives at the top level.

---

## Event types

| Type | Fields | Written when |
|---|---|---|
| `run.started` | `workflow`, `intent` | a run begins |
| `run.paused` | `awaiting`: a step id \| `error` | a human gate, a failure, or a ceiling stops the run |
| `run.resumed` | — | `wf resume` picks it back up |
| `run.rewound` | `to`, `reason` | `wf resume --from <step>` sends the thread back |
| `run.finished` | `result`: `completed` \| `halted` | last step done, or gave up |
| `step.started` | `step`, `attempt`, `kind` | a step is dispatched |
| `step.finished` | `step`, `attempt`, `ms`, `output`, `produced`, `def`, `verdict` | it exited 0, its `produce:` files exist and are non-empty, and an `agent:` step answered `PASS` |
| `step.failed` | `step`, `attempt`, `code`, `missing`, `verdict`, `jump_to`, `error` | any one of those three not holding |
| `gate.awaiting` | `step`, `ask` | an `ask:` step is reached |
| `gate.answered` | `step`, `result`: `pass`\|`fail`, `reason`, `jump_to`, `def` | `wf resume --pass` / `--fail` |
| `loop.ceiling` | `step`, `attempts`, `max` | a loop ran out of attempts. Always followed by `run.paused` |
| `note` | `text`, `source` | a human or the CLI annotated the run |

Two fields carry more weight than their size suggests:

- **`intent`** on `run.started` is what a run was asked to do. It lives here because `wf resume`
  runs in a new process holding only the journal and the workflow file — an intent kept anywhere
  else would be gone the moment the run parks.
- **`def`** on `step.finished` is a hash of what the step was when it ran, so a later process can
  notice that the workflow file has changed underneath a cached result.
- **`verdict`** is an `agent:` step's own answer — `PASS`, `BLOCK`, or `none` for a step that
  didn't answer at all. It is here because the exit code cannot carry it: a model that finds a
  blocking problem still exits 0, since the CLI ran fine. The *reason* stays in `verdict.txt`
  next to the step's output, because the journal is one flat line per event and a reason is
  prose. See [agents.md](agents.md#how-an-agent-step-passes-or-fails).

New event types are additive — a reader that doesn't recognize a `type` skips the line. That's
the main thing the flat shape buys.

Paths in `output` and `produced` are **relative to the run directory**. A run directory stays
movable and readable on its own.

---

## The run directory

```
.wf/runs/2026-07-26-1432-feature/
├── run.jsonl              the journal — the truth
├── workflow.json          which file this run came from
└── steps/
    ├── orient/
    │   └── 1/
    │       ├── prompt.txt    exactly what the provider was given
    │       ├── command.txt   exactly what was executed
    │       ├── output.txt    exactly what came back
    │       └── notes.md      what `produce:` named
    └── plan/
        ├── 1/                first attempt — kept, not overwritten
        └── 2/                after critique failed
```

Attempts are always numbered directories, even when there's only one. Nothing is ever
overwritten — a failed attempt is evidence, and the second-most useful thing to read after a
run goes wrong. (A step gets a second attempt when something sends the thread back to it.)

`prompt.txt` is there so you can answer "why did it do that?" without guessing.

---

## What a step receives

A step gets its own fields, the run's intent, and **paths** to what earlier steps produced —
not their contents. Paths travel through the environment (`WF_PREV_DIRS`, `WF_STEP_DIR`,
`WF_INTENT`; see [agents.md](agents.md)) rather than through the journal, because a step needs
absolute paths and the journal deliberately stores relative ones.

The step reads what it decides it needs. This is the slowest option to hit the context wall —
which matters, because surviving that wall is half the reason this tool exists — and it keeps
steps honest about their dependencies: if a step never opens `notes.md`, it didn't need it.

This matters most for `agent:` steps; a shell step is free to ignore all of it.

---

## Resume replays, it does not re-run

`wf resume` reads the journal forward and rebuilds state:

- every `step.finished` → that step is **cached**; its `produced` paths are handed on as-is
- the first step with no `step.finished` → that's where execution restarts
- a trailing `run.paused` → whatever it was `awaiting` is asked again

Edit step 4 and rerun: steps 1–3 are free. This is what makes iterating on a workflow
bearable rather than expensive.

**Replay trusts the journal — so the journal records what it is trusting.** Each
`step.finished` carries a `def` hash of the step's definition. Resume compares it against the
workflow file on disk, and a finished step that no longer matches stops the run by name:

```
$ wf resume
wf: `orient` has changed since it ran

      redo it:   wf resume --from orient
      keep it:   wf resume --ignore-changes
```

`--from` appends a `run.rewound` event, which is the same backward move `on_fail` makes — asked
for rather than caused. Everything before the target stays cached; the target and everything
after it run again as new attempts, in new directories, with the old ones still on disk.

The hash covers what the step *does* — `run`, `agent`, `provider`, `ask`, `produce`. Editing
`on_fail` or `max` changes the shape of the workflow around a step, not the work it already
did, so it invalidates nothing. Journals written before `def` existed are never judged: a
missing hash is silence, not a false alarm.

---

## Reading a run without the viewer

```bash
# where is it stuck?
tail -1 .wf/runs/*/run.jsonl

# which steps actually ran, and how long did each take?
jq -r 'select(.type=="step.finished") | "\(.step)\t\(.ms/1000|floor)s"' .wf/runs/*/run.jsonl

# every gate decision, with reasons
jq -r 'select(.type=="gate.answered") | "\(.step)\t\(.result)\t\(.reason // "")"' .wf/runs/*/run.jsonl

# what was each run for?
jq -r 'select(.type=="run.started") | "\(.run)\t\(.intent // "—")"' .wf/runs/*/run.jsonl

# what failed, and how often
jq -r 'select(.type=="step.failed") | .step' .wf/runs/*/run.jsonl | sort | uniq -c
```

If the journal needs the viewer to be legible, the journal is wrong.
