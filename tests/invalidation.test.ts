/**
 * Replay trusts the journal — that trust is what makes resuming cheap, and it
 * is also what let an edited step keep a result it no longer matches.
 *
 * The fix is a hash of the definition recorded with the result, and a way back:
 * `wf resume --from <step>` re-runs it and everything after, leaving the steps
 * before it cached.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { changedSteps, readEvents, replay, type Event } from "../src/journal.ts";
import { execute, journalPath, rewind, startRun, type RunContext } from "../src/run.ts";
import { parse } from "../src/schema.ts";

const cwd = mkdtempSync(join(tmpdir(), "wf-invalidation-"));

/** Three steps, each recording what it was handed. */
const source = (plan = "plan") => `
name: three
steps:
  - id: orient
    run: echo ${plan} > "$WF_STEP_DIR/notes.md"
    produce: notes.md
  - id: draft
    run: printf "%s" "$WF_PREV_DIRS" > "$WF_STEP_DIR/prev.txt"
  - id: ship
    run: echo shipped
`;

function finished(name: string) {
  const workflow = parse(source());
  const { dir, runId } = startRun(join(cwd, name), workflow);
  const ctx: RunContext = { dir, cwd, workflow, runId };
  assert.equal(execute(ctx), "finished");
  return { dir, ctx, workflow };
}

const started = (dir: string, step: string) =>
  readEvents(journalPath(dir)).filter((e) => e.type === "step.started" && e.step === step).length;

test("a finished step whose definition changed is named", () => {
  const { dir } = finished("changed");
  const events = readEvents(journalPath(dir));

  assert.deepEqual(changedSteps(events, parse(source())), [], "unedited, nothing to say");
  assert.deepEqual(changedSteps(events, parse(source("something else"))), ["orient"]);
});

test("routing and ceilings are not changes to the work already done", () => {
  const { dir } = finished("routing");
  const events = readEvents(journalPath(dir));

  // Same commands, rewired around them. Invalidating good results over this
  // would make the check noise, and noise is how a check gets ignored.
  const rewired = parse(`
name: three
steps:
  - id: orient
    run: echo plan > "$WF_STEP_DIR/notes.md"
    produce: notes.md
    max: 4
  - id: draft
    run: printf "%s" "$WF_PREV_DIRS" > "$WF_STEP_DIR/prev.txt"
    on_fail: orient
  - id: ship
    run: echo shipped
`);
  assert.deepEqual(changedSteps(events, rewired), []);
});

test("a step that is going to run again anyway is not news", () => {
  const { dir } = finished("ahead");
  const events = readEvents(journalPath(dir));
  const state = replay(events, parse(source()));

  // Rewinding puts the cursor back at draft. Editing draft now says nothing
  // that running it again will not settle.
  const rewound: Event[] = [...events, { ts: "", seq: 99, run: "x", type: "run.rewound", to: "draft" }];
  assert.ok(state.cursor > 0);
  assert.deepEqual(changedSteps(rewound, parse(source().replace('printf "%s"', 'printf "%s!"'))), []);
});

test("a journal that recorded no fingerprint is not judged", () => {
  // Runs from before this existed still resume. Silence beats a false alarm.
  const workflow = parse(source());
  const old: Event[] = [
    { ts: "", seq: 1, run: "old", type: "run.started", workflow: "three" },
    { ts: "", seq: 2, run: "old", type: "step.started", step: "orient", attempt: 1 },
    { ts: "", seq: 3, run: "old", type: "step.finished", step: "orient", attempt: 1 },
  ];
  assert.deepEqual(changedSteps(old, parse(source("different"))), []);
});

test("--from re-runs a step and everything after it, and leaves the rest cached", () => {
  const { dir, ctx } = finished("rewound");
  assert.equal(rewind(ctx, "draft"), "finished");

  assert.equal(started(dir, "orient"), 1, "the step before stayed cached");
  assert.equal(started(dir, "draft"), 2);
  assert.equal(started(dir, "ship"), 2, "everything after ran again too");
  assert.ok(existsSync(join(dir, "steps", "draft", "2")), "the second attempt is its own directory");
});

test("a rewound step is not handed the output it is about to replace", () => {
  const { dir, ctx } = finished("prev");
  rewind(ctx, "draft");

  const prev = readFileSync(join(dir, "steps", "draft", "2", "prev.txt"), "utf8");
  assert.ok(prev.includes(join("steps", "orient")), "still sees the step before it");
  assert.ok(!prev.includes(join("steps", "ship")), "does not see its own future");
});

test("rewinding to a step that has not run is refused", () => {
  const workflow = parse(source());
  const { dir, runId } = startRun(join(cwd, "unrun"), workflow);
  assert.throws(() => rewind({ dir, cwd, workflow, runId }, "ship"), /has not run yet/);
  assert.throws(() => rewind({ dir, cwd, workflow, runId }, "ghost"), /no step `ghost`/);
});
