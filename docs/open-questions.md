# Open questions

Deliberately undecided. Add to this rather than resolving something silently in a commit.

**The test for postponing:** a decision is safe to defer if resolving it later is *additive*
rather than breaking. Everything below passes that test — except one, noted as such.

---

## Postponed until something needs them

These were designed, then cut back out of v0. The designs are in git history if they turn out
to be right; the point of cutting was that none of them are needed to run anything yet.

| Question | Why it can wait |
|---|---|
| `on:` — trigger → path routing | `--path` covers one caller. Additive |
| `skip_when:` on steps | needs a step that's actually noise often enough to matter |
| `repeat_with:` / `max:` — loops | until a real loop runs, the ceiling is a guess |
| `retries:` on steps | needs a step that actually flakes |
| `by:` on gates | two gate kinds infer fine from `run:` vs `ask:`. A third (agent) needs the field |
| `rounds:` on gates | needs a gate that wants more than one attempt |
| `parallel:` | nothing runs in parallel until build-order step 3+ |
| Where workflow files conventionally live | `wf run ./path.yaml` needs no convention |
| Enforcement (hooks that block a commit) | needs evidence the tool is worth routing around |
| Cross-project workflow sharing | not until the format has stopped moving |
| What the second viewer is for | build-order step 5. Guessing about a journal nobody has used |

---

## Genuinely open

### A. Cache invalidation on definition change

`wf resume` replays the journal and treats every finished step as cached. Edit **step 2's
definition** and resume, and step 2 stays cached with output from the old definition. The run
is now lying.

Options: hash the step definition into `step.finished` and invalidate downstream on change;
or `wf resume --from <step>`; or nothing, with `wf run` from scratch as the escape hatch.

Leaning toward hashing, but it needs a rule for what counts as a meaningful change — does
fixing a typo in `do:` really invalidate the run? Not worth solving before the runner exists.

### B. Step errors

An error is not a gate failing. A gate failing is an outcome the workflow anticipated;
a crash or timeout isn't.

v0 does the simplest thing: write `step.failed`, then `run.paused` with `awaiting: error`, and
exit. Same pause mechanism as a human gate, nothing lost, `wf resume` picks it up. Whether
that wants a retry budget or a named recovery step is a question for after something has
actually failed in anger.

---

## Settled

| Question | Decision | Where |
|---|---|---|
| Journal event shape | Flat, self-describing. One JSON object per line | [journal.md](journal.md#shape-flat-and-self-describing) |
| What a step receives | Own fields + **paths** to prior outputs, not their contents | [journal.md](journal.md#what-a-step-receives) |
| Descriptive or enforcing | Descriptive — enforcement postponed above | [VISION.md](../VISION.md) |

**The one that isn't additive** is the journal shape: switching flat → nested later would break
every reader. It's settled early on purpose, and flat is also the least clever option, so the
early commitment costs little. It hardens for real the moment a viewer exists.
