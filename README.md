# workflow-runner

Define a thread of work as YAML. Run it. Watch it.

Status: **works.** Shell commands, agent prompts, and human gates.

```bash
npm install && npm install -g .          # no build step; needs Node 22.18+

wf run examples/demo.yaml                # runs, jumps back on failure, then parks
wf resume --pass                         # a brand new process picks it up
wf report                                # self-contained HTML from the journal
```

More in [docs/install.md](docs/install.md). Without installing globally,
`npm run wf -- <args>` does the same thing.

There's also a Claude Code skill for authoring workflows — symlink it once and any repo on this
machine can use it:

```bash
ln -sfn "$PWD/skills/workflow-runner" ~/.claude/skills/workflow-runner
```

---

## The idea in one picture

```
workflow.yaml ──► runner ──► runs a command, or asks a human and exits
                    │
                    └──► run.jsonl ◄── report reads this, and nothing else
```

One decision holds the whole design up: **the runner never draws, the viewer never executes.**
They meet at an append-only event log, so either side can be rewritten without touching the
other.

An event is one line appended every time something happens. The runner keeps no state that
isn't written down first, so the file *is* the run — this is a real one:

```jsonl
{"ts":"2026-07-27T07:26:59.875Z","seq":6,"run":"...-demo","type":"step.started","step":"check","attempt":1}
{"ts":"2026-07-27T07:26:59.899Z","seq":7,"run":"...-demo","type":"step.failed","step":"check","attempt":1,"code":1,"jump_to":"prepare"}
{"ts":"2026-07-27T07:26:59.940Z","seq":12,"run":"...-demo","type":"gate.awaiting","step":"review","ask":"does that look right?"}
{"ts":"2026-07-27T07:26:59.946Z","seq":13,"run":"...-demo","type":"run.paused","awaiting":"review"}
{"ts":"2026-07-27T07:27:08.456Z","seq":14,"run":"...-demo","type":"gate.answered","step":"review","result":"fail","reason":"wrong colour"}
```

That one file gives you `status` (read the last line), `resume` (replay it), `report` (render
it), and "why did this take four days?" (read the timestamps) — for free.
Full contract in [docs/journal.md](docs/journal.md).

---

## The format

One noun. A step does exactly one of three things — **runs a command**, **prompts an agent**,
or **asks a human** — and `on_fail` lets it jump back.

```yaml
name: release
intent: what to release, in a sentence     # declaring it makes --intent required

steps:
  - id: draft
    agent: write the migration plan
    produce: plan.md            # must exist afterwards, or the step failed

  - id: critique
    agent: find blocking problems      # answers PASS or BLOCK — the runner asks
    provider: codex             # overrides the default
    produce: findings.md
    on_fail: draft              # ← the backward jump
    max: 3                      # ← and the ceiling on it

  - id: sign-off
    ask: does the plan hold up?
    on_fail: draft

  - id: apply
    run: ./migrate.sh --commit
```

That's the shape the tool exists for: **agent proposes, agent critiques, human decides** — with
the loop enforced by the runner rather than by an instruction a model can drift past.

Gates started as a separate concept and collapsed into steps once there was a runner to test
the idea against — an `ask:` step *is* a human gate. Eight fields on a step: `id`, `run`,
`agent`, `provider`, `ask`, `produce`, `on_fail`, `max` — plus `name` and `intent` on the
workflow. Agent detail in [docs/agents.md](docs/agents.md).

`intent:` is what makes a workflow a *process* rather than a script for one job:

```bash
wf run release --intent "cut 2.4 — the per-tenant limits and the migration behind them"
```

The sentence goes into the first journal event, so it survives the process that supplied it. It
reaches `run:` steps as `$WF_INTENT` and `agent:` steps by name in the preamble.

Fields get added when a workflow actually needs one, not in anticipation. The waiting list is
in [docs/open-questions.md](docs/open-questions.md), and all of it is additive — asking for a
postponed field tells you so by name:

```
$ wf validate broken.yaml
wf: invalid workflow:
  step `build`: `retries` postponed — a failing step pauses the run
```

---

## Layout

| File | Job |
|---|---|
| `src/schema.ts` | parse + validate. Pure functions, no I/O |
| `src/journal.ts` | append, read, and replay events → state |
| `src/config.ts` | provider config — how `agent:` becomes a command |
| `src/shell.ts` | process spawning |
| `src/run.ts` | the executor loop, preamble, `produce:` assertion |
| `src/theme.ts` | the seam onto `ui/` — what a standalone report needs, and nothing more |
| `src/ui/` | markup, styles and the client script for the served page |
| `src/report.ts` | events → HTML. **Imports nothing from the runner** |
| `src/serve.ts` | routing and the filesystem. Also imports nothing from the runner |
| `src/cli.ts` | argument parsing, seven commands |

Inside `src/ui/`, the split that matters is which of the two viewers a file is for.
`styles/base.ts` and `styles/timeline.ts` are shared, so `wf report` ships them inline;
everything else — the rail, the drawer, the inline preview, the client script — belongs to
`wf serve` alone. A report gets no script and no external reference at all, which
`tests/report.test.ts` enforces rather than trusts.

The second split is **utilities lay things out, hand-written rules make widgets.** Tailwind
does the chrome — bars, gutters, the column split — from classes in the markup. The timeline,
the run list and the drawer stay in `styles/`, because they are repeated things with states,
and two of them are shared with a report that never sees a utility.

```bash
npm run styles        # after editing any markup or src/ui/styles/app.css
```

That compiles `src/ui/styles/app.css` into `src/ui/styles.gen.css`, which is **committed** —
that is what keeps `npm install -g .` working with no build step. `npm test` fails if the
committed file is stale, so forgetting is loud rather than silent.

`replay()` is the only clever part. `wf run` on a fresh journal and `wf resume` on a
half-finished one enter the identical loop — resuming isn't a feature, it's what happens when
the journal isn't empty.

## Commands

```bash
wf list                       what workflows exist here
wf validate <name|file>       parse and check, no execution
wf run <name|file>            start a run
wf run <name> --intent "…"    start one against a particular job
wf status                     where is it stuck
wf resume --pass              answer the pending question
wf resume --fail "reason"     answer it the other way
wf resume --from <step>       redo a step, and everything after it
wf report [--out file.html]   self-contained HTML
wf serve [--port 7777]        browse every run in this directory
wf serve --stop               stop the one serving here
```

`wf serve` writes `.wf/serve.pid`, refuses to start twice in the same directory,
and exits after 30 minutes with nobody watching (`--idle 0` to disable). Since the
page polls while it's open, a server lives exactly as long as someone is looking at it.

`resume`, `status` and `report` act on the most recent run when given no argument.

Resume refuses to carry on when a *finished* step's definition has changed since it ran — it
names the step and offers `--from <step>` to redo it, or `--ignore-changes` to keep the old
result. Editing `on_fail:` or `max:` doesn't count: they change the shape around a step, not
the work it already did.

## Where things live

Two things get persisted — definitions and runs. One directory name, two scopes:

```
./.wf/workflows/<name>.yaml    this repo's definitions — committed
./.wf/runs/                    this repo's runs — gitignore `.wf/runs/`
~/.wf/workflows/<name>.yaml    global definitions — available in every repo
```

`wf run release` finds it by name. A repo workflow **shadows** a global one, so a project can
override the machine-wide default without renaming anything. Definitions can be global; runs
never are — a global workflow still writes its journal into the repo you're standing in, which
is why the tool never has to work out "which repo is this".

Paths still work everywhere a name does. Details in
[docs/using-in-a-repo.md](docs/using-in-a-repo.md).

---

## What's actually different about it

**Control flow lives outside the agent.** Everywhere else, the workflow sits *inside* the
model's context — the plan is in the prompt, and a gate is an instruction asking the agent to
stop and wait. That holds until the instruction drifts out of attention, or the agent decides
it knows better, or the process dies.

Here a step is a headless one-shot invocation. When a gate is reached there is no agent
running: the process writes `awaiting` to the journal and exits. Stopping isn't a behaviour
the model complies with — it's the absence of a running process.

Which makes it agent-agnostic almost for free — `claude -p`, `codex exec` and `npm test` are
the same shape, so a provider is one line of config — and means the context wall rarely gets
reached at all, since every step starts fresh. See [docs/prior-art.md](docs/prior-art.md) for
what else was checked.

## What's next

1. **Publishing.** Local install is solved; a package name and a version policy are not. See
   [docs/open-questions.md](docs/open-questions.md).
2. **Whether `on_fail` may point forwards.** It currently can, which is usually a mistake and
   occasionally exactly what you want. Waiting for a real workflow to settle it.

---

## Three things it gets right

1. **A pause is not a prompt.** An `ask:` step writes `awaiting` to the journal and the process
   *exits*. `wf resume` picks it up hours later. A run doesn't die when you close the laptop.
2. **Every attempt gets a directory** — `.wf/runs/<id>/steps/<step>/<n>/` with the command and its
   output. Nothing is overwritten, so a failed attempt stays readable as evidence.
3. **Resume replays the journal.** Finished steps aren't re-run; execution restarts at the
   first step the journal doesn't show finishing.

---

## Docs

- [docs/what-is-this.md](docs/what-is-this.md) — **start here.** What it is, and what it makes possible
- [docs/mvp.md](docs/mvp.md) — what got built, and what it deliberately cuts
- [VISION.md](VISION.md) — why this exists, what it refuses to be
- [docs/journal.md](docs/journal.md) — the event contract everything else builds against
- [docs/install.md](docs/install.md) — global install, no build step
- [docs/using-in-a-repo.md](docs/using-in-a-repo.md) — where workflows live, repo vs global
- [docs/prior-art.md](docs/prior-art.md) — what already exists, and the gap that's left
- [docs/open-questions.md](docs/open-questions.md) — what is settled, and what is deliberately not
- [docs/agents.md](docs/agents.md) — agent steps: providers, the preamble, artifacts, retries
- [examples/](examples/) — demo (runnable), sdlc (the full one), incident (the counter-example)
- [sandbox/](sandbox/) — a fake project for driving the CLI by hand, with fake agents
- [skills/](skills/) — the Claude Code skill, and how it's symlinked in
- [AGENTS.md](AGENTS.md) — routing map for agents working in this repo
