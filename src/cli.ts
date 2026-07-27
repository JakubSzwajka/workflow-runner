#!/usr/bin/env node
/**
 * wf — the command surface.
 *
 *   wf validate <file>              parse and check, no execution
 *   wf run <file> [--intent "…"]    start a run
 *   wf resume [--pass|--fail why]   continue a parked run
 *   wf resume --from <step>         redo a step, and everything after it
 *   wf status                       where is it stuck
 *   wf report [--out file]          write a self-contained HTML page
 *   wf serve [--port 7777]          browse every run in this directory
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { appendEvent, changedSteps, intentOf, readEvents, replay } from "./journal.ts";
import { artifactsFrom, report, summarize } from "./report.ts";
import { answer, execute, journalPath, latestRun, rewind, startRun, type RunContext } from "./run.ts";
import { runningPid, serve } from "./serve.ts";
import { indexOf as indexOfStep, parse, ValidationError, type Workflow } from "./schema.ts";

/**
 * One directory name, two scopes:
 *
 *   ./.wf/workflows/*.yaml    repo workflows. Committed.
 *   ./.wf/runs/               this repo's runs. Gitignored.
 *   ~/.wf/workflows/*.yaml    global workflows, available in every repo.
 *
 * A repo workflow shadows a global one with the same name, so a project can
 * override the machine-wide default without renaming anything.
 *
 * Runs sit next to the definitions they came from rather than in a central
 * store, which avoids having to identify "which repo is this" at all.
 *
 * None of it is mandatory: `wf run ./any/path.yaml` still works, and a path
 * always wins over a name.
 */
const REPO_DIRS = [join(".wf", "workflows"), "workflows"];
const GLOBAL_DIR = join(homedir(), ".wf", "workflows");
const RUNS = join(".wf", "runs");

type Scope = "repo" | "global";
type Found = { path: string; scope: Scope };

function fail(message: string): never {
  process.stderr.write(`wf: ${message}\n`);
  process.exit(1);
}

/**
 * Every workflow discoverable by convention, as name → {path, scope}.
 * Repo directories are scanned first, so a repo workflow shadows a global one.
 */
function discover(): Map<string, Found> {
  const found = new Map<string, Found>();
  const scan = (root: string, scope: Scope) => {
    if (!existsSync(root)) return;
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isFile() || !/\.ya?ml$/.test(entry.name)) continue;
      const name = entry.name.replace(/\.ya?ml$/, "");
      if (!found.has(name)) found.set(name, { path: join(root, entry.name), scope });
    }
  };
  for (const dir of REPO_DIRS) scan(resolve(dir), "repo");
  scan(GLOBAL_DIR, "global");
  return found;
}

/**
 * Accept either a path or a bare name. A path wins if it exists, so nothing
 * that worked before stops working.
 */
function resolveWorkflowPath(nameOrPath: string): string | undefined {
  const asPath = resolve(nameOrPath);
  if (existsSync(asPath)) return asPath;
  if (nameOrPath.includes("/")) return undefined; // clearly meant as a path
  return discover().get(nameOrPath)?.path;
}

function loadWorkflow(nameOrPath: string | undefined): { workflow: Workflow; path: string } {
  if (!nameOrPath) {
    const names = [...discover().keys()];
    if (names.length === 0) fail("which workflow? `wf run <name|file.yaml>`");
    fail(`which workflow? this repo has: ${names.join(", ")}`);
  }
  const path = resolveWorkflowPath(nameOrPath);
  if (!path) {
    const names = [...discover().keys()];
    const hint = names.length > 0 ? ` — this repo has: ${names.join(", ")}` : "";
    fail(`no workflow \`${nameOrPath}\`${hint}`);
  }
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
  if (!chosen) fail(`no runs found in ./${RUNS} — start one with \`wf run <name|file.yaml>\``);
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
  // The intent came in on the command line of a process that has since died.
  // It survives because it went into the journal.
  const intent = intentOf(readEvents(journalPath(dir)));
  return { dir, cwd: process.cwd(), workflow, runId, intent, log: (l) => process.stdout.write(`${l}\n`) };
}

function reportOutcome(outcome: string, dir: string, workflow: Workflow): void {
  if (outcome === "paused") {
    // An error and a question are both pauses, but they need different advice.
    const events = readEvents(journalPath(dir));
    const { awaiting } = replay(events, workflow);
    // A ceiling already said what to do, and it is not "fix it".
    const ceiling = events.at(-2)?.type === "loop.ceiling";
    if (awaiting === "error") {
      if (!ceiling) process.stdout.write(`\n  fix it, then: wf resume\n`);
      else process.stdout.write("\n");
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
    case "list": {
      const found = discover();
      if (found.size === 0) {
        process.stdout.write(
          [
            "",
            "  no workflows found",
            "",
            "    ./.wf/workflows/*.yaml   for this repo",
            "    ~/.wf/workflows/*.yaml   for every repo",
            "",
            "  or run one by path:  wf run ./somewhere/thing.yaml",
            "",
            "",
          ].join("\n"),
        );
        return;
      }
      process.stdout.write("\n");
      for (const [name, { path, scope }] of found) {
        let summary: string;
        try {
          const wf = parse(readFileSync(path, "utf8"));
          const asks = wf.steps.filter((s) => s.ask).length;
          summary = `${wf.steps.length} steps, ${asks} checkpoint${asks === 1 ? "" : "s"}`;
        } catch {
          summary = "invalid — run `wf validate` on it";
        }
        const tag = scope === "global" ? "  (global)" : "";
        process.stdout.write(`  ${name.padEnd(18)} ${summary}${tag}\n`);
      }
      process.stdout.write("\n");
      return;
    }

    case "validate": {
      const { workflow, path } = loadWorkflow(rest[0]);
      process.stdout.write(`✓ ${workflow.name} — ${workflow.steps.length} steps\n`);
      if (workflow.intent) process.stdout.write(`  needs --intent: ${workflow.intent}\n`);
      const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
      for (const [i, step] of workflow.steps.entries()) {
        const kind = step.ask
          ? `ask    ${oneLine(step.ask)}`
          : step.agent
            ? `agent  ${step.provider ? `[${step.provider}] ` : ""}${oneLine(step.agent)}`
            : `run    ${oneLine(step.run ?? "")}`;
        const produce = step.produce
          ? `  → ${(Array.isArray(step.produce) ? step.produce : [step.produce]).join(", ")}`
          : "";
        const jump = step.on_fail ? `  ↩ on_fail → ${step.on_fail}` : "";
        const max = step.max ? `  ⏱ max ${step.max}` : "";
        process.stdout.write(
          `  ${String(i + 1).padStart(2)}. ${step.id.padEnd(14)} ${kind}${produce}${jump}${max}\n`,
        );
      }
      process.stdout.write(`\n  ${path}\n`);
      return;
    }

    case "run": {
      const { values, positionals } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: { intent: { type: "string" } },
      });
      const { workflow, path } = loadWorkflow(positionals[0]);
      const intent = values.intent?.trim();

      // A workflow that declares `intent:` is a process rather than a script
      // for one job — running it without one would have every agent step guess
      // at what it is for. Better to stop here than to find out three steps in.
      if (workflow.intent && !intent) {
        fail(
          `\`${workflow.name}\` needs an intent — ${workflow.intent}\n` +
            `      wf run ${workflow.name} --intent "…"`,
        );
      }

      const { dir, runId } = startRun(resolve(RUNS), workflow, intent);
      writeFileSync(join(dir, "workflow.json"), `${JSON.stringify({ path, runId }, null, 2)}\n`);
      process.stdout.write(`\n  ${workflow.name}  →  ${join(RUNS, runId)}\n`);
      if (intent) process.stdout.write(`  intent: ${intent}\n`);

      // The runner can make an agent answer; it cannot make the answer true.
      // A model that writes PASS over work it did not do clears every check
      // here, and the only thing that catches it is a human being asked. Say so
      // when there is nobody to ask — descriptive, not blocking.
      if (workflow.steps.some((s) => s.agent) && !workflow.steps.some((s) => s.ask)) {
        process.stdout.write(
          `\n  !  no human gate — nothing here can stop an agent that is confidently wrong\n` +
            `     add an \`ask:\` step where a "no" is cheapest\n`,
        );
      }
      process.stdout.write("\n");
      const ctx: RunContext = {
        dir,
        cwd: process.cwd(),
        workflow,
        runId,
        intent,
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
          from: { type: "string" },
          "ignore-changes": { type: "boolean" },
        },
      });
      const dir = resolveRun(positionals[0]);
      const ctx = contextFor(dir);
      const events = readEvents(journalPath(dir));
      const state = replay(events, ctx.workflow);
      const answering = values.pass || values.fail !== undefined;

      if (values.pass && values.fail !== undefined) fail("pick one of --pass or --fail");
      if (values.from !== undefined && answering) {
        fail("--from redoes a step, --pass/--fail answer a question — pick one");
      }

      // Replay trusts the journal, so a step edited after it finished would
      // otherwise carry on counting. Everything from the rewind point onwards
      // is going to run again anyway, so only changes *before* it are a problem.
      const ceiling = values.from ? indexOfStep(ctx.workflow, values.from) : ctx.workflow.steps.length;
      const stale = changedSteps(events, ctx.workflow).filter(
        (id) => indexOfStep(ctx.workflow, id) < ceiling,
      );
      if (stale.length > 0 && !values["ignore-changes"]) {
        const what =
          stale.length === 1
            ? `\`${stale[0]}\` has changed since it ran`
            : `${stale.length} finished steps have changed since they ran: ${stale.join(", ")}`;
        fail(
          `${what}\n\n` +
            `      redo it:   wf resume --from ${stale[0]}\n` +
            `      keep it:   wf resume --ignore-changes\n`,
        );
      }
      if (stale.length > 0) {
        appendEvent(journalPath(dir), {
          seq: state.seq + 1,
          run: ctx.runId,
          type: "note",
          source: "wf resume --ignore-changes",
          text: `resumed with changed steps ignored: ${stale.join(", ")}`,
        });
      }

      try {
        if (values.pass) return reportOutcome(answer(ctx, "pass"), dir, ctx.workflow);
        if (values.fail !== undefined) {
          return reportOutcome(answer(ctx, "fail", values.fail), dir, ctx.workflow);
        }
        if (values.from !== undefined) {
          return reportOutcome(rewind(ctx, values.from), dir, ctx.workflow);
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
      process.stdout.write(`\n  ${s.workflow}  ${s.status}\n  ${s.runId}\n`);
      if (s.intent) process.stdout.write(`\n  intent: ${s.intent}\n`);

      // A ceiling and a broken command are both error pauses, but only one of
      // them is fixed by editing the workflow file. The pause is written
      // immediately after the ceiling, so this is the current one, not an old.
      const ceiling = events.at(-2)?.type === "loop.ceiling" ? events.at(-2) : undefined;

      if (s.awaiting && s.awaiting !== "error") {
        // A parked run is read by a human. Show the question, and what to read
        // before answering it — otherwise they have to go hunting for the files.
        const ask = [...events].reverse().find((e) => e.type === "gate.awaiting");
        process.stdout.write(`\n  waiting on ${s.awaiting}`);
        process.stdout.write(typeof ask?.ask === "string" ? `: ${ask.ask}\n` : "\n");
      } else if (s.awaiting === "error" && ceiling) {
        process.stdout.write(
          `\n  ${ceiling.step} stopped after ${ceiling.attempts} attempts (max ${ceiling.max})\n` +
            `  read what they produced, then raise \`max:\` and \`wf resume\` — or start again\n`,
        );
      } else if (s.awaiting === "error") {
        process.stdout.write(`\n  stopped on an error — fix it, then \`wf resume\`\n`);
      }

      const artifacts = artifactsFrom(events);
      if (artifacts.length > 0) {
        process.stdout.write("\n  artifacts:\n");
        for (const a of artifacts) {
          process.stdout.write(`    ${join(dir, a.path)}\n`);
        }
      }
      process.stdout.write("\n");
      return;
    }

    case "serve": {
      const { values } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: { port: { type: "string" }, idle: { type: "string" }, stop: { type: "boolean" } },
      });
      const pidFile = resolve(join(".wf", "serve.pid"));
      const existing = runningPid(pidFile);

      if (values.stop) {
        if (!existing) {
          process.stdout.write("\n  nothing serving here\n\n");
          return;
        }
        process.kill(existing);
        process.stdout.write(`\n  stopped ${existing}\n\n`);
        return;
      }

      // One server per directory. Without this, every restart during
      // development leaves the last one holding a port nobody remembers.
      if (existing) {
        fail(
          `already serving here (pid ${existing})\n` +
            `      stop it with \`wf serve --stop\`, or use \`--port\` for a second one`,
        );
      }

      const port = Number(values.port ?? 7777);
      if (!Number.isInteger(port) || port < 1 || port > 65535) fail(`bad port \`${values.port}\``);
      const idleMinutes = values.idle === undefined ? 30 : Number(values.idle);
      if (!Number.isFinite(idleMinutes) || idleMinutes < 0) fail(`bad --idle \`${values.idle}\``);

      const runsRoot = resolve(RUNS);
      const server = serve({
        runsRoot,
        port,
        pidFile,
        idleMs: idleMinutes * 60_000,
        onIdle: () => process.stdout.write(`\n  nobody watching for ${idleMinutes}m — stopping\n\n`),
      });
      server.on("error", (err: NodeJS.ErrnoException) => {
        if (err.code === "EADDRINUSE") {
          fail(`port ${port} is busy (not by wf) — try \`wf serve --port ${port + 1}\``);
        }
        fail(err.message);
      });

      // Bound to loopback deliberately: the page exposes artifacts and agent output.
      process.stdout.write(`\n  http://127.0.0.1:${port}\n  watching ${runsRoot}\n\n`);
      process.stdout.write(
        idleMinutes > 0
          ? `  ctrl-c to stop, or it exits after ${idleMinutes}m with nobody watching\n\n`
          : `  ctrl-c to stop\n\n`,
      );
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
          "    wf list                       workflows in this repo",
          "    wf validate <name|file>       parse and check, no execution",
          "    wf run <name|file>            start a run",
          `    wf run <name> --intent "…"    start one against a particular job`,
          "    wf resume [--pass|--fail why] continue a parked run",
          "    wf resume --from <step>       redo a step, and everything after it",
          "    wf status                     where is it stuck",
          "    wf report [--out file.html]   write a self-contained HTML page",
          "    wf serve [--port 7777]        browse every run in this directory",
          "    wf serve --stop               stop the one serving here",
          "",
          "  Workflows are referred to by name and found in:",
          "    ./.wf/workflows/*.yaml    this repo",
          "    ~/.wf/workflows/*.yaml    every repo (a repo one shadows it)",
          "",
          "  Any path works too. Runs go to ./.wf/runs/ — gitignore that line.",
          "",
        ].join("\n") + "\n",
      );
      return;
    }

    default:
      fail(`unknown command \`${command}\` — try \`wf help\``);
  }
}

// `wf run … | grep -q x` closes the pipe the moment it matches, and the next
// line of progress then kills the process with an EPIPE stack trace. Piping
// into `head` or `grep` is a normal thing to do — and the repo's own `check`
// workflow does it — so a closed pipe means stop, not crash.
process.stdout.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EPIPE") process.exit(0);
  throw err;
});

main(process.argv.slice(2));
