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

**`parallel.never`** appears in three of four examples, always on the step that produces the
thing being reviewed (`build`, `fix`, `synthesize`). Fanning out there means work that no gate
ever saw. Fanning out on reading and critique is free.

**Gates carry the judgment.** `explains_everything` in `incident.yaml` is a real question a real
reviewer asks — *does this cause account for every symptom, or only the loudest one?* — not a
status flag. Gates are where a workflow gets opinionated.

**Steps that skip themselves.** `feature.yaml`'s `decide` has `skip_when: the choice is
conventional`. A step that always fires becomes noise, and a workflow that produces noise gets
ignored.

**The missing step is a design statement.** `incident.yaml` has no `decide`, and moves its human
gate to the end. That is not an omission — it is the claim that during an outage, stopping the
bleed outranks the checkpoint.
