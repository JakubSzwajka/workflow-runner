# Prior art

Checked before writing code, because most of this has been built before and the honest
question was whether it needed building again.

---

## Goose (Block) — the nearest neighbour

YAML "recipes" defining multi-step agent workflows: instructions, parameters, extensions,
optional sub-recipes and response schemas. Composable, version-controlled, runnable headless.
Apache 2.0, widely adopted. If anything was going to make this repo unnecessary, it was this.

**What we found:**

> Goose recipes are YAML: instructions + parameters + extensions + optional
> sub_recipes/response. There's no engine-level "block until approved" primitive — a gate is
> an instruction that tells the agent to STOP and wait for an explicit "approved" before
> continuing. That's reliable in practice (the agent pauses on the human turn), but it's
> convention-enforced, not hard-enforced.

**Why that settles it.** The difference is categorical, not qualitative:

|  | Goose | here |
|---|---|---|
| where the gate lives | in the prompt | in the runner |
| who decides to stop | the agent | the process, by exiting |
| survives the process dying | no | yes — that's what the journal is for |
| leaves something to render | no | `run.jsonl` |

One is asking a model to pause. The other is control flow that halted — there is no agent
running when the gate is evaluated.

**Being fair to it:** convention-enforced pauses *do* work in practice. They fail in three
places — a long run where the instruction drifts out of attention, an agent that decides it
knows better, and a process that dies. The third is the one that matters here: in the eight
weeks of history that motivated this repo, 12 of 55 sessions ended at the context wall.

**Worth stealing:** sub-recipes as reusable units. Composition is a real need and the format
has no answer for it yet.

---

## LangGraph

Has the architecture already: `interrupt()` pauses a graph, a checkpointer persists state, you
resume from a `thread_id` at the same node. Human-in-the-loop and durable resume, solved and
battle-tested.

**Why not adopt it:** you write graphs in code, not files. That is a different product for a
different user. Read it for how resume-after-interrupt handles the edges, don't take the
dependency.

---

## Temporal / Restate

The journal-and-replay design here is not novel — it is how durable execution engines work.
Temporal calls it Event History, Restate calls it a Journal, and both replay it to rebuild
state after a crash.

Worth reading their failure modes even though the scale is absurdly different. They have hit
every edge this hasn't.

---

## Looked at, not relevant

| | Why not |
|---|---|
| OpenAI Agents SDK | `RunState` serialize/resume around tool approvals — library, not a file format |
| AgentGate | approval policies routed to Slack/Discord/email — a different problem wearing similar words |
| Semantic Kernel | declarative YAML agent config, not workflow control flow |
| Mastra | TS agents + workflows, framework-shaped |
| GitHub Actions environments | YAML with real human approval gates, but CI-shaped: no local runs, no agents |

---

## Conclusion

The gap is narrow but real: **a plain YAML file, a pause that survives the process exiting, a
local journal you can read with `jq`, and an HTML report — agnostic to which agent CLI runs
each step.**

Nothing found does all four. Goose does the file. LangGraph does the pause. Temporal does the
journal. None of them do it as one small local tool that does not care whether a step is
`claude -p`, `codex exec`, or `npm test`.

That is a thin enough gap to be honest about: the machinery is small, and the value is as much
in owning the format as in the machinery.
