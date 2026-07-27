# Install

**No build step.** Node 22.18+ strips TypeScript types natively, so `wf` runs the `.ts`
sources directly. One runtime dependency (`yaml`).

The one piece of build output in the repo is `src/ui/styles.gen.css`, the compiled Tailwind
stylesheet for `wf serve`. It is committed precisely so that installing stays build-free —
nobody cloning this has to compile anything. It only matters if you *edit* the interface; see
[the styles note](#editing-the-interface) below.

---

## Globally, from a local clone

```bash
git clone <this repo> ~/dev/workflow-runner
cd ~/dev/workflow-runner
npm install
npm install -g .
```

Then from anywhere:

```bash
wf run some-workflow.yaml
wf status
wf resume --pass
wf report
```

To update after pulling changes, re-run `npm install -g .`.

### While developing on it

```bash
npm link      # symlinks instead of copying — edits take effect immediately
```

`npm unlink -g workflow-runner` to undo either.

### Editing the interface

Markup and styles for `wf serve` live in `src/ui/`. Utility classes in the markup are compiled
by Tailwind into a committed stylesheet, so after changing either:

```bash
npm run styles          # or npm run styles:watch while iterating
```

Commit `src/ui/styles.gen.css` along with your change. `npm test` recompiles and compares, so
a stale stylesheet fails the suite instead of quietly dropping a rule from the page.

Nothing here affects `wf report`, which has no utilities, no script and no external
references — a property `tests/report.test.ts` asserts.

---

## Without installing

```bash
npx --yes /path/to/workflow-runner run workflow.yaml
# or from inside the repo
npm run wf -- run examples/demo.yaml
```

---

## Where things end up

`wf` writes to **the directory you run it from**, never to where it's installed:

```
./.wf/runs/2026-07-27-1137-demo/
├── run.jsonl          the journal — the run itself
├── workflow.json      which file this run came from
├── report.html        after `wf report`
└── steps/
    └── <step>/<attempt>/
        ├── command.txt
        └── output.txt
```

Add `.wf/runs/` to each project's `.gitignore` — definitions in `.wf/workflows/` get committed.

`wf resume`, `wf status` and `wf report` with no argument act on the most recent run **in the
current directory**. Two projects never see each other's runs.

Workflow *files* are found in `./.wf/workflows/` and `~/.wf/workflows/` — see
[using-in-a-repo.md](using-in-a-repo.md).

---

## Requirements

- **Node 22.18+ or 24+.** Type stripping must be on by default. `node --version` to check.
- That's all. No global TypeScript, no `tsx`, no compiler at runtime.

If you're on an older Node, `npx tsx src/cli.ts` still works from a clone.

---

## A constraint worth knowing

Node runs these files in **strip-only mode**: types are erased, never transformed. So the
source cannot use TypeScript features that need real codegen —

- `enum`
- parameter properties (`constructor(private readonly x: string)`)
- namespaces
- decorators with `experimentalDecorators`

Everything else is fine. `tsc --noEmit` will not catch these; Node fails at runtime with
`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`, which is how the one instance in this codebase was found.
`npm test` runs through the same path, so the suite catches it.
