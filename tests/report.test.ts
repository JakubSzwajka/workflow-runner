/**
 * THE ARCHITECTURE TEST.
 *
 * The report is generated from a hand-written journal fixture. No runner, no
 * workflow file, no run directory — nothing but events.
 *
 * If this test ever needs the runner to pass, the runner/viewer split has
 * broken and the whole design is worth less. Do not "fix" it by importing
 * from run.ts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Event } from "../src/journal.ts";
import { artifactsFrom, report, rowsFrom, summarize } from "../src/report.ts";

const fixture = (name: string): Event[] =>
  readFileSync(join(import.meta.dirname, "fixtures", name), "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as Event);

test("renders a finished run from the journal alone", () => {
  const html = report(fixture("finished-run.jsonl"));

  assert.match(html, /<!doctype html>/i);
  assert.match(html, /demo/);
  assert.match(html, /badge finished/);
  assert.match(html, /build/);
  assert.match(html, /ship/);
  // Self-contained: no external requests of any kind.
  assert.ok(!/<script/i.test(html), "no scripts");
  assert.ok(!/https?:\/\//i.test(html), "no external references");
});

test("a report promises nothing it cannot do", () => {
  // The server's page grows affordances — files expand in place, a drawer
  // slides in — and all of them need the client script. A report has no
  // script, so shipping their markup would be a lie: an empty container that
  // never fills, and an `aria-expanded` telling a screen reader about a widget
  // that cannot expand. Same renderer, so this is easy to reintroduce.
  const html = report(fixture("finished-run.jsonl"));

  assert.ok(!/class="peek"/.test(html), "no expand target without a script to fill it");
  assert.ok(!/aria-expanded/.test(html), "nothing claims to be expandable");
  assert.match(html, /data-file=/, "the links themselves still work — they just navigate");
});

test("shows a paused run as waiting, with how to answer it", () => {
  const html = report(fixture("paused-run.jsonl"));
  assert.match(html, /badge paused/);
  assert.match(html, /wf resume --pass/);
  assert.match(html, /does this look right/);
});

test("shows a retry as a second attempt, not a duplicate step", () => {
  const rows = rowsFrom(fixture("retry-run.jsonl"));
  const tests = rows.filter((r) => r.step === "test");
  assert.equal(tests.length, 2);
  assert.equal(tests[0]?.status, "failed");
  assert.equal(tests[1]?.attempt, 2);
  assert.equal(tests[1]?.status, "ok");
});

test("a backward jump is its own thing, not a clause in the failure text", () => {
  // The timeline draws the jump as a row on the rail, so the reason and the
  // target are separate: "exit 1" is why, `jumpTo` is where.
  const rows = rowsFrom(fixture("retry-run.jsonl"));
  const failed = rows.find((r) => r.status === "failed");
  assert.equal(failed?.detail, "exit 1", "the reason alone");
  assert.equal(failed?.jumpTo, "build", "the target, separately");

  const html = report(fixture("retry-run.jsonl"));
  assert.match(html, /class="jump"/, "rendered as a jump row");
  assert.match(html, /back to <span class="to">build<\/span>/);
});

test("summarizes without a workflow file", () => {
  const s = summarize(fixture("finished-run.jsonl"));
  assert.equal(s.workflow, "demo");
  assert.equal(s.status, "finished");
  assert.equal(s.runId, "2026-07-26-120000-demo");
});

test("marks agent steps, and says why a produce assertion failed", () => {
  const events: Event[] = [
    { ts: "2026-07-27T12:00:00Z", seq: 1, run: "r", type: "run.started", workflow: "agentic" },
    { ts: "2026-07-27T12:00:01Z", seq: 2, run: "r", type: "step.started", step: "draft", attempt: 1, kind: "agent" },
    {
      ts: "2026-07-27T12:00:09Z",
      seq: 3,
      run: "r",
      type: "step.failed",
      step: "draft",
      attempt: 1,
      code: 0,
      missing: ["plan.md"],
    },
  ];
  const rows = rowsFrom(events);
  assert.equal(rows[0]?.kind, "agent");
  assert.match(rows[0]?.detail ?? "", /exited 0 but did not produce plan\.md/);
  assert.match(report(events), /agent/);
});

test("artifacts come from the journal alone, latest attempt per step", () => {
  // The same list serves all three handoffs — forward, backward, and to a
  // human parked at a gate. One concept, so it lives in one function.
  const events: Event[] = [
    { ts: "2026-07-27T12:00:00Z", seq: 1, run: "r", type: "run.started", workflow: "w" },
    {
      ts: "2026-07-27T12:00:02Z",
      seq: 2,
      run: "r",
      type: "step.finished",
      step: "draft",
      attempt: 1,
      produced: ["steps/draft/1/plan.md"],
    },
    {
      ts: "2026-07-27T12:00:05Z",
      seq: 3,
      run: "r",
      type: "step.finished",
      step: "draft",
      attempt: 2,
      produced: ["steps/draft/2/plan.md"],
    },
    { ts: "2026-07-27T12:00:06Z", seq: 4, run: "r", type: "gate.awaiting", step: "ok", ask: "good?" },
    { ts: "2026-07-27T12:00:06Z", seq: 5, run: "r", type: "run.paused", awaiting: "ok" },
  ];

  const artifacts = artifactsFrom(events);
  assert.deepEqual(artifacts, [{ step: "draft", path: "steps/draft/2/plan.md" }]);

  // A parked run should tell the human what to read before answering.
  const html = report(events);
  assert.match(html, /Worth reading first/);
  assert.match(html, /steps\/draft\/2\/plan\.md/);
});

test("the intent is part of the run, so the page shows what it was for", () => {
  const events: Event[] = [
    { ts: "2026-07-27T12:00:00Z", seq: 1, run: "r", type: "run.started", workflow: "sdlc", intent: "add per-tenant rate limiting" },
    { ts: "2026-07-27T12:00:01Z", seq: 2, run: "r", type: "step.started", step: "plan", attempt: 1 },
    { ts: "2026-07-27T12:00:02Z", seq: 3, run: "r", type: "step.finished", step: "plan", attempt: 1 },
  ];
  assert.equal(summarize(events).intent, "add per-tenant rate limiting");
  assert.match(report(events), /run-intent">add per-tenant rate limiting/);
});

test("a loop that ran out of attempts reads as a ceiling, not as a crash", () => {
  const events: Event[] = [
    { ts: "2026-07-27T12:00:00Z", seq: 1, run: "r", type: "run.started", workflow: "looping" },
    { ts: "2026-07-27T12:00:01Z", seq: 2, run: "r", type: "step.started", step: "draft", attempt: 2, kind: "agent" },
    { ts: "2026-07-27T12:00:03Z", seq: 3, run: "r", type: "step.finished", step: "draft", attempt: 2 },
    { ts: "2026-07-27T12:00:04Z", seq: 4, run: "r", type: "step.started", step: "critique", attempt: 2, kind: "agent" },
    { ts: "2026-07-27T12:00:06Z", seq: 5, run: "r", type: "step.failed", step: "critique", attempt: 2, code: 1, jump_to: "draft" },
    { ts: "2026-07-27T12:00:06Z", seq: 6, run: "r", type: "loop.ceiling", step: "draft", attempts: 2, max: 2 },
    { ts: "2026-07-27T12:00:06Z", seq: 7, run: "r", type: "run.paused", awaiting: "error" },
  ];

  // The refused attempt never ran, so it gets no row of its own — the ceiling
  // is drawn where the loop ended, after the jump that would have gone again.
  const rows = rowsFrom(events);
  assert.equal(rows.filter((r) => r.step === "draft").length, 1, "no phantom third attempt");
  assert.deepEqual(rows.at(-1)?.ceiling, { step: "draft", attempts: 2, max: 2 });

  const html = report(events);
  assert.match(html, /class="jump ceiling"/);
  assert.match(html, /draft stopped after 2 attempts/);
  assert.match(html, /raise <code>max:<\/code>/);
});

test("escapes untrusted text from the journal", () => {
  const events: Event[] = [
    { ts: "2026-07-26T12:00:00Z", seq: 1, run: "r", type: "run.started", workflow: "x" },
    { ts: "2026-07-26T12:00:01Z", seq: 2, run: "r", type: "gate.awaiting", step: "s", ask: "<img src=x onerror=alert(1)>" },
  ];
  const html = report(events);
  assert.ok(!html.includes("<img src=x"), "raw HTML must not reach the page");
  assert.match(html, /&lt;img src=x/);
});
