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
| `parallel:` fan-out | steps are sequential; nothing has needed otherwise yet |
| `repeat_with:` / `max:` — loops | until a real loop runs, the ceiling is a guess |
| `retries:` on steps | needs a step that actually flakes |
| `by:` on gates | resolved differently — `run:`/`agent:`/`ask:` are the three kinds, no extra field needed |
| `rounds:` on gates | needs a gate that wants more than one attempt |
| Where workflow files conventionally live | `wf run ./path.yaml` needs no convention |
| Enforcement (hooks that block a commit) | needs evidence the tool is worth routing around |
| Cross-project workflow sharing | not until the format has stopped moving |
| What the second viewer is for | build-order step 5. Guessing about a journal nobody has used |

---

## Genuinely open

### A. Cache invalidation on definition change

Narrower than it first looked, now that there is a runner to check against.

The workflow file is re-read from disk on every `resume`, so **editing a step that hasn't
finished yet works correctly** — fix a broken command, `wf resume`, and the new command runs.
That is the common case and it is fine.

The gap is **steps that already finished.** Change one and resume, and the run carries on as
though the old command's success still counts. Nothing warns you.

Options: hash the step definition into `step.finished` and invalidate it and everything after
on change; or `wf resume --from <step>`; or nothing, with `wf run` from scratch as the escape
hatch.

Leaning toward hashing, but it needs a rule for what counts as a meaningful change — and with
prose `do:` steps arriving alongside the agent adapter, "did this change meaningfully?" gets
harder, not easier. Worth deciding *with* that work rather than before it.

### B. Should `on_fail` be allowed to point forwards?

`validate` accepts `on_fail` pointing at a *later* step. Confirmed by trying it.

Usually that's a mistake — it silently skips the steps in between. But it isn't obviously
always wrong: `on_fail: cleanup` pointing at a later cleanup step is a legitimate thing to
want, and forbidding it would rule that out.

Options: reject it; warn but allow; leave it and let the workflow author check. Currently the
last one, with the caveat written into the skill. Worth deciding once there's a real workflow
that wants a forward jump — or once one silently skips something and burns someone.

### C. A ceiling on agent loops

`on_fail` between two `agent:` steps loops with nothing stopping it. For shell commands that's
fine — they fail fast and cost nothing. For models it is a way to spend real money while you
are not watching.

`max:` was postponed on the grounds that "until a real loop runs, the ceiling is a guess".
A real loop now runs, so the guess is smaller: probably 3–5, and hitting it should **pause**
the run (the same pause a human gate uses) rather than fail it, so you can look and decide.

Undecided: whether the ceiling belongs on the step, on the workflow, or in config as a global
default. Leaning per-step with a conservative global default, since a critique loop and a
flaky-test retry want different numbers.

### D. A dynamic intent at the start of a run

Today a workflow's input is a file the author agreed on in advance — `sdlc.yaml` says "read
TICKET.md", so you must write TICKET.md before running it. That makes every workflow specific to
a situation rather than reusable across them.

```bash
wf run sdlc --intent "add per-tenant rate limiting, 429 at a configurable ceiling"
```

This is the difference between a workflow being *a script for this job* and *a process you run
against any job*. Probably the highest-value thing left.

**The part that needs care: it has to be in the journal.** `wf resume` runs in a new process
with only the journal and the workflow file — an intent held anywhere else is lost the moment
the run parks. So it belongs in `run.started`, which also gets it into `wf status` and the
report header for free.

Then it reaches steps the same way everything else does:

- `$WF_INTENT` for `run:` steps
- named in the preamble for `agent:` steps, since a model cannot be relied on to read the
  environment

Undecided: one free-text `--intent`, or named parameters (`--param ticket=… --param env=prod`)?
Free text is obviously enough for the sdlc case and obviously not enough forever. Leaning
`--intent` first, because a single string needs no substitution syntax in the YAML — and
substitution syntax is the thing that turns a small format into a template language.

Also undecided: whether a workflow can *require* an intent, and what happens when one is run
without it.

### E. `wf serve` — a local page over the journal

`wf run` prints plain lines. Fine for a 0.3s shell step; thin for an agent step that takes
twelve seconds and looks like nothing is happening.

The first instinct was a TUI. **The better answer is a small HTTP server**, for a reason that is
easy to miss: *most of the time you are looking at a run, it is parked, not running.* You are
reading `plan.md`, skimming `critique.md`, deciding pass or fail. That is browsing, and a
browser is much better at it than a terminal.

It is also nearly free — `report.ts` already turns events into HTML, so a server is that plus
`fs.watch` on the journal plus auto-refresh. `node:http` is stdlib, so **no new dependency**,
versus a TUI framework that would drag React and a reconciler into a tool with one runtime dep.

What it gets that a TUI can't:

- click into `plan.md`, `critique.md`, or the raw `output.txt` of any attempt
- all runs, not just the current one
- watch a run started from another terminal
- attempt 1 against attempt 2, side by side
- it works while parked, which is the state you are usually in

**The line not to cross by accident:** pass/fail buttons on the page. That makes the viewer a
controller — it would write `gate.answered` — and the whole design rests on the viewer never
executing. Read-only first; the page can show the `wf resume --pass` to paste. If that changes
later it should be a decision, not something that drifts in because a button was convenient.

This mostly dissolves the TUI question. `wf run` still deserves colour for the live tail, but
that is a TTY check and ten lines, not a framework — **and colour must be off when stdout is
not a TTY or `NO_COLOR` is set**, because the repo's own `check` workflow greps `wf` output.

### F. Publishing

**Local install is solved** — `npm install -g .` gives you a global `wf`, no build step, because
Node 22.18+ strips types natively. See [install.md](install.md).

What's still open is publishing to a registry, which is a different question: a package name,
a version policy, and a decision about whether this is a thing other people use or a thing
that lives in your dotfiles. No rush — nothing about the current shape blocks it.

---

## Settled

| Question | Decision | Where |
|---|---|---|
| How agents attach | `agent:` + `provider:`, resolved through `~/.wf/config.yaml` | [agents.md](agents.md) |
| How artifacts pass between steps | Files in the step's directory; later steps get **paths**, never values | [agents.md](agents.md) |
| Proving an agent did the work | `produce:` as an assertion — exit 0 with a missing file is a failure | [agents.md](agents.md) |
| Should a handoff be an object? | **No.** `produce:` already narrows what travels, in all three directions — no `target:`/`artifacts:`/`show:` | [agents.md](agents.md) |
| Journal event shape | Flat, self-describing. One JSON object per line | [journal.md](journal.md#shape-flat-and-self-describing) |
| Gates as a separate concept | **No** — collapsed into steps. An `ask:` step is a human gate | [mvp.md](mvp.md) |
| What a step receives | Own fields + **paths** to prior outputs, not their contents | [journal.md](journal.md#what-a-step-receives) |
| Step errors | `run.paused` with `awaiting: error` — the same pause a human gate uses | [mvp.md](mvp.md) |
| Descriptive or enforcing | Descriptive — enforcement postponed above | [VISION.md](../VISION.md) |
| Language | TypeScript on Node, one runtime dependency | [README](../README.md) |

**The one that wasn't additive** was the journal shape: switching flat → nested would have
broken every reader. Settled early on purpose, and flat was also the least clever option, so
the commitment cost little. It has now survived contact with a real runner and a real
renderer unchanged.
