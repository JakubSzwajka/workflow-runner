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
{"ts":"2026-07-26T14:32:01Z","seq":1,"run":"2026-07-26-1432-feature","type":"run.started","workflow":"feature","path":"full"}
{"ts":"2026-07-26T14:32:01Z","seq":2,"run":"2026-07-26-1432-feature","type":"step.started","step":"orient","attempt":1}
{"ts":"2026-07-26T14:35:40Z","seq":3,"run":"2026-07-26-1432-feature","type":"step.finished","step":"orient","attempt":1,"produced":["steps/orient/1/notes.md"],"ms":219000}
{"ts":"2026-07-26T14:35:41Z","seq":4,"run":"2026-07-26-1432-feature","type":"step.started","step":"plan","attempt":1,"inputs":["steps/orient/1/notes.md"]}
{"ts":"2026-07-26T14:48:12Z","seq":5,"run":"2026-07-26-1432-feature","type":"step.finished","step":"plan","attempt":1,"produced":["steps/plan/1/spec.md","steps/plan/1/tasks.md"],"ms":751000}
{"ts":"2026-07-26T14:48:14Z","seq":6,"run":"2026-07-26-1432-feature","type":"gate.checked","gate":"critique","result":"fail","reason":"3 blocking problems in the plan"}
{"ts":"2026-07-26T14:48:14Z","seq":7,"run":"2026-07-26-1432-feature","type":"step.started","step":"plan","attempt":2}
{"ts":"2026-07-26T15:02:33Z","seq":8,"run":"2026-07-26-1432-feature","type":"gate.checked","gate":"critique","result":"pass"}
{"ts":"2026-07-26T15:40:10Z","seq":10,"run":"2026-07-26-1432-feature","type":"gate.checked","gate":"human_approval","result":"awaiting"}
{"ts":"2026-07-26T15:40:10Z","seq":11,"run":"2026-07-26-1432-feature","type":"run.paused","awaiting":"human_approval"}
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
| `run.started` | `workflow`, `path`, `cwd` | a run begins |
| `run.paused` | `awaiting` | a blocking gate or an exhausted retry budget stops the run |
| `run.resumed` | `replayed` (count of cached steps) | `wf resume` picks it back up |
| `run.finished` | `result`: `completed` \| `halted` | last step done, or gave up |
| `step.started` | `step`, `attempt`, `inputs` | a step is dispatched to an adapter |
| `step.finished` | `step`, `attempt`, `produced`, `ms` | the step's `done_when` is satisfied |
| `step.failed` | `step`, `attempt`, `error` | the step crashed or timed out |
| `gate.checked` | `gate`, `result`: `pass`\|`fail`\|`awaiting`, `reason` | a gate was evaluated |
| `note` | `text`, `source` | a human or agent annotated the run |

New event types are additive — a reader that doesn't recognize a `type` skips the line. That's
the main thing the flat shape buys.

Paths in `inputs` and `produced` are **relative to the run directory**. A run directory stays
movable and readable on its own.

---

## The run directory

```
.wf/runs/2026-07-26-1432-feature/
├── run.jsonl              the journal — the truth
├── handoff.md             written before the context wall, not after
└── steps/
    ├── orient/
    │   └── 1/
    │       ├── prompt.md     exactly what the adapter was given
    │       ├── output.md     exactly what came back
    │       └── notes.md      what `produce:` named
    └── plan/
        ├── 1/                first attempt — kept, not overwritten
        └── 2/                after critique failed
```

Attempts are always numbered directories, even when there's only one. Nothing is ever
overwritten — a failed attempt is evidence, and the second-most useful thing to read after a
run goes wrong. (A step gets a second attempt when its gate sends the thread back to it.)

`prompt.md` is there so you can answer "why did it do that?" without guessing.

---

## What a step receives

A step gets its own `do` / `produce` / `done_when`, plus **paths** to what earlier steps
produced. Not their contents.

```json
{"type":"step.started","step":"plan","attempt":1,"inputs":["steps/orient/1/notes.md"]}
```

The step reads what it decides it needs. This is the slowest option to hit the context wall —
which matters, because surviving that wall is half the reason this tool exists — and it keeps
steps honest about their dependencies: if a step never opens `notes.md`, it didn't need it.

This only starts to matter with the agent adapter; a shell step ignores it. Worth writing down
now because the `inputs` field has to exist in the journal either way.

---

## Resume replays, it does not re-run

`wf resume` reads the journal forward and rebuilds state:

- every `step.finished` → that step is **cached**; its `produced` paths are handed on as-is
- the first step with no `step.finished` → that's where execution restarts
- a trailing `run.paused` → whatever it was `awaiting` is asked again

Edit step 4 and rerun: steps 1–3 are free. This is what makes iterating on a workflow
bearable rather than expensive.

**Caveat, stated plainly:** replay trusts the journal. If you edit step 2's definition and
resume, step 2 stays cached with its old output. Invalidation-on-definition-change is a real
problem and is [deliberately unsolved](open-questions.md) for now — `wf run` from scratch is
the escape hatch.

---

## Reading a run without the viewer

```bash
# where is it stuck?
tail -1 .wf/runs/*/run.jsonl

# which steps actually ran, and how long did each take?
jq -r 'select(.type=="step.finished") | "\(.step)\t\(.ms/1000|floor)s"' .wf/runs/*/run.jsonl

# every gate decision, with reasons
jq -r 'select(.type=="gate.answered") | "\(.step)\t\(.result)\t\(.reason // "")"' .wf/runs/*/run.jsonl

# what failed, and how often
jq -r 'select(.type=="step.failed") | .step' .wf/runs/*/run.jsonl | sort | uniq -c
```

If the journal needs the viewer to be legible, the journal is wrong.
