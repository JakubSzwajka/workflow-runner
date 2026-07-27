# Skills

Agent-facing instructions that live **here** and are symlinked into the global registry. The
source of truth is this repo, so the skill versions alongside the tool it documents — editing
`SKILL.md` here takes effect immediately, with no copy step to forget.

## Install

```bash
ln -sfn "$PWD/skills/workflow-runner" ~/.claude/skills/workflow-runner
```

Verify with `ls -la ~/.claude/skills/workflow-runner` — it should be a symlink pointing back
here. New sessions pick it up; existing ones need a restart.

To remove: `rm ~/.claude/skills/workflow-runner` (removes the link, not the source).

## What's here

| Skill | Covers |
|---|---|
| [workflow-runner](workflow-runner/SKILL.md) | authoring `wf` workflows — format, design guidance, patterns, gotchas, reading a journal |

## Editing

The `description` in the frontmatter is what decides whether the skill fires. It should name
the situations, in the words someone would actually use — not summarise the contents. State
what it's *not* for too; that prevents it triggering on one-off scripts.

Keep claims in `SKILL.md` **verified**. Everything asserted in it was tested against the real
CLI, and one claim (forward `on_fail` being accepted silently) became
[open question B](../docs/open-questions.md) as a result. A skill that confidently describes
behaviour the tool doesn't have is worse than no skill.

## Later

When this goes public, skills move into the published package and install with it. The symlink
is the interim.
