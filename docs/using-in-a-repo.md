# Using `wf` across repos

The convention, so no project has to invent one.

## Two places workflows live

```
~/.wf/workflows/            global — available in every repo
├── incident.yaml
└── new-project.yaml

your-repo/
├── workflows/              this repo — committed, read by humans
│   ├── release.yaml
│   └── migrate.yaml
└── .wf/                    generated — one .gitignore line
    └── runs/
        └── 2026-07-27-1150-release/
            ├── run.jsonl
            ├── report.html
            └── steps/<step>/<attempt>/{command,output}.txt
```

One line in each repo's `.gitignore`:

```gitignore
.wf/
```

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
your default, and any project that needs something different just adds `workflows/release.yaml`
— no renaming, no flags.

## Definitions are global, runs never are

`~/.wf/` holds workflow *files* and nothing else. Running a global workflow still writes its
journal into the repo you're standing in:

```bash
cd ~/dev/some-project
wf run incident          # definition from ~/.wf/workflows/incident.yaml
                         # journal into ./.wf/runs/
```

Which is what you want — the incident happened to *this* project, so its record belongs here.
Two repos never see each other's history, and `wf status` only ever reports on the directory
you're in. It also means you have to `cd` back to a repo to resume its parked run.

## What belongs global vs repo

**Global** — processes that are about *how you work*, and don't depend on a project's tooling:
`incident`, `new-project`, `weekly-review`. Their commands should be safe anywhere; a global
workflow that runs `npm test` will break the moment you use it in a Python repo.

**Repo** — anything touching this project's build, deploy, schema, or domain: `release`,
`migrate`, `seed-demo-data`. These get committed, reviewed in PRs, and edited when the process
changes — which is most of the value.

If a global workflow keeps needing per-repo tweaks, that's the signal to copy it into
`workflows/` and let it diverge.

## Why `workflows/` is visible

Not `.workflows/` (though that's accepted too). A workflow here isn't build config that fades
into the background — it's the written-down version of a process a person follows, and the
point is that people open it, read it, and argue with it in review. Hiding it defeats that.

Generated output is the opposite: `.wf/` is hidden and ignored because nobody should read it by
browsing. You reach it through `wf status`, `wf report`, or `jq`.

## Nothing is mandatory

`wf run ./anywhere/thing.yaml` still works, and an existing path always wins over a name. The
convention exists so a repo doesn't have to decide, not to stop you doing something else.

## Keeping a run on purpose

`.wf/` is ignored, which is right almost always — runs are local, noisy, and often large.

The exception: `run.jsonl` from a production incident or a migration is a genuine audit record.
Every command, every timestamp, every human decision with its reason. Copy the one journal
somewhere meaningful rather than un-ignoring `.wf/`:

```bash
cp .wf/runs/2026-07-27-*-migrate/run.jsonl docs/ops/migrate-2026-07-27.jsonl
```

## Naming

Name workflows after the *process*, not the tooling — `release`, `migrate`, `incident`,
`onboard-tenant`. `wf run release` should read like a sentence.

If a name wants a qualifier (`migrate-prod` vs `migrate-staging`) that's two workflows, and two
is fine. One workflow with a branch inside it isn't something the format supports, deliberately.
