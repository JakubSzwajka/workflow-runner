# AGENTS.md

Routing map for agents working in this repo. Not memory — durable truth lives in the files
this points at.

## Read first

| If you are... | Read |
|---|---|
| new here | [docs/what-is-this.md](docs/what-is-this.md) — what it is and what it makes possible |
| about to write code | [docs/mvp.md](docs/mvp.md) — the scope, the code shape, and the trap |
| after the what, wanting the why | [VISION.md](VISION.md) — the one claim, and what it refuses to be |
| touching the format | [examples/](examples/) then [docs/mvp.md](docs/mvp.md) |
| writing an agent step | [docs/agents.md](docs/agents.md) — providers, preamble, artifacts |
| touching the runner, viewer, or CLI | [docs/journal.md](docs/journal.md) — the contract all three share |
| about to make a design call | [docs/open-questions.md](docs/open-questions.md) — check *Settled* before reopening |
| tempted to adopt something instead | [docs/prior-art.md](docs/prior-art.md) — it was probably checked |
| looking for the shape of the code | the layout table in [README.md](README.md) |

## State of the repo

Works. TypeScript, one runtime dependency (`yaml`), 55 tests, **no build step** — Node strips
types natively.

```bash
npm install
npm test          # node:test, ~250ms, no network
npm run typecheck
npm run wf -- run examples/demo.yaml     # or `wf ...` after `npm install -g .`
cd sandbox && wf run sdlc                # exercise agent steps for free
```

`wf run check` runs all of the above plus example validation, doc-link checking, and a real
agent run in `sandbox/` — see `.wf/workflows/check.yaml`.

Three kinds of step: `run:` a command, `agent:` a prompt, `ask:` a human. See
[docs/agents.md](docs/agents.md) for the agent side.

**Node runs these files in strip-only mode.** Types are erased, never transformed, so the
source cannot use `enum`, parameter properties (`constructor(private x: string)`), namespaces,
or legacy decorators. `tsc --noEmit` will not catch these — Node fails at runtime with
`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`, and `npm test` goes through the same path, so the suite
does. Relative imports name the real file (`./schema.ts`, not `./schema.js`).

## Layout

```
README.md              what it is, what's different, how to run it
VISION.md              why it exists, the one claim, principles, non-goals
AGENTS.md              this file
docs/what-is-this.md   plain-language intro — start here
docs/mvp.md            what was built and what it deliberately cuts
docs/journal.md        run.jsonl event contract, run directory layout, resume semantics
docs/prior-art.md      Goose, LangGraph, Temporal — what was checked and what gap is left
docs/open-questions.md what is settled (with links) and what is deliberately not
docs/install.md        global install, no build step
docs/using-in-a-repo.md where workflows live: repo vs global, and .gitignore
docs/agents.md         agent steps: providers, the preamble, artifacts
src/                   schema, journal, config, shell, run, report, theme, serve, cli
tests/                 node:test; fixtures/ holds hand-written journals
examples/              demo.yaml (runnable, no setup), sdlc.yaml (the full one), incident.yaml
skills/                Claude Code skill, symlinked into ~/.claude/skills
sandbox/               a fake project for driving the CLI by hand — fake agents, free
```

**If you change the CLI or the format, update `skills/workflow-runner/SKILL.md`.** It is
symlinked into the global registry, so it is live on this machine the moment it is saved —
a stale claim there misleads every session in every repo, not just this one. Verify claims
against the real CLI before writing them down.

`src/` is flat, nine files, on purpose. Do not introduce `adapters/` or `viewer/` directories
until there is a second adapter or a second renderer to put in them.

## Conventions

- **`report.ts` and `serve.ts` must never import from the runner.** They take events and
  return strings. `tests/report.test.ts` enforces it against a hand-written fixture; if that
  test starts needing the runner, the design has broken — fix the design, not the test.
- **The server cleans up after itself.** One per directory via `.wf/serve.pid`, and it exits
  when nobody has polled for a while. Four orphaned servers accumulated in a single afternoon
  before this existed — a long-lived process with no owner is a bug, not a feature.
- **The server stays read-only.** No form, no button, no POST — `tests/serve.test.ts` asserts
  it. A page that answered a gate would make the viewer a controller, which is the one thing
  the architecture forbids. If that ever changes it needs an argument, not a convenience.
- **Styling follows `src/theme.ts`**, taken from the `teams` visual language: warm light only
  (no dark mode — it was rejected there twice), ink as the accent rather than a brand colour,
  colour only where it carries meaning, and mono only for true metadata like run ids, paths and
  durations — never for prose.
- **The format stays small.** Eight step fields: `id`, `run`, `agent`, `provider`, `ask`,
  `produce`, `on_fail`, `max` — plus `name` and `intent` on the workflow. A new one needs a
  workflow that genuinely cannot be written without it, and an entry in
  `docs/open-questions.md`. Postponed fields belong in `POSTPONED` in `src/schema.ts` so they
  produce a named error rather than a confusing one.
- **Nothing is stored that can be derived.** State comes from `replay()` over events, never
  from a snapshot file. A second source of truth is the failure mode this design exists to
  avoid.
- **Examples are part of the spec.** If a format change isn't reflected in
  `examples/demo.yaml`, it didn't happen.
- **Prose over schema in docs.** These files are read by humans deciding things, not by a
  validator.
- **No repo-specific detail.** This tool describes workflows in general. Anything that only
  makes sense for one project belongs in that project.

## Hard rules

- Never commit without explicit approval.
- Never push, publish, or create branches unless asked.
- Never delete files without listing the exact paths first.
- Preserve unrecognized changes — assume they belong to someone else.
- One runtime dependency (`yaml`). Adding a second needs a reason the standard library
  genuinely cannot cover — the install story depends on staying this small.

## Open threads

Anything genuinely undecided goes in [docs/open-questions.md](docs/open-questions.md) with the
options and the tradeoff — not resolved silently in a commit.
