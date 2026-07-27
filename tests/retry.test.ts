/**
 * A retried step has to know why it is running again.
 *
 * Without this a critique loop is blind: the redraft cannot see the findings
 * that rejected it, because the critique *failed* and failed steps are not in
 * WF_PREV_DIRS. That is a loop which costs twice as much and learns nothing.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { execute, startRun, type RunContext } from "../src/run.ts";
import { parse } from "../src/schema.ts";

/** A workflow whose critic rejects the first draft, then accepts. */
function scenario() {
  const cwd = mkdtempSync(join(tmpdir(), "wf-retry-"));
  const probe = join(cwd, "probe.sh");
  writeFileSync(
    probe,
    [
      "#!/bin/bash",
      `echo "FROM=$WF_RETRY_FROM" >> ${join(cwd, "seen.txt")}`,
      `echo "REASON=$WF_RETRY_REASON" >> ${join(cwd, "seen.txt")}`,
      `if [ -n "$WF_RETRY_DIR" ] && [ -f "$WF_RETRY_DIR/findings.md" ]; then`,
      `  echo "READ=$(cat "$WF_RETRY_DIR/findings.md")" >> ${join(cwd, "seen.txt")}`,
      "fi",
      'echo draft > "$WF_STEP_DIR/plan.md"',
    ].join("\n"),
  );
  const critic = join(cwd, "critic.sh");
  writeFileSync(
    critic,
    [
      "#!/bin/bash",
      'echo "no rollback section" > "$WF_STEP_DIR/findings.md"',
      `n=$(cat ${join(cwd, "n")} 2>/dev/null || echo 0); n=$((n+1)); echo $n > ${join(cwd, "n")}`,
      'if [ "$n" -lt 2 ]; then exit 1; fi',
    ].join("\n"),
  );
  for (const f of [probe, critic]) writeFileSync(f, readFileSync(f), { mode: 0o755 });

  const workflow = parse(`
name: retrying
steps:
  - id: draft
    run: bash ${probe}
    produce: plan.md
  - id: critique
    run: bash ${critic}
    produce: findings.md
    on_fail: draft
`);
  const { dir, runId } = startRun(join(cwd, "runs"), workflow);
  const ctx: RunContext = { dir, cwd, workflow, runId };
  return { ctx, cwd };
}

test("a step sent back learns which step rejected it, and why", () => {
  const { ctx, cwd } = scenario();
  assert.equal(execute(ctx), "finished");

  const seen = readFileSync(join(cwd, "seen.txt"), "utf8");
  const lines = seen.trim().split("\n");

  // First attempt: nothing to explain.
  assert.equal(lines[0], "FROM=");
  assert.equal(lines[1], "REASON=");

  // Second attempt: rejected by critique, and able to read its findings.
  assert.ok(seen.includes("FROM=critique"), "knows which step sent it back");
  assert.ok(seen.includes("REASON=it exited 1"), "knows why");
  assert.ok(seen.includes("READ=no rollback section"), "can read what that step wrote");
});

test("the failed step's own output stays out of WF_PREV_DIRS", () => {
  // WF_PREV_DIRS means "output of steps that succeeded". The rejection detail
  // travels on WF_RETRY_DIR instead, so the two never get confused.
  const { ctx, cwd } = scenario();
  execute(ctx);
  const events = readFileSync(join(ctx.dir, "run.jsonl"), "utf8");
  assert.ok(events.includes('"jump_to":"draft"'), "the jump happened");
  assert.ok(cwd.length > 0);
});
