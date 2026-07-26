# AGENTS.md

Routing map for agents working in this repo. Not memory — durable truth lives in the files
this points at.

## Read first

| If you are... | Read |
|---|---|
| new here | [VISION.md](VISION.md) — why this exists and what it refuses to be |
| touching the format | [examples/](examples/) then [docs/format.md](docs/format.md) |
| touching the runner, viewer, or CLI | [docs/journal.md](docs/journal.md) — the contract all three share |
| about to make a design call | [docs/open-questions.md](docs/open-questions.md) — check *Settled* before reopening |
| looking for the shape of the code | the layout table in [README.md](README.md) |

## State of the repo

Concept stage. Docs only, no code. If you are about to write code, check the build order in
README first — the order is deliberate, and steps 1–2 are the cheap ones to get wrong.

## Layout

```
README.md              what it is, the format at a glance, build order
VISION.md              why it exists, principles, non-goals
AGENTS.md              this file
docs/format.md         the YAML format, field by field
docs/journal.md        run.jsonl event contract, run directory layout, resume semantics
docs/open-questions.md what is settled (with links) and what is deliberately not
examples/              workflow definitions; the format's real spec until docs/format.md catches up
```

Planned code layout (`schema/`, `runner/`, `journal/`, `adapters/`, `viewer/`, `cli/`) is in
README. Do not create those directories until there is something real to put in them.

## Conventions

- **Examples are the spec.** If a format change is not reflected in `examples/`, it did not
  happen. Update them in the same change.
- **The format stays small.** Four nouns: steps, gates, paths, handoff. A new top-level key
  needs a reason in `docs/open-questions.md` first.
- **Prose over schema in docs.** These files are read by humans deciding things, not by a
  validator.
- **No repo-specific detail.** This tool describes workflows in general. Anything that only
  makes sense for one project belongs in that project.

## Hard rules

- Never commit without explicit approval.
- Never push, publish, or create branches unless asked.
- Never delete files without listing the exact paths first.
- Preserve unrecognized changes — assume they belong to someone else.
- Do not add dependencies at concept stage. There is nothing to depend on yet.

## Open threads

Anything genuinely undecided goes in [docs/open-questions.md](docs/open-questions.md) with the
options and the tradeoff — not resolved silently in a commit.
