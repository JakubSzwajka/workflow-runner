/**
 * A ceiling on loops.
 *
 * `on_fail` between two steps cycles with nothing stopping it. For shell
 * commands that costs seconds; between two `agent:` steps it is a way to spend
 * real money overnight. So a loop gets a bounded number of attempts, and
 * hitting the bound *parks* the run — the same pause a human gate uses —
 * because a loop that ran out is a thing to look at, not a failure to report.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readEvents } from "../src/journal.ts";
import { execute, journalPath, startRun, type RunContext } from "../src/run.ts";
import { parse, type Workflow } from "../src/schema.ts";

/** A project whose configured default is deliberately lower than the built-in. */
function project() {
  const cwd = mkdtempSync(join(tmpdir(), "wf-ceiling-"));
  mkdirSync(join(cwd, ".wf"), { recursive: true });
  writeFileSync(join(cwd, ".wf", "config.yaml"), "max_attempts: 2\n");
  process.chdir(cwd);
  return cwd;
}

const cwd = project();

/** A critic that rejects the first two drafts and accepts the third. */
function critic(name: string): string {
  const path = join(cwd, `${name}.sh`);
  writeFileSync(
    path,
    [
      "#!/bin/bash",
      `n=$(cat ${join(cwd, `${name}.n`)} 2>/dev/null || echo 0); n=$((n+1)); echo $n > ${join(cwd, `${name}.n`)}`,
      'echo "not yet" > "$WF_STEP_DIR/findings.md"',
      'if [ "$n" -lt 3 ]; then exit 1; fi',
    ].join("\n"),
  );
  chmodSync(path, 0o755);
  return path;
}

function loop(name: string, drafts = "", critiques = ""): Workflow {
  return parse(`
name: ${name}
steps:
  - id: draft
    run: echo draft > "$WF_STEP_DIR/plan.md"
    produce: plan.md${drafts}
  - id: critique
    run: bash ${critic(name)}
    on_fail: draft${critiques}
`);
}

function run(workflow: Workflow): { dir: string; ctx: RunContext } {
  const { dir, runId } = startRun(join(cwd, `runs-${workflow.name}`), workflow);
  return { dir, ctx: { dir, cwd, workflow, runId } };
}

const attempts = (dir: string, type: string, step: string) =>
  readEvents(journalPath(dir)).filter((e) => e.type === type && e.step === step).length;

test("a loop with no ceiling of its own stops at the configured default", () => {
  const { dir, ctx } = run(loop("plain"));
  assert.equal(execute(ctx), "paused");

  const events = readEvents(journalPath(dir));
  assert.equal(events.at(-1)?.type, "run.paused");
  assert.equal(events.at(-1)?.awaiting, "error", "a ceiling parks the run, it does not fail it");

  const ceiling = events.at(-2);
  assert.equal(ceiling?.type, "loop.ceiling");
  assert.deepEqual(
    { step: ceiling?.step, attempts: ceiling?.attempts, max: ceiling?.max },
    { step: "draft", attempts: 2, max: 2 },
  );
  assert.equal(attempts(dir, "step.started", "draft"), 2, "no third attempt was paid for");
});

test("a step's own `max:` wins over the default", () => {
  // draft is allowed four attempts, critique is not — so the loop runs on past
  // where the default would have stopped it, and parks at the step that ran out.
  const { dir, ctx } = run(loop("mixed", "\n    max: 4"));
  assert.equal(execute(ctx), "paused");

  const ceiling = readEvents(journalPath(dir)).at(-2);
  assert.equal(ceiling?.step, "critique");
  assert.equal(ceiling?.max, 2);
  assert.equal(attempts(dir, "step.started", "draft"), 3, "draft got the attempt its own `max:` bought");
});

test("raising the ceiling and resuming carries on from where it stopped", () => {
  const { dir, ctx } = run(loop("raised"));
  assert.equal(execute(ctx), "paused");

  // The workflow file is re-read on every resume, so this is what editing
  // `max:` and running `wf resume` does.
  const roomier = loop("raised", "\n    max: 5", "\n    max: 5");
  assert.equal(execute({ ...ctx, workflow: roomier }), "finished");
  assert.equal(attempts(dir, "step.started", "draft"), 3, "the attempt the ceiling had refused");
  assert.equal(readFileSync(join(cwd, "raised.n"), "utf8").trim(), "3");
});

test("a run that never loops never consults a ceiling at all", () => {
  const workflow = parse(`
name: straight
steps:
  - id: only
    run: echo fine
`);
  const { dir, runId } = startRun(join(cwd, "runs-straight"), workflow);
  assert.equal(execute({ dir, cwd, workflow, runId }), "finished");
  assert.equal(
    readEvents(journalPath(dir)).filter((e) => e.type === "loop.ceiling").length,
    0,
  );
});
