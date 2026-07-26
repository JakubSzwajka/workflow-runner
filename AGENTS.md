# AGENTS.md

Routing map for agents working in this repo. Not memory — durable truth lives in the files
this points at.

## Read first

| If you are... | Read |
|---|---|
| about to write code | [docs/mvp.md](docs/mvp.md) — the scope, the build order, and the trap |
| new here | [VISION.md](VISION.md) — why this exists and what it refuses to be |
| touching the format | [examples/](examples/) then [docs/format.md](docs/format.md) |
| touching the runner, viewer, or CLI | [docs/journal.md](docs/journal.md) — the contract all three share |
| about to make a design call | [docs/open-questions.md](docs/open-questions.md) — check *Settled* before reopening |
| tempted to adopt something instead | [docs/prior-art.md](docs/prior-art.md) — it was probably checked |
| looking for the shape of the code | the layout table in [README.md](README.md) |

## State of the repo

Concept stage. Docs only, no code. TypeScript when there is any.

If you are about to write code, read [docs/mvp.md](docs/mvp.md) first — the scope is
deliberately smaller than [docs/format.md](docs/format.md), and the build order matters.
MVP is shell-only: no agent adapter, no API calls, tests in milliseconds.

## Layout

```
README.md              what it is, what's different, build order
VISION.md              why it exists, the one claim, principles, non-goals
AGENTS.md              this file
docs/mvp.md            what to build first — start here
docs/journal.md        run.jsonl event contract, run directory layout, resume semantics
docs/format.md         the fuller YAML format, field by field
docs/prior-art.md      Goose, LangGraph, Temporal — what was checked and what gap is left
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
