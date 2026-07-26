# Examples

These are the format's real spec until `docs/format.md` catches up. If a format change is not
reflected here, it did not happen.

| File | Shape | Worth noticing |
|---|---|---|
| [minimal.yaml](minimal.yaml) | 3 steps, 1 gate | the smallest thing that is still a workflow |
| [feature.yaml](feature.yaml) | the full loop | where the thread widens, and where it must not |
| [incident.yaml](incident.yaml) | urgent work | what is *missing* — there is no `decide` step |
| [research.yaml](research.yaml) | answering, not shipping | fans out hard, produces a doc, stops |

## Read them in this order

`minimal` shows the four nouns. `feature` shows them under load. Then `incident` and `research`
are the interesting ones, because they are the same format bent into shapes that are not
software delivery at all — which is the actual test of whether the format is any good.

## What to look for

**Gates carry the judgment.** `explains_everything` in `incident.yaml` is a real question a real
reviewer asks — *does this cause account for every symptom, or only the loudest one?* — not a
status flag. Gates are where a workflow gets opinionated, and it's worth writing them as
questions you'd actually say out loud.

**Where the human gate sits is the whole design.** `feature.yaml` puts it before `record`,
`incident.yaml` puts it last, `research.yaml` puts it first. Each is a claim about where a
checkpoint buys the most: before you commit, after the bleeding stops, before you waste a day
answering the wrong question.

**The missing step is a design statement.** `incident.yaml` has no `decide` step. That is not an
omission — it is the claim that during an outage, stopping the bleed outranks the checkpoint.

**Prefer `run:` over `ask:` where you honestly can.** A command gate costs nothing and never
gets tired. Save the human gates for judgment that genuinely needs a human.

## Not here yet

These examples are v0 only. Loops, retries, parallel fan-out and trigger routing are
[postponed](../docs/open-questions.md) until a real workflow needs them, so you won't find them
in any example — that's deliberate, not an oversight.

