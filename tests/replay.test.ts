/**
 * Replay is the whole of `resume`. These tests are hand-written event lists —
 * no runner involved — because that is exactly how a resuming process sees a
 * journal left behind by a process that has since died.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { replay, type Event } from "../src/journal.ts";
import { parse } from "../src/schema.ts";

const workflow = parse(`
name: demo
steps:
  - id: build
    run: echo build
  - id: test
    run: echo test
    on_fail: build
  - id: review
    ask: ok?
    on_fail: build
  - id: ship
    run: echo ship
`);

let seq = 0;
const ev = (type: string, extra: Record<string, unknown> = {}): Event => ({
  ts: new Date(2026, 0, 1, 12, 0, ++seq).toISOString(),
  seq,
  run: "test-run",
  type,
  ...extra,
});

test("an empty journal starts at the first step", () => {
  const state = replay([], workflow);
  assert.equal(state.cursor, 0);
  assert.equal(state.finished, false);
});

test("a finished step advances the cursor past it", () => {
  const state = replay([ev("run.started"), ev("step.started", { step: "build" }), ev("step.finished", { step: "build" })], workflow);
  assert.equal(state.cursor, 1);
  assert.deepEqual(state.done, ["build"]);
});

test("a failure with on_fail rewinds the cursor to the target", () => {
  const state = replay(
    [
      ev("step.finished", { step: "build" }),
      ev("step.started", { step: "test" }),
      ev("step.failed", { step: "test", jump_to: "build" }),
    ],
    workflow,
  );
  assert.equal(state.cursor, 0, "back to build");
});

test("a pending gate parks the run on that step", () => {
  const state = replay(
    [
      ev("step.finished", { step: "build" }),
      ev("step.finished", { step: "test" }),
      ev("gate.awaiting", { step: "review" }),
      ev("run.paused", { awaiting: "review" }),
    ],
    workflow,
  );
  assert.equal(state.awaiting, "review");
  assert.equal(state.cursor, 2);
});

test("answering a gate with pass moves past it", () => {
  const state = replay(
    [
      ev("gate.awaiting", { step: "review" }),
      ev("run.paused", { awaiting: "review" }),
      ev("gate.answered", { step: "review", result: "pass" }),
      ev("run.resumed"),
    ],
    workflow,
  );
  assert.equal(state.awaiting, undefined);
  assert.equal(state.cursor, 3, "on to ship");
});

test("answering a gate with fail follows its on_fail", () => {
  const state = replay(
    [
      ev("gate.awaiting", { step: "review" }),
      ev("gate.answered", { step: "review", result: "fail", reason: "layout is off" }),
    ],
    workflow,
  );
  assert.equal(state.cursor, 0, "back to build");
  assert.equal(state.awaiting, undefined);
});

test("an error pause is distinguishable from a question", () => {
  const state = replay([ev("step.failed", { step: "test" }), ev("run.paused", { awaiting: "error" })], workflow);
  assert.equal(state.awaiting, "error");
});

test("an error pause clears once a step starts again", () => {
  const state = replay(
    [
      ev("step.failed", { step: "test" }),
      ev("run.paused", { awaiting: "error" }),
      ev("step.started", { step: "test", attempt: 2 }),
      ev("step.finished", { step: "test", attempt: 2 }),
    ],
    workflow,
  );
  assert.equal(state.awaiting, undefined, "status must not still claim the run is parked");
  assert.equal(state.cursor, 2);
});

test("a finished run stays finished", () => {
  const state = replay([ev("run.finished", { result: "completed" })], workflow);
  assert.equal(state.finished, true);
});

test("unknown event types are ignored, so new ones are additive", () => {
  const state = replay(
    [ev("step.finished", { step: "build" }), ev("something.invented.later", { step: "build" })],
    workflow,
  );
  assert.equal(state.cursor, 1);
});

test("seq tracks the highest seen, so appends continue cleanly", () => {
  const state = replay([ev("run.started"), ev("step.started", { step: "build" })], workflow);
  assert.ok(state.seq > 0);
});
