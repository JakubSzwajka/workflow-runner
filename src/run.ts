/**
 * The executor.
 *
 * Walks the steps, appends events, and stops. The only two things that make
 * this more than a shell script are both here: the pause (an `ask:` step exits
 * the process) and the backward jump (`on_fail`).
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appendEvent, attemptsOf, readEvents, replay, type Event, type State } from "./journal.ts";
import { indexOf, type Step, type Workflow } from "./schema.ts";
import { exec } from "./shell.ts";

export type Outcome = "finished" | "paused" | "halted";

export type RunContext = {
  /** Absolute path to the run directory. */
  dir: string;
  /** Where `run:` commands execute — the project root, not the step directory. */
  cwd: string;
  workflow: Workflow;
  runId: string;
  /** Called with each line of progress. Silent runs feel broken. */
  log?: (line: string) => void;
};

export function journalPath(dir: string): string {
  return join(dir, "run.jsonl");
}

export function makeRunId(workflow: Workflow, now: Date): string {
  const stamp = now.toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const y = stamp.slice(0, 4);
  const mo = stamp.slice(4, 6);
  const d = stamp.slice(6, 8);
  const hm = stamp.slice(8, 14);
  return `${y}-${mo}-${d}-${hm}-${workflow.name}`;
}

/** Most recently created run directory under `runsRoot`, or undefined. */
export function latestRun(runsRoot: string): string | undefined {
  if (!existsSync(runsRoot)) return undefined;
  const dirs = readdirSync(runsRoot, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(journalPath(join(runsRoot, e.name))))
    .map((e) => e.name)
    .sort();
  return dirs.at(-1);
}

function stepDir(ctx: RunContext, step: Step, attempt: number): string {
  const dir = join(ctx.dir, "steps", step.id, String(attempt));
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Execute from wherever the journal says we are, until the run finishes or parks.
 *
 * `wf run` and `wf resume` both land here. A fresh journal starts at cursor 0;
 * a half-finished one starts wherever replay put it. There is no separate
 * resume path, which is the point.
 */
export function execute(ctx: RunContext): Outcome {
  const file = journalPath(ctx.dir);
  const log = ctx.log ?? (() => {});
  const events: Event[] = readEvents(file);
  const state: State = replay(events, ctx.workflow);

  // Replaying a finished run must not append a second ending.
  if (state.finished) {
    log("  ·  run already finished");
    return "finished";
  }

  const emit = (event: Omit<Event, "ts" | "seq" | "run">) => {
    state.seq += 1;
    const full = { seq: state.seq, run: ctx.runId, ...event } as Omit<Event, "ts">;
    appendEvent(file, full);
    events.push({ ts: new Date().toISOString(), ...full } as Event);
  };

  while (state.cursor < ctx.workflow.steps.length) {
    const step = ctx.workflow.steps[state.cursor];
    if (!step) break;

    // A human gate. Park the run and exit — there is no agent left running,
    // which is exactly what makes the stop reliable rather than advisory.
    if (step.ask) {
      emit({ type: "gate.awaiting", step: step.id, ask: step.ask });
      emit({ type: "run.paused", awaiting: step.id });
      log(`\n  ⏸  ${step.id}: ${step.ask}`);
      return "paused";
    }

    const attempt = attemptsOf(events, step.id) + 1;
    const dir = stepDir(ctx, step, attempt);
    const command = step.run ?? "";
    writeFileSync(join(dir, "command.txt"), `${command}\n`);

    emit({ type: "step.started", step: step.id, attempt });
    log(`  ▶  ${step.id}${attempt > 1 ? ` (attempt ${attempt})` : ""}  $ ${command}`);

    const started = Date.now();
    const result = exec(command, ctx.cwd);
    const ms = Date.now() - started;
    writeFileSync(join(dir, "output.txt"), result.output);
    if (result.output.trim() !== "") {
      log(
        result.output
          .trimEnd()
          .split("\n")
          .map((l) => `     │ ${l}`)
          .join("\n"),
      );
    }

    if (result.code === 0) {
      emit({ type: "step.finished", step: step.id, attempt, ms, output: relative(ctx, dir) });
      log(`  ✓  ${step.id}  ${(ms / 1000).toFixed(1)}s`);
      state.cursor += 1;
      continue;
    }

    // Failed. Either jump back, or park — never silently carry on.
    const jump = step.on_fail;
    emit({
      type: "step.failed",
      step: step.id,
      attempt,
      ms,
      code: result.code,
      output: relative(ctx, dir),
      ...(jump ? { jump_to: jump } : {}),
    });
    log(`  ✗  ${step.id}  exit ${result.code}`);

    if (jump) {
      log(`  ↩  back to ${jump}`);
      state.cursor = indexOf(ctx.workflow, jump);
      continue;
    }

    emit({ type: "run.paused", awaiting: "error" });
    log(`\n  ⏸  stopped at ${step.id} — no on_fail to jump to`);
    return "paused";
  }

  emit({ type: "run.finished", result: "completed" });
  log("\n  ✓  run finished");
  return "finished";
}

/** Answer a pending human gate, then carry on from the same loop. */
export function answer(ctx: RunContext, result: "pass" | "fail", reason?: string): Outcome {
  const file = journalPath(ctx.dir);
  const events = readEvents(file);
  const state = replay(events, ctx.workflow);

  if (!state.awaiting) throw new Error("this run is not waiting for an answer");
  if (state.awaiting === "error") {
    throw new Error("this run stopped on an error, not a question — fix it and `wf resume`");
  }

  const step = ctx.workflow.steps[indexOf(ctx.workflow, state.awaiting)];
  appendEvent(file, {
    seq: state.seq + 1,
    run: ctx.runId,
    type: "gate.answered",
    step: state.awaiting,
    result,
    ...(reason ? { reason } : {}),
  });

  // Rejected with nowhere to jump back to: the run is over. Without this it
  // would re-ask the same question forever.
  if (result === "fail" && !step?.on_fail) {
    appendEvent(file, {
      seq: state.seq + 2,
      run: ctx.runId,
      type: "run.finished",
      result: "halted",
      ...(reason ? { reason } : {}),
    });
    return "halted";
  }

  appendEvent(file, { seq: state.seq + 2, run: ctx.runId, type: "run.resumed" });
  return execute(ctx);
}

function relative(ctx: RunContext, dir: string): string {
  return dir.startsWith(ctx.dir) ? dir.slice(ctx.dir.length + 1) : dir;
}

/** Create a fresh run directory and open its journal. */
export function startRun(runsRoot: string, workflow: Workflow, now = new Date()): { dir: string; runId: string } {
  const runId = makeRunId(workflow, now);
  const dir = join(runsRoot, runId);
  mkdirSync(dir, { recursive: true });
  const file = journalPath(dir);
  if (!existsSync(file)) writeFileSync(file, "");
  appendEvent(file, { seq: 1, run: runId, type: "run.started", workflow: workflow.name });
  return { dir, runId };
}
