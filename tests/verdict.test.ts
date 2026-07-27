/**
 * An agent step answers PASS or BLOCK, and the runner reads the answer.
 *
 * The bug this exists to prevent: a critique found blocking problems, wrote
 * them down, said so in prose — and exited 0, because the exit code of an
 * `agent:` step is whatever the provider CLI returned. `on_fail` never fired,
 * the implementation that followed refused to build the rejected plan and also
 * exited 0, and the run reported `completed` having changed nothing.
 *
 * Every agent here exits 0 unless a test says otherwise. That is the whole
 * point: none of this may depend on a model choosing to set an exit code.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readEvents } from "../src/journal.ts";
import { execute, journalPath, startRun, type RunContext } from "../src/run.ts";
import { parse } from "../src/schema.ts";

/**
 * One project for the whole file, because provider config is read once per
 * process. Per-test behaviour comes from control files instead — the same
 * `touch .fail-<step>` idea the sandbox uses, so the fake agent stays a fake
 * agent rather than a different script per test.
 */
const cwd = mkdtempSync(join(tmpdir(), "wf-verdict-"));
const CTL = join(cwd, "ctl");
mkdirSync(CTL, { recursive: true });

const AGENT = `#!/bin/bash
step=$(basename "$(dirname "$WF_STEP_DIR")")

# Honour the preamble, the way a compliant agent does: write whatever it says
# this step MUST leave behind.
sed -n '/MUST leave/,/^$/p' "$WF_STEP_DIR/prompt.txt" | grep -oE '^  - .+' | sed 's/^  - //' | while read -r f; do
  if [ -f "${CTL}/empty-$step" ]; then : > "$WF_STEP_DIR/$f"
  else echo "written by $step" > "$WF_STEP_DIR/$f"; fi
done

if [ -f "${CTL}/silent-$step" ]; then
  :                                                    # ignores the contract entirely
elif [ -f "${CTL}/hedge-$step" ]; then
  printf 'PASS (with reservations)\\n' > "$WF_STEP_DIR/verdict.txt"
elif [ -f "${CTL}/block-$step" ]; then
  rm "${CTL}/block-$step"                              # blocks once, then relents
  printf 'BLOCK\\nthe migration in step 3 has no down path\\n' > "$WF_STEP_DIR/verdict.txt"
else
  echo PASS > "$WF_STEP_DIR/verdict.txt"
fi

[ -f "${CTL}/crash-$step" ] && exit 3
exit 0
`;

const agent = join(cwd, "agent.sh");
writeFileSync(agent, AGENT);
chmodSync(agent, 0o755);
mkdirSync(join(cwd, ".wf"), { recursive: true });
writeFileSync(
  join(cwd, ".wf", "config.yaml"),
  `default_provider: fake\nproviders:\n  fake: bash ${agent} {prompt}\n`,
);
process.chdir(cwd);

/** Arrange a knob for one step, cleared when the test ends. */
function knob(name: string): void {
  writeFileSync(join(CTL, name), "");
}
function clearKnobs(): void {
  rmSync(CTL, { recursive: true, force: true });
  mkdirSync(CTL, { recursive: true });
}

let runs = 0;
function run(source: string) {
  const workflow = parse(source);
  const { dir, runId } = startRun(join(cwd, `runs-${runs++}`), workflow);
  const ctx: RunContext = { dir, cwd, workflow, runId };
  const outcome = execute(ctx);
  return { dir, outcome, events: readEvents(journalPath(dir)) };
}

/** draft → critique, with the loop back that the whole tool exists for. */
const LOOP = `
name: looping
steps:
  - id: draft
    agent: write the plan
    produce: plan.md
  - id: critique
    agent: find blocking problems
    produce: critique.md
    on_fail: draft
    max: 2
`;

const ONE = `
name: single
steps:
  - id: draft
    agent: write the plan
    produce: plan.md
`;

test("a critic that disagrees in prose and exits 0 fails, and the loop fires", () => {
  clearKnobs();
  knob("block-critique");
  const { events, outcome } = run(LOOP);

  const failed = events.find((e) => e.type === "step.failed");
  assert.ok(failed, "the critique failed despite exiting 0");
  assert.equal(failed.step, "critique");
  assert.equal(failed.code, 0, "and it really did exit 0");
  assert.equal(failed.verdict, "BLOCK");
  assert.equal(failed.jump_to, "draft", "on_fail fired");

  const drafts = events.filter((e) => e.type === "step.started" && e.step === "draft");
  assert.equal(drafts.length, 2, "the draft ran again");
  assert.equal(outcome, "finished", "and the second round was accepted");
});

test("the redraft is told the critic's own words, not an exit code", () => {
  clearKnobs();
  knob("block-critique");
  const { dir } = run(LOOP);

  const prompt = readFileSync(join(dir, "steps", "draft", "2", "prompt.txt"), "utf8");
  assert.match(prompt, /rejected by step "critique"/);
  assert.match(prompt, /the migration in step 3 has no down path/, "the reason travelled verbatim");
  assert.doesNotMatch(prompt, /because it exited/, "nothing here is about exit codes");
});

test("no verdict at all is treated as BLOCK", () => {
  // The provider that ignores the contract. Silence is not consent.
  clearKnobs();
  knob("silent-draft");
  const { events, outcome } = run(ONE);

  const failed = events.find((e) => e.type === "step.failed");
  assert.ok(failed, "a step that never answered did not pass");
  assert.equal(failed.verdict, "none");
  assert.equal(outcome, "paused", "no on_fail, so the run parks rather than carrying on");
  assert.ok(!events.some((e) => e.type === "run.finished"), "and it certainly does not complete");
});

test("a verdict that is not exactly PASS or BLOCK is not an answer", () => {
  clearKnobs();
  knob("hedge-draft");
  const { events } = run(ONE);
  assert.equal(events.find((e) => e.type === "step.failed")?.verdict, "none");
});

test("a passing agent step records that it answered", () => {
  clearKnobs();
  const { events, outcome } = run(ONE);
  assert.equal(outcome, "finished");
  assert.equal(events.find((e) => e.type === "step.finished")?.verdict, "PASS");
});

test("verdict.txt is plumbing — it never travels as an artifact", () => {
  // `produce:` is the single declaration of what an artifact is. The verdict is
  // the runner's own channel, like command.txt and prompt.txt: its *reason*
  // reaches the next attempt through the preamble, the file itself does not.
  clearKnobs();
  knob("block-critique");
  const { dir, events } = run(LOOP);

  const prompt = readFileSync(join(dir, "steps", "draft", "2", "prompt.txt"), "utf8");
  assert.doesNotMatch(prompt, /^ +- .*verdict\.txt$/m, "not offered as a file to read");

  for (const e of events.filter((e) => e.type === "step.finished")) {
    const artifacts = (e.produced ?? []) as string[];
    assert.ok(!artifacts.some((a) => a.endsWith("verdict.txt")), "not recorded as produced");
  }
});

test("a non-zero exit still fails a step, verdict or no verdict", () => {
  // The verdict can no longer be bypassed by exiting 0 — but a crashed CLI is
  // still a crash, and a PASS written before the crash does not rescue it.
  clearKnobs();
  knob("crash-draft");
  const { events } = run(ONE);
  const failed = events.find((e) => e.type === "step.failed");
  assert.equal(failed?.code, 3);
  assert.equal(failed?.verdict, undefined, "the verdict was never consulted");
});

test("an empty produced file counts as missing", () => {
  // The cheapest way to clear every check while doing nothing.
  clearKnobs();
  knob("empty-draft");
  const { events } = run(ONE);
  assert.deepEqual(events.find((e) => e.type === "step.failed")?.missing, ["plan.md"]);
});

test("`run:` steps are untouched — an exit code still means what it meant", () => {
  clearKnobs();
  const { outcome, events } = run(`
name: shell
steps:
  - id: fine
    run: "true"
`);
  assert.equal(outcome, "finished");
  assert.equal(events.find((e) => e.type === "step.finished")?.verdict, undefined);
});
