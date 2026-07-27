/**
 * The executor.
 *
 * Walks the steps, appends events, and stops. The only two things that make
 * this more than a shell script are both here: the pause (an `ask:` step exits
 * the process) and the backward jump (`on_fail`).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { commandFor, loadConfig, type Config } from "./config.ts";
import { appendEvent, attemptsOf, readEvents, replay, type Event, type State } from "./journal.ts";
import { fingerprint, indexOf, type Step, type Workflow } from "./schema.ts";
import { exec } from "./shell.ts";

export type Outcome = "finished" | "paused" | "halted";

export type RunContext = {
  /** Absolute path to the run directory. */
  dir: string;
  /** Where `run:` commands execute — the project root, not the step directory. */
  cwd: string;
  workflow: Workflow;
  runId: string;
  /**
   * What this run was asked to do, from `--intent`.
   *
   * Read back out of `run.started` on resume — a resuming process has only the
   * journal and the workflow file, so an intent held anywhere else is lost the
   * moment the run parks.
   */
  intent?: string;
  /** Called with each line of progress. Silent runs feel broken. */
  log?: (line: string) => void;
};

export function journalPath(dir: string): string {
  return join(dir, "run.jsonl");
}

/** Provider config, read once per process and only when an `agent:` step needs it. */
let configCache: Config | undefined;
function config(): Config {
  configCache ??= loadConfig();
  return configCache;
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

function produced(step: Step): string[] {
  if (!step.produce) return [];
  return Array.isArray(step.produce) ? step.produce : [step.produce];
}

/**
 * A produced file counts only if it has something in it.
 *
 * `produce: plan.md` satisfied by an empty plan.md is the cheapest way for a
 * model to clear every check while doing nothing.
 */
function filled(path: string): boolean {
  return existsSync(path) && readFileSync(path, "utf8").trim() !== "";
}

/**
 * Where an `agent:` step writes its answer.
 *
 * Deliberately not a `produce:` file. This is the runner's own channel, like
 * command.txt and prompt.txt, so `produce:` stays the author's single
 * declaration of what an artifact is — and verdict.txt stays out of the
 * artifact lists a human or a retried step is handed.
 */
const VERDICT_FILE = "verdict.txt";

export type Verdict = {
  /** `none` covers absent, empty, and anything that isn't one of the two words. */
  answer: "PASS" | "BLOCK" | "none";
  /** Everything below the first line — why, in the agent's own words. */
  reason: string;
};

/**
 * Read a step's answer.
 *
 * The exit code of an `agent:` step is whatever the provider CLI returns, which
 * reports whether the CLI ran — not what the model concluded. A model can find
 * blocking problems, write them down, say so in prose, and still exit 0; three
 * of them did, in one run, and the loops that depended on the exit code never
 * fired. So the answer is a file, and the runner reads it.
 *
 * The first line is the verdict and nothing else: `PASS (with reservations)`
 * is not an answer. Anything unrecognised is `none`, which fails — a step that
 * did not answer did not pass.
 */
function readVerdict(dir: string): Verdict {
  const file = join(dir, VERDICT_FILE);
  if (!existsSync(file)) return { answer: "none", reason: "" };
  const [first = "", ...rest] = readFileSync(file, "utf8").split("\n");
  const head = first.trim().toUpperCase();
  return {
    answer: head === "PASS" || head === "BLOCK" ? head : "none",
    reason: rest.join("\n").trim(),
  };
}

/**
 * The directory each earlier step left its output in, oldest step first.
 *
 * Only the latest attempt per step: after a backward jump, the superseded
 * attempt is still on disk as evidence, but it is not what the next step
 * should be reading — offering both invites an agent to consume a stale file.
 *
 * And only steps *before* this one. After `wf resume --from`, later steps have
 * finished results sitting in the journal that this step is about to make
 * obsolete; handing them forward would have a step read its own future.
 */
function priorDirs(ctx: RunContext, events: Event[], cursor: number): string[] {
  const latest = new Map<string, string>();
  for (const e of events) {
    if (e.type !== "step.finished") continue;
    if (typeof e.step !== "string" || typeof e.output !== "string") continue;
    const index = indexOf(ctx.workflow, e.step);
    if (index < 0 || index >= cursor) continue;
    latest.delete(e.step); // re-insert so ordering follows most recent completion
    latest.set(e.step, join(ctx.dir, e.output));
  }
  return [...latest.values()];
}

export type Retry = {
  /** Id of the step that sent us back here. */
  from: string;
  /** That step's directory. */
  dir?: string;
  /**
   * The files that step declared with `produce:` and actually wrote.
   *
   * A step directory also holds command.txt, output.txt and prompt.txt, which
   * are this tool's plumbing and not something the author asked for. `produce:`
   * already names what matters, so it does the narrowing — no second field.
   */
  artifacts: string[];
  /** Why, in one line. */
  reason: string;
};

/**
 * Why this step is running again.
 *
 * Without this a retry is blind: the redraft cannot see the critique that
 * rejected it, because the critique *failed* and failed steps are not in
 * `priorDirs`. A loop where the second attempt knows nothing about the first
 * is just a loop that costs twice as much.
 */
/**
 * Why a step rejected the attempt it sent back, in one string.
 *
 * The best answer by far is the rejecting step's own words: a critic that
 * answered BLOCK wrote its reasoning underneath, and handing that to the
 * redraft beats telling it "it exited 1".
 */
function rejectionReason(event: Event, dir: string | undefined): string {
  const said = dir ? readVerdict(dir) : undefined;
  if (said?.answer === "BLOCK") {
    return said.reason !== "" ? said.reason : "it answered BLOCK without saying why";
  }
  if (event.verdict === "none") return "it finished without answering PASS or BLOCK";
  const missing = Array.isArray(event.missing) ? (event.missing as string[]) : [];
  if (missing.length > 0) return `it exited 0 but did not produce ${missing.join(", ")}`;
  if (typeof event.error === "string") return event.error;
  return `it exited ${event.code}`;
}

function retryContext(ctx: RunContext, step: Step, events: Event[]): Retry | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (!e) continue;

    // A failing step jumped back to us.
    if (e.type === "step.failed" && e.jump_to === step.id && typeof e.step === "string") {
      const dir = typeof e.output === "string" ? join(ctx.dir, e.output) : undefined;
      const reason = rejectionReason(e, dir);
      // A failed step still wrote its findings — that is the point of writing
      // them before exiting non-zero. Hand over the declared files, not the
      // directory full of plumbing.
      const failed = ctx.workflow.steps[indexOf(ctx.workflow, e.step)];
      const artifacts = dir
        ? produced(failed ?? { id: "" }).map((f) => join(dir, f)).filter((p) => existsSync(p))
        : [];
      return { from: e.step, dir, artifacts, reason };
    }

    // A human rejected a gate whose on_fail points at us.
    if (e.type === "gate.answered" && e.result === "fail" && typeof e.step === "string") {
      const answered = ctx.workflow.steps[indexOf(ctx.workflow, e.step)];
      if (answered?.on_fail === step.id) {
        return {
          from: e.step,
          artifacts: [],
          reason: typeof e.reason === "string" && e.reason.trim() !== "" ? e.reason : "a human rejected it",
        };
      }
    }

    // Anything that finished after the jump means we are past it.
    if (e.type === "step.finished" && e.step === step.id) return undefined;
  }
  return undefined;
}

/**
 * What every step is told about its surroundings. `run:` steps are free to
 * ignore it; `agent:` steps get the same values spelled out in the prompt,
 * because a model cannot be relied on to read the environment.
 */
function stepEnv(
  ctx: RunContext,
  dir: string,
  events: Event[],
  cursor: number,
  retry: Retry | undefined,
): Record<string, string> {
  return {
    WF_RUN_DIR: ctx.dir,
    WF_STEP_DIR: dir,
    WF_INTENT: ctx.intent ?? "",
    WF_PREV_DIRS: priorDirs(ctx, events, cursor).join(":"),
    WF_RETRY_FROM: retry?.from ?? "",
    WF_RETRY_DIR: retry?.dir ?? "",
    WF_RETRY_ARTIFACTS: (retry?.artifacts ?? []).join(":"),
    WF_RETRY_REASON: retry?.reason ?? "",
  };
}

/**
 * Prepended to every `agent:` prompt.
 *
 * The load-bearing line is "nobody will answer questions". Without it an agent
 * that hits a decision will stall or invent an answer; with it, the failure
 * becomes a non-zero exit, which the workflow can actually route with on_fail.
 */
function preamble(
  ctx: RunContext,
  step: Step,
  index: number,
  dir: string,
  events: Event[],
  attempt: number,
  retry: Retry | undefined,
): string {
  const files = produced(step);
  const prior = priorDirs(ctx, events, index);
  const lines = [
    `You are step ${index + 1} of ${ctx.workflow.steps.length} in the workflow "${ctx.workflow.name}".`,
    "",
    "This is a headless, one-shot run inside an automated workflow. Nobody is reading your",
    "output live and nobody will answer questions. If you need a decision you cannot make,",
    "do not guess and do not ask — write what you know, answer BLOCK below, and stop.",
    "A later step or a human will pick it up.",
  ];

  // Spelled out rather than left in the environment: the intent is the one
  // thing every step of a run shares, and a model cannot be relied on to read
  // $WF_INTENT.
  if (ctx.intent) {
    lines.push("", `This run was started to: ${ctx.intent}`, "Everything you do serves that.");
  }

  // The most important thing a retried step can be told: what went wrong last
  // time, and where to read the detail.
  if (retry) {
    // A verdict's reason is prose and can run to several lines, which will not
    // fit inside "…because <reason>." Quote it as a block when it doesn't.
    const inline = retry.reason.includes("\n") ? undefined : retry.reason;
    lines.push(
      "",
      inline !== undefined
        ? `This is attempt ${attempt}. A previous attempt was rejected by step "${retry.from}" because ${inline}.`
        : `This is attempt ${attempt}. A previous attempt was rejected by step "${retry.from}", which said:`,
    );
    if (inline === undefined) lines.push(...retry.reason.split("\n").map((l) => `  ${l}`));
    // Name the declared artifacts when there are any: pointing at a directory
    // makes the agent sift plumbing, pointing at findings.md does not.
    if (retry.artifacts.length > 0) {
      lines.push(
        "It wrote:",
        ...retry.artifacts.map((a) => `  - ${a}`),
        "Read that first and address it specifically. Do not simply repeat your previous attempt.",
      );
    } else if (retry.dir) {
      lines.push(
        `What that step left behind is in: ${retry.dir}`,
        "Read it first and address it specifically. Do not simply repeat your previous attempt.",
      );
    } else {
      lines.push("Address that specifically. Do not simply repeat your previous attempt.");
    }
  }

  lines.push("", `Write any files you produce into: ${dir}`);
  if (files.length > 0) {
    lines.push(
      `This step MUST leave ${files.length === 1 ? "this file" : "these files"} there, or it counts as failed:`,
      ...files.map((f) => `  - ${f}`),
    );
  }
  if (prior.length > 0) {
    lines.push("", "Earlier steps left their output in these directories, newest last:", ...prior.map((p) => `  - ${p}`));
  }

  // The answer channel, and the whole point of the preamble carrying it: a
  // workflow author should not have to remember to write "exit 1 if any are
  // blocking" into every critique prompt, and the runner should not have to
  // trust that they did. Declared here, enforced after the step exits.
  lines.push(
    "",
    `When you are done, write your answer to: ${join(dir, VERDICT_FILE)}`,
    "Its first line must be exactly PASS or BLOCK, alone, with nothing else on it.",
    "Everything below that line is your reason, in your own words.",
    "",
    "  BLOCK  if you could not do this, or if what you found should stop the run",
    "  PASS   only if it is genuinely done and you would stand behind it",
    "",
    "Your reason is handed to whatever runs next, so be specific enough to act on.",
    "Nothing else counts as an answer — no verdict is treated as BLOCK.",
  );

  lines.push("", "The task:", "");
  return lines.join("\n");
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

    // The ceiling. An `on_fail` cycle between two `agent:` steps has nothing
    // else stopping it, and the cost of a loop nobody is watching is money
    // rather than seconds. Hitting it *parks* the run — the same pause a human
    // gate uses — so you can read what the attempts produced and decide, rather
    // than losing the run to a failure.
    //
    // Only consulted once something has sent us back here, so a workflow that
    // never loops never reads the config file at all.
    if (attempt > 1) {
      const max = step.max ?? config().maxAttempts;
      if (attempt > max) {
        emit({ type: "loop.ceiling", step: step.id, attempts: attempt - 1, max });
        emit({ type: "run.paused", awaiting: "error" });
        log(`\n  ⏸  ${step.id} stopped after ${max} attempt${max === 1 ? "" : "s"}`);
        log(`      raise \`max:\` on the step and \`wf resume\`, or start a fresh run`);
        return "paused";
      }
    }

    const dir = stepDir(ctx, step, attempt);
    const retry = attempt > 1 ? retryContext(ctx, step, events) : undefined;

    // An `agent:` step is a `run:` step whose command comes from the provider
    // config and whose prompt carries the preamble. Everything after this is
    // identical for both.
    let command: string;
    if (step.agent) {
      const prompt = preamble(ctx, step, state.cursor, dir, events, attempt, retry) + step.agent;
      writeFileSync(join(dir, "prompt.txt"), `${prompt}\n`);
      try {
        command = commandFor(config(), step.provider, prompt);
      } catch (err) {
        emit({ type: "step.failed", step: step.id, attempt, error: (err as Error).message });
        emit({ type: "run.paused", awaiting: "error" });
        log(`  ✗  ${step.id}  ${(err as Error).message}`);
        return "paused";
      }
    } else {
      command = step.run ?? "";
    }
    writeFileSync(join(dir, "command.txt"), `${command}\n`);

    emit({ type: "step.started", step: step.id, attempt, ...(step.agent ? { kind: "agent" } : {}) });
    const shown = step.agent ? `${step.provider ?? config().defaultProvider}: ${step.agent}` : `$ ${command}`;
    log(`  ▶  ${step.id}${attempt > 1 ? ` (attempt ${attempt})` : ""}  ${shown}`);

    const started = Date.now();
    const result = exec(command, ctx.cwd, stepEnv(ctx, dir, events, state.cursor, retry));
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

    // Exit 0 is necessary but never sufficient, and now in two ways: a step
    // that promised files has not finished until they exist and say something,
    // and an `agent:` step has not finished until it answers. A model exits 0
    // far more readily than it does the work.
    //
    // Checked in this order, first failure reported. A non-zero exit still
    // fails a step — a crashed CLI is a crash — it just can no longer pass one.
    const missing = result.code === 0 ? produced(step).filter((f) => !filled(join(dir, f))) : [];
    const verdict =
      step.agent && result.code === 0 && missing.length === 0 ? readVerdict(dir) : undefined;
    const answered = verdict === undefined || verdict.answer === "PASS";

    if (result.code === 0 && missing.length === 0 && answered) {
      // Record the artifacts by path, not just the directory. The journal has
      // to stand alone: `report` never sees the workflow file, so if the
      // artifacts aren't in here nothing downstream can name them.
      const artifacts = produced(step).map((f) => join(relative(ctx, dir), f));
      emit({
        type: "step.finished",
        step: step.id,
        attempt,
        ms,
        output: relative(ctx, dir),
        // What the step was when it ran. A later process compares this against
        // the file on disk, so editing a finished step and resuming stops
        // silently reusing a result that no longer matches its definition.
        def: fingerprint(step),
        ...(artifacts.length > 0 ? { produced: artifacts } : {}),
        // Recorded so a reader can see that every agent step actually answered,
        // rather than inferring it from the absence of a failure.
        ...(verdict ? { verdict: verdict.answer } : {}),
      });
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
      ...(missing.length > 0 ? { missing } : {}),
      // The prose stays in verdict.txt — the journal is one flat line per event,
      // and a reason can run to paragraphs.
      ...(verdict && !answered ? { verdict: verdict.answer } : {}),
      ...(jump ? { jump_to: jump } : {}),
    });
    log(
      missing.length > 0
        ? `  ✗  ${step.id}  exited 0 but did not produce: ${missing.join(", ")}`
        : verdict?.answer === "BLOCK"
          ? `  ✗  ${step.id}  answered BLOCK`
          : verdict?.answer === "none"
            ? `  ✗  ${step.id}  exited 0 but wrote no verdict`
            : `  ✗  ${step.id}  exit ${result.code}`,
    );
    // A BLOCK is the one failure that comes with an explanation. Showing it
    // here means the terminal says why without anyone opening a file.
    if (verdict?.answer === "BLOCK" && verdict.reason !== "") {
      log(
        verdict.reason
          .split("\n")
          .map((l) => `     │ ${l}`)
          .join("\n"),
      );
    }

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
  // Record where a rejection sends the thread. The runner knows; without this
  // the journal only implies it, and a reader has to infer the loop.
  const jump = result === "fail" ? step?.on_fail : undefined;
  appendEvent(file, {
    seq: state.seq + 1,
    run: ctx.runId,
    type: "gate.answered",
    step: state.awaiting,
    result,
    ...(step ? { def: fingerprint(step) } : {}),
    ...(reason ? { reason } : {}),
    ...(jump ? { jump_to: jump } : {}),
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

/**
 * Send a run back to a step it has already done, and carry on from there.
 *
 * The same backward move `on_fail` makes, asked for rather than caused — which
 * is what `wf resume --from` needs once a finished step's definition has
 * changed underneath it. Earlier steps stay cached; this one and everything
 * after it run again.
 */
export function rewind(ctx: RunContext, to: string, reason?: string): Outcome {
  const file = journalPath(ctx.dir);
  const state = replay(readEvents(file), ctx.workflow);
  const index = indexOf(ctx.workflow, to);

  if (index < 0) throw new Error(`no step \`${to}\` in this workflow`);
  if (index > state.cursor) throw new Error(`\`${to}\` has not run yet — there is nothing to redo`);

  appendEvent(file, {
    seq: state.seq + 1,
    run: ctx.runId,
    type: "run.rewound",
    to,
    ...(reason ? { reason } : {}),
  });
  return execute(ctx);
}

function relative(ctx: RunContext, dir: string): string {
  return dir.startsWith(ctx.dir) ? dir.slice(ctx.dir.length + 1) : dir;
}

/** Create a fresh run directory and open its journal. */
export function startRun(
  runsRoot: string,
  workflow: Workflow,
  intent?: string,
  now = new Date(),
): { dir: string; runId: string } {
  const runId = makeRunId(workflow, now);
  const dir = join(runsRoot, runId);
  mkdirSync(dir, { recursive: true });
  const file = journalPath(dir);
  if (!existsSync(file)) writeFileSync(file, "");
  // The intent goes in the first event or nowhere: `wf resume` runs in a new
  // process with only the journal and the workflow file to go on.
  appendEvent(file, {
    seq: 1,
    run: runId,
    type: "run.started",
    workflow: workflow.name,
    ...(intent ? { intent } : {}),
  });
  return { dir, runId };
}
