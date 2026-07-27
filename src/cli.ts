#!/usr/bin/env node
/**
 * wf — the command surface.
 *
 *   wf validate <file>              parse and check, no execution
 *   wf run <file>                   start a run
 *   wf resume [--pass|--fail why]   continue a parked run
 *   wf status                       where is it stuck
 *   wf report [--out file]          write a self-contained HTML page
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { readEvents, replay } from "./journal.ts";
import { report, summarize } from "./report.ts";
import { answer, execute, journalPath, latestRun, startRun, type RunContext } from "./run.ts";
import { parse, ValidationError, type Workflow } from "./schema.ts";

const RUNS = "runs";

function fail(message: string): never {
  process.stderr.write(`wf: ${message}\n`);
  process.exit(1);
}

function loadWorkflow(file: string | undefined): { workflow: Workflow; path: string } {
  if (!file) fail("which workflow? `wf run <file.yaml>`");
  const path = resolve(file);
  if (!existsSync(path)) fail(`no such file: ${file}`);
  try {
    return { workflow: parse(readFileSync(path, "utf8")), path };
  } catch (err) {
    if (err instanceof ValidationError) fail(err.message);
    throw err;
  }
}

/** Resolve a run directory: an explicit id, or the most recent one. */
function resolveRun(id: string | undefined): string {
  const runsRoot = resolve(RUNS);
  const chosen = id ?? latestRun(runsRoot);
  if (!chosen) fail(`no runs found in ./${RUNS} — start one with \`wf run <file.yaml>\``);
  const dir = join(runsRoot, chosen);
  if (!existsSync(journalPath(dir))) fail(`no journal at ${join(RUNS, chosen)}/run.jsonl`);
  return dir;
}

/**
 * A parked run records which workflow it came from, so `resume` and `report`
 * don't need it passed again.
 */
function workflowOf(dir: string): { workflow: Workflow; runId: string } {
  const meta = JSON.parse(readFileSync(join(dir, "workflow.json"), "utf8")) as {
    path: string;
    runId: string;
  };
  if (!existsSync(meta.path)) fail(`the workflow file has moved: ${meta.path}`);
  return { workflow: parse(readFileSync(meta.path, "utf8")), runId: meta.runId };
}

function contextFor(dir: string): RunContext {
  const { workflow, runId } = workflowOf(dir);
  return { dir, cwd: process.cwd(), workflow, runId, log: (l) => process.stdout.write(`${l}\n`) };
}

function reportOutcome(outcome: string, dir: string, workflow: Workflow): void {
  if (outcome === "paused") {
    // An error and a question are both pauses, but they need different advice.
    const { awaiting } = replay(readEvents(journalPath(dir)), workflow);
    if (awaiting === "error") {
      process.stdout.write(`\n  fix it, then: wf resume\n`);
    } else {
      process.stdout.write(`\n  answer with: wf resume --pass    (or --fail "reason")\n`);
    }
    process.stdout.write(`  report:      wf report\n`);
  }
  if (outcome === "halted") process.stdout.write(`\n  run halted\n`);
  process.stdout.write(`\n  journal: ${join(dir, "run.jsonl")}\n`);
}

function main(argv: string[]): void {
  const [command, ...rest] = argv;

  switch (command) {
    case "validate": {
      const { workflow, path } = loadWorkflow(rest[0]);
      process.stdout.write(`✓ ${workflow.name} — ${workflow.steps.length} steps\n`);
      for (const [i, step] of workflow.steps.entries()) {
        const kind = step.ask ? `ask  ${step.ask}` : `run  ${step.run}`;
        const jump = step.on_fail ? `  ↩ on_fail → ${step.on_fail}` : "";
        process.stdout.write(`  ${String(i + 1).padStart(2)}. ${step.id.padEnd(14)} ${kind}${jump}\n`);
      }
      process.stdout.write(`\n  ${path}\n`);
      return;
    }

    case "run": {
      const { workflow, path } = loadWorkflow(rest[0]);
      const { dir, runId } = startRun(resolve(RUNS), workflow);
      writeFileSync(join(dir, "workflow.json"), `${JSON.stringify({ path, runId }, null, 2)}\n`);
      process.stdout.write(`\n  ${workflow.name}  →  ${join(RUNS, runId)}\n\n`);
      const ctx: RunContext = {
        dir,
        cwd: process.cwd(),
        workflow,
        runId,
        log: (l) => process.stdout.write(`${l}\n`),
      };
      reportOutcome(execute(ctx), dir, workflow);
      return;
    }

    case "resume": {
      const { values, positionals } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: {
          pass: { type: "boolean" },
          fail: { type: "string" },
        },
      });
      const dir = resolveRun(positionals[0]);
      const ctx = contextFor(dir);
      const state = replay(readEvents(journalPath(dir)), ctx.workflow);

      if (values.pass && values.fail !== undefined) fail("pick one of --pass or --fail");

      try {
        if (values.pass) return reportOutcome(answer(ctx, "pass"), dir, ctx.workflow);
        if (values.fail !== undefined) {
          return reportOutcome(answer(ctx, "fail", values.fail), dir, ctx.workflow);
        }
        if (state.awaiting && state.awaiting !== "error") {
          fail(`run is waiting on \`${state.awaiting}\` — answer with --pass or --fail "reason"`);
        }
        return reportOutcome(execute(ctx), dir, ctx.workflow);
      } catch (err) {
        fail((err as Error).message);
      }
    }

    case "status": {
      const dir = resolveRun(rest[0]);
      const events = readEvents(journalPath(dir));
      const s = summarize(events);
      process.stdout.write(`  ${s.workflow}  ${s.status}\n  ${s.runId}\n`);
      if (s.awaiting) process.stdout.write(`  awaiting: ${s.awaiting}\n`);
      return;
    }

    case "report": {
      const { values, positionals } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: { out: { type: "string" } },
      });
      const dir = resolveRun(positionals[0]);
      // Only the journal is read here. No workflow file, no runner.
      const html = report(readEvents(journalPath(dir)));
      const out = values.out ?? join(dir, "report.html");
      writeFileSync(out, html);
      process.stdout.write(`  ${out}\n`);
      return;
    }

    case undefined:
    case "-h":
    case "--help":
    case "help": {
      process.stdout.write(
        [
          "",
          "  wf — run a workflow defined in YAML",
          "",
          "    wf validate <file.yaml>       parse and check, no execution",
          "    wf run <file.yaml>            start a run",
          "    wf resume [--pass|--fail why] continue a parked run",
          "    wf status                     where is it stuck",
          "    wf report [--out file.html]   write a self-contained HTML page",
          "",
        ].join("\n") + "\n",
      );
      return;
    }

    default:
      fail(`unknown command \`${command}\` — try \`wf help\``);
  }
}

main(process.argv.slice(2));
