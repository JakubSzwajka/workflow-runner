# Using `wf` across repos

Two things get persisted: **definitions** and **runs**. One directory name covers both.

```
~/.wf/workflows/              global definitions — available in every repo
├── incident.yaml
└── new-project.yaml

your-repo/.wf/
├── workflows/                this repo's definitions — committed
│   ├── release.yaml
│   └── migrate.yaml
└── runs/                     this repo's runs — gitignored
    └── 2026-07-27-1150-release/
        ├── run.jsonl
        ├── report.html
        └── steps/<step>/<attempt>/{command,output}.txt
```

One line in each repo's `.gitignore`:

```gitignore
.wf/runs/
```

Definitions are committed; runs aren't. Runs sit next to the definitions they came from, which
means the tool never has to answer "which repo is this?" — no path hashing, no git-remote
lookup, no two-clones ambiguity.

## Names, not paths

```bash
wf list
#   release            8 steps, 2 checkpoints
#   migrate            5 steps, 1 checkpoint
#   incident           6 steps, 2 checkpoints  (global)

wf run release
wf status
wf resume --pass
wf report
```

**A repo workflow shadows a global one of the same name.** Keep a machine-wide `release` as
your default, and any project needing something different just adds `.wf/workflows/release.yaml`
— no renaming, no flags.

## Definitions can be global; runs never are

`~/.wf/workflows/` holds workflow *files* and nothing else. Running a global workflow writes its
journal into the repo you're standing in:

```bash
cd ~/dev/some-project
wf run incident          # definition from ~/.wf/workflows/incident.yaml
                         # journal into ./.wf/runs/
```

Which is what you want — the incident happened to *this* project, so its record belongs here.
Two repos never see each other's history, and `wf status` only reports on the directory you're
in. It also means you have to `cd` back to a repo to resume its parked run.

## What belongs global vs repo

**Global** — processes about *how you work*, that don't depend on a project's tooling:
`incident`, `new-project`, `weekly-review`. Their commands must be safe anywhere; a global
workflow running `npm test` breaks the first time you use it in a Python repo.

**Repo** — anything touching this project's build, deploy, schema, or domain: `release`,
`migrate`, `seed-demo-data`. These get committed, reviewed in PRs, and edited when the process
changes — which is most of the value.

If a global workflow keeps needing per-repo tweaks, that's the signal to copy it into
`.wf/workflows/` and let it diverge.

## "Most recent run" is per directory

`wf status`, `wf resume` and `wf report` with no argument act on the newest run in `./.wf/runs/`.
Any of them takes a run id instead:

```bash
wf status 2026-07-27-1150-release
wf resume 2026-07-27-1150-release --pass
```

Worth knowing if a workflow step ever invokes `wf` itself — the nested run lands in the same
directory and becomes "most recent", so the bare form would answer the wrong question. Name the
run, or run the nested one from a temp directory. This repo's own `check` workflow does the
latter.

## Nothing is mandatory

`wf run ./anywhere/thing.yaml` still works, and an existing path always wins over a name. A
plain `workflows/` directory is also accepted if you'd rather keep definitions visible. The
convention exists so a repo doesn't have to decide, not to stop you doing something else.

## Keeping a run on purpose

`.wf/runs/` is ignored, which is right almost always — runs are local, noisy, and often large.

The exception: `run.jsonl` from a production incident or a migration is a genuine audit record.
Every command, every timestamp, every human decision with its reason. Copy the one journal
somewhere meaningful rather than un-ignoring the directory:

```bash
cp .wf/runs/2026-07-27-*-migrate/run.jsonl docs/ops/migrate-2026-07-27.jsonl
```

## Naming

Name workflows after the *process*, not the tooling — `release`, `migrate`, `incident`,
`onboard-tenant`. `wf run release` should read like a sentence.

If a name wants a qualifier (`migrate-prod` vs `migrate-staging`) that's two workflows, and two
is fine. One workflow with a branch inside it isn't something the format supports, deliberately.
