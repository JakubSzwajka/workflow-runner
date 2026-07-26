# Open questions

Deliberately undecided. Add to this rather than resolving something silently in a commit.

---

## 1. The journal event shape

`run.jsonl` is the contract every other piece is built against — the runner writes it, the
viewer reads it, `resume` replays it. Worth pinning down before any code exists.

Needs to answer, at minimum:

- what happened (step started / finished / failed / gate hit / awaiting human)
- which run, which step, which attempt
- where the artifacts landed
- enough to reconstruct state after a crash without re-running anything

**Undecided:** whether events are flat and self-describing (easier to tail with `jq`) or
typed and nested (easier to evolve). Leaning flat.

---

## 2. Where a workflow file lives

Options:

- **`workflow.yaml` at the project root** — obvious, discoverable, one per repo
- **`.workflows/*.yaml`** — several per repo, chosen by name at run time
- **a global library** — shared workflows, referenced by name from any project

Probably starts as the first and grows into the second. The third raises a versioning problem
that is not worth having yet.

---

## 3. Descriptive or enforcing

As written, the format documents how work flows. Making it *bite* is a separate decision:

- **descriptive** — a runner executes it, but nothing outside the runner cares
- **enforcing** — hooks block a commit that skipped a gate

VISION picks descriptive first. The question is whether enforcing is ever worth it, or whether
it just makes people route around the tool.

---

## 4. What a step actually receives

A step spawns an agent. What does that agent know?

- only its own `do` / `produce` / `done_when`?
- plus the outputs of prior steps?
- plus the whole run journal?

Too little and steps repeat work. Too much and the context wall arrives faster — which is the
exact problem this is meant to survive. Likely: prior step outputs by reference (paths), not
inlined content.

---

## 5. Gate authorship

`gates.critique.ask` describes a judgment call. Who makes it?

- another agent, with a pass/fail contract
- a human
- a shell command's exit code

All three are plausible, which suggests gates need a `by:` field. Not adding it until an
example genuinely needs all three.

---

## 6. Loops and repetition

`build: repeat_with: check` says "build then verify, over and over." Undecided:

- what ends the loop — a count, a condition, an agent's judgment, a human?
- is each iteration a separate journal entry and directory? (probably yes)
- can a loop's iterations run in parallel? (probably never — it is `build`)

---

## 7. Failure

Nothing in the format says what happens when a step *errors* as opposed to a gate *failing*.
Those are different: a gate failing is a normal outcome the workflow anticipated; a step
erroring is not.

Options: retry with a budget, halt and await human, or route to a named recovery step.

---

## 8. The viewer, eventually

TUI first because tailing a journal is trivial. The open question is what the *second* viewer
is for — watching a live run, or reading a finished one? Those want different layouts, and
pretending one view serves both is how it ends up serving neither.
