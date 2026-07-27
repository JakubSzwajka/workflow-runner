/**
 * The intent is what a run is *for*.
 *
 * The thing worth testing is not that it reaches a step — it is that it
 * survives the process that supplied it. `wf resume` runs later, in a new
 * process, holding only the journal and the workflow file; an intent kept
 * anywhere else would be gone the moment the run parks.
 *
 * The agent step here goes through a fake provider written into a temporary
 * cwd, so the whole `agent:` path runs — preamble included — with no API call.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { intentOf, readEvents } from "../src/journal.ts";
import { summarize } from "../src/report.ts";
import { answer, execute, journalPath, startRun, type RunContext } from "../src/run.ts";
import { parse } from "../src/schema.ts";

const INTENT = "add per-tenant rate limiting, 429 at a configurable ceiling";

/** A project directory with a fake provider, so `agent:` costs nothing. */
function project() {
  const cwd = mkdtempSync(join(tmpdir(), "wf-intent-"));
  const fake = join(cwd, "fake-agent.sh");
  writeFileSync(
    fake,
    [
      "#!/bin/bash",
      'printf "%s" "$1" > "$WF_STEP_DIR/seen-prompt.txt"',
      'echo drafted > "$WF_STEP_DIR/plan.md"',
      // What a compliant agent does with the preamble's last paragraph. Without
      // it the step fails, which is the point of the contract.
      'echo PASS > "$WF_STEP_DIR/verdict.txt"',
    ].join("\n"),
  );
  chmodSync(fake, 0o755);
  mkdirSync(join(cwd, ".wf"), { recursive: true });
  writeFileSync(
    join(cwd, ".wf", "config.yaml"),
    `default_provider: fake\nproviders:\n  fake: bash ${fake} {prompt}\n`,
  );
  // Provider config is read relative to the working directory, the same way it
  // is for a real run.
  process.chdir(cwd);
  return cwd;
}

const cwd = project();

const workflow = parse(`
name: intended
steps:
  - id: note
    run: printf "%s" "$WF_INTENT" > "$WF_STEP_DIR/heard.txt"
  - id: draft
    agent: write the plan
    produce: plan.md
  - id: review
    ask: does the plan match the intent?
  - id: after
    run: printf "%s" "$WF_INTENT" > "$WF_STEP_DIR/heard.txt"
`);

function heard(dir: string, step: string, attempt = 1): string {
  return readFileSync(join(dir, "steps", step, String(attempt), "heard.txt"), "utf8");
}

test("the intent survives the process that supplied it", () => {
  const { dir, runId } = startRun(join(cwd, "runs-a"), workflow, INTENT);
  const ctx: RunContext = { dir, cwd, workflow, runId, intent: INTENT };
  assert.equal(execute(ctx), "paused", "parked at the human gate");
  assert.equal(heard(dir, "note"), INTENT);

  // A second process. It was never told the intent — all it has is the journal.
  const events = readEvents(journalPath(dir));
  const recovered = intentOf(events);
  assert.equal(recovered, INTENT, "the first event carried it");

  const resumed: RunContext = { dir, cwd, workflow, runId, intent: recovered };
  assert.equal(answer(resumed, "pass"), "finished");
  assert.equal(heard(dir, "after"), INTENT, "a step after the pause still knows what the run is for");
});

test("an agent step is told what the run is for, in words", () => {
  // $WF_INTENT is in the environment, but a model cannot be relied on to read
  // the environment. The preamble says it out loud.
  const { dir, runId } = startRun(join(cwd, "runs-b"), workflow, INTENT);
  execute({ dir, cwd, workflow, runId, intent: INTENT });

  const prompt = readFileSync(join(dir, "steps", "draft", "1", "prompt.txt"), "utf8");
  assert.match(prompt, /This run was started to: add per-tenant rate limiting/);
  const seen = readFileSync(join(dir, "steps", "draft", "1", "seen-prompt.txt"), "utf8");
  assert.ok(seen.includes(INTENT), "and the provider actually received it");
});

test("a run started without an intent claims none", () => {
  const { dir, runId } = startRun(join(cwd, "runs-c"), workflow);
  execute({ dir, cwd, workflow, runId });

  assert.equal(heard(dir, "note"), "", "an absent intent is an empty variable, not the string undefined");
  const prompt = readFileSync(join(dir, "steps", "draft", "1", "prompt.txt"), "utf8");
  assert.doesNotMatch(prompt, /This run was started to/);
  assert.equal(intentOf(readEvents(journalPath(dir))), undefined);
});

test("the summary carries the intent, so every viewer gets it for free", () => {
  const { dir, runId } = startRun(join(cwd, "runs-d"), workflow, INTENT);
  execute({ dir, cwd, workflow, runId, intent: INTENT });
  assert.equal(summarize(readEvents(journalPath(dir))).intent, INTENT);
});
