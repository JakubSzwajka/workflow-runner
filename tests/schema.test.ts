import assert from "node:assert/strict";
import { test } from "node:test";
import { indexOf, parse, validate, ValidationError } from "../src/schema.js";

const good = `
name: demo
steps:
  - id: build
    run: echo building
  - id: test
    run: echo testing
    on_fail: build
  - id: review
    ask: does this look right?
`;

test("parses a valid workflow", () => {
  const wf = parse(good);
  assert.equal(wf.name, "demo");
  assert.equal(wf.steps.length, 3);
  assert.equal(wf.steps[1]?.on_fail, "build");
  assert.equal(indexOf(wf, "review"), 2);
  assert.equal(indexOf(wf, "nope"), -1);
});

test("rejects a step with neither run nor ask", () => {
  const problems = validate({ name: "x", steps: [{ id: "a" }] });
  assert.match(problems.join(), /needs `run`.*or `ask`/);
});

test("rejects a step with both run and ask", () => {
  const problems = validate({ name: "x", steps: [{ id: "a", run: "ls", ask: "ok?" }] });
  assert.match(problems.join(), /both `run` and `ask`/);
});

test("rejects duplicate ids", () => {
  const problems = validate({
    name: "x",
    steps: [
      { id: "a", run: "ls" },
      { id: "a", run: "ls" },
    ],
  });
  assert.match(problems.join(), /duplicate id/);
});

test("rejects on_fail pointing at a step that does not exist", () => {
  const problems = validate({ name: "x", steps: [{ id: "a", run: "ls", on_fail: "ghost" }] });
  assert.match(problems.join(), /points at `ghost`/);
});

test("rejects on_fail pointing at itself", () => {
  const problems = validate({ name: "x", steps: [{ id: "a", run: "ls", on_fail: "a" }] });
  assert.match(problems.join(), /itself/);
});

test("names postponed fields instead of calling them unknown", () => {
  const problems = validate({
    name: "x",
    steps: [{ id: "a", run: "ls", retries: 3 }],
  });
  assert.match(problems.join(), /`retries` postponed/);
});

test("explains that gates collapsed into steps", () => {
  const problems = validate({ name: "x", steps: [{ id: "a", run: "ls", gate: "critique" }] });
  assert.match(problems.join(), /gates collapsed into steps/);
});

test("rejects an empty steps list", () => {
  assert.match(validate({ name: "x", steps: [] }).join(), /non-empty list/);
});

test("rejects unknown top-level keys", () => {
  assert.match(validate({ name: "x", steps: [{ id: "a", run: "ls" }], nope: 1 }).join(), /unknown top-level key/);
});

test("parse throws ValidationError with every problem at once", () => {
  try {
    parse("name: ''\nsteps: []\n");
    assert.fail("should have thrown");
  } catch (err) {
    assert.ok(err instanceof ValidationError);
    assert.ok(err.problems.length >= 2, "reports more than the first problem");
  }
});

test("reports malformed YAML as a validation problem", () => {
  assert.throws(() => parse("name: [unclosed\n"), ValidationError);
});
