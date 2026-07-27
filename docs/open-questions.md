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
| `repeat_with:` — loops over a list | a backward `on_fail` covers every loop written so far |
| `retries:` on steps | needs a step that actually flakes |
| `by:` on gates | resolved differently — `run:`/`agent:`/`ask:` are the three kinds, no extra field needed |
| `rounds:` on gates | needs a gate that wants more than one attempt |
| Named parameters (`--param k=v`) | `--intent` is one string and needs no substitution syntax. Additive |
| Enforcement (hooks that block a commit) | needs evidence the tool is worth routing around |
| Cross-project workflow sharing | not until the format has stopped moving |

---

## Genuinely open

### B. Should `on_fail` be allowed to point forwards?

`validate` accepts `on_fail` pointing at a *later* step. Confirmed by trying it.

Usually that's a mistake — it silently skips the steps in between. But it isn't obviously
always wrong: `on_fail: cleanup` pointing at a later cleanup step is a legitimate thing to
want, and forbidding it would rule that out.

Options: reject it; warn but allow; leave it and let the workflow author check. Currently the
last one, with the caveat written into the skill. Worth deciding once there's a real workflow
that wants a forward jump — or once one silently skips something and burns someone.

### F. Publishing

**Local install is solved** — `npm install -g .` gives you a global `wf`, no build step, because
Node 22.18+ strips types natively. See [install.md](install.md).

What's still open is publishing to a registry, which is a different question: a package name,
a version policy, and a decision about whether this is a thing other people use or a thing
that lives in your dotfiles. No rush — nothing about the current shape blocks it.

---

## Resolved, with the reasoning

These were open long enough to be worth recording *how* they closed, not just that they did.

### A. Cache invalidation on definition change → **hash it, and refuse rather than guess**

Each `step.finished` now records a `def` hash of the step's definition. On `resume`, a finished
step whose definition no longer matches stops the run by name, and offers the two things you
might have meant: `--from <step>` to redo it and everything after, or `--ignore-changes` to
keep the result and carry on. Auto-invalidating was rejected: resuming would silently start
paying for agent steps nobody asked to re-run.

**The rule for "meaningful change"** turned out to be the easy part once the question was asked
precisely: the hash covers `run`, `agent`, `provider`, `ask` and `produce` — what the step
*does*. `on_fail` and `max` change the shape of the workflow around a step, not the work it
already did, so editing them invalidates nothing. `id` is out too: renaming a step orphans its
events, so it re-runs anyway.

### C. A ceiling on agent loops → **`max:` per step, with a config default of 3**

Hitting it **pauses** the run rather than failing it — the same pause a human gate uses — and
the journal gets a `loop.ceiling` event saying which step ran out and at what. The escape hatch
is the one the design already had: the workflow file is re-read on every resume, so raising
`max:` and running `wf resume` carries on from where it stopped.

Per-step with a global default, because a critique loop and a flaky-test retry want different
numbers, and because the machine most likely to leave a loop running overnight is the one where
nobody has written a config at all. Config is only consulted once a step is on its second
attempt, so a workflow that never loops never reads it.

### D. A dynamic intent at the start of a run → **one free-text `--intent`**

Named parameters lost on the grounds that a single string needs no substitution syntax in the
YAML — and substitution syntax is what turns a small format into a template language. It is in
the postponed table above if a workflow ever genuinely needs two values.

It lives in `run.started`, which is what makes it survive the process that supplied it, and it
reaches steps the same way everything else does: `$WF_INTENT` for `run:` steps, spelled out in
the preamble for `agent:` steps. `wf status`, the report header and the run list in `wf serve`
got it for free.

**A workflow can require one**: a top-level `intent:` whose value describes what is wanted.
Presence makes `--intent` required, and the text is what you are told when you forget:

```
$ wf run sdlc
wf: `sdlc` needs an intent — the change to make, in a sentence
      wf run sdlc --intent "…"
```

One field doing both jobs, and it fails before spending anything.

### H. How an agent step reports a verdict → **a file, and absence means no**

`on_fail` fired on a non-zero exit, and an `agent:` step's exit code is whatever the provider
CLI returned — which reports whether the CLI ran, not what the model concluded. In one real run
three separate agents found blocking problems, wrote them down, said so in prose, and exited 0;
every loop stayed silent and the run finished `completed` having built nothing.

**Rejected: a marker the workflow declares**, `fail_if: BLOCK` or similar. It keeps the shape of
the bug — a model that writes prose without the token still passes, so absence of a signal is
still read as success. The polarity has to invert, and once it does, the marker may as well be
universal rather than per-step.

**Rejected: leaving it to the author**, with a `run:` step asserting on the critique's output.
It works, but the assertion step produces nothing, so `WF_RETRY_ARTIFACTS` is empty and the
critique reaches the redraft through `WF_PREV_DIRS` instead — merging the two handoff channels
that [agents.md](agents.md) deliberately keeps apart.

So: **every** `agent:` step answers `PASS` or `BLOCK` in `verdict.txt`, the runner demands it in
the preamble, and anything that isn't one of those two words fails. No new field — the fix is
entirely in the runner, and prompts got *shorter*, since `"exit 1 if any are blocking"` stopped
being something an author had to remember.

Universal rather than keyed on `on_fail:` or `produce:`, because the step that actually lied in
that run — the implementation that refused to build a rejected plan — had neither.

What it does **not** fix: a model that writes `PASS` over work it did not do. Nothing here
detects that, and the only thing that does is a human `ask:` gate. `wf run` now says so when a
workflow has agent steps and no gate, because in that run both gates were commented out.

### E. `wf serve` → **built, and still read-only**

A small HTTP server rather than a TUI, for the reason that was easy to miss: most of the time
you are looking at a run it is parked, not running, and reading `plan.md` to decide pass or fail
is browsing. The line not to cross held — there are no pass/fail buttons; the page shows the
command to paste. If that ever changes it should be a decision, not a button that seemed
convenient.

### G. Should the checks measure the tree, or this run's change? → **not this tool's question**

`clean-tree` in [sdlc.yaml](../examples/sdlc.yaml) is a proxy: the workflow wants *"the checks
must measure what this run produced"* and asks for *"the tree must be clean before we start"*.

The designed fix was `git stash create` at `run.started`, exposed as `$WF_BASE_REF`, so
`self-review` could diff against exactly this run's contribution. **Rejected**, and not on cost
— on ownership. `wf` knows nothing about git and shouldn't start: `run:` is a command, and what
that command measures is the workflow author's business. An author who wants a base ref can
compute one in a step, or tell the agent which diff to look at. `clean-tree` is one way of
several, not a contract the runner owes anyone.

So a dirty tree stays the author's problem, and deleting the step stays a legitimate thing to do.

---

## Settled

| Question | Decision | Where |
|---|---|---|
| Cache invalidation on edit | Hash the definition into `step.finished`; refuse to resume, offer `--from` | [journal.md](journal.md#resume-replays-it-does-not-re-run) |
| A ceiling on loops | `max:` per step, config default 3, hitting it parks the run | [agents.md](agents.md) |
| A dynamic intent | One free-text `--intent`, in `run.started`; `intent:` makes it required | [agents.md](agents.md) |
| A second viewer | `wf serve` — a local read-only page over the journal | [README](../README.md) |
| Where workflow files live | `./.wf/workflows/` and `~/.wf/workflows/`, repo shadows global | [using-in-a-repo.md](using-in-a-repo.md) |
| How agents attach | `agent:` + `provider:`, resolved through `~/.wf/config.yaml` | [agents.md](agents.md) |
| How artifacts pass between steps | Files in the step's directory; later steps get **paths**, never values | [agents.md](agents.md) |
| Proving an agent did the work | `produce:` as an assertion — exit 0 with a missing or empty file is a failure | [agents.md](agents.md) |
| How an agent step passes or fails | `verdict.txt` says `PASS` or `BLOCK`; no answer is a failure. Never the exit code | [agents.md](agents.md) |
| Should a handoff be an object? | **No.** `produce:` already narrows what travels, in all three directions — no `target:`/`artifacts:`/`show:` | [agents.md](agents.md) |
| Journal event shape | Flat, self-describing. One JSON object per line | [journal.md](journal.md#shape-flat-and-self-describing) |
| Gates as a separate concept | **No** — collapsed into steps. An `ask:` step is a human gate | [mvp.md](mvp.md) |
| What a step receives | Own fields + **paths** to prior outputs, not their contents | [journal.md](journal.md#what-a-step-receives) |
| Step errors | `run.paused` with `awaiting: error` — the same pause a human gate uses | [mvp.md](mvp.md) |
| Descriptive or enforcing | Descriptive — enforcement postponed above | [VISION.md](../VISION.md) |
| What a check measures | Out of scope. `wf` is not git-aware; the author decides what a `run:` step looks at | [sdlc.yaml](../examples/sdlc.yaml) |
| Language | TypeScript on Node, one runtime dependency | [README](../README.md) |

**The one that wasn't additive** was the journal shape: switching flat → nested would have
broken every reader. Settled early on purpose, and flat was also the least clever option, so
the commitment cost little. It has now survived contact with a real runner and a real
renderer unchanged.
