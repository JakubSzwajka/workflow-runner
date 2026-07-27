/**
 * Render a run as HTML — standalone via `report()`, or as a fragment the
 * server drops into its own layout via `runBody()`.
 *
 * This module imports NOTHING from the runner. Its only input is a list of
 * events. That is the property the whole design rests on: the runner never
 * draws, the viewer never executes, and they meet at the journal.
 *
 * tests/report.test.ts enforces it against a hand-written fixture.
 */
import type { Event } from "./journal.ts";
import { escape, RUN_STYLES, TOKENS } from "./theme.ts";

type Row = {
  step: string;
  attempt: number;
  kind: "run" | "agent" | "ask";
  status: "ok" | "failed" | "waiting" | "answered-no" | "running";
  detail: string;
  ms?: number;
  output?: string;
  artifacts?: string[];
  /** Set when this row sent the thread backwards — rendered as its own arc. */
  jumpTo?: string;
  /** Set when the loop this row ends ran out of attempts. */
  ceiling?: { step: string; attempts: number; max: number };
};

/**
 * Every artifact the run has produced, latest attempt per step.
 *
 * This is the same list in all three directions — what a finished step hands
 * forward, what a failed step hands back, and what a human should look at
 * while a run is parked. One concept, not three.
 */
export function artifactsFrom(events: Event[]): { step: string; path: string }[] {
  const byStep = new Map<string, string[]>();
  for (const e of events) {
    if (e.type !== "step.finished" || typeof e.step !== "string") continue;
    if (!Array.isArray(e.produced)) continue;
    byStep.set(e.step, e.produced as string[]);
  }
  return [...byStep].flatMap(([step, paths]) => paths.map((path) => ({ step, path })));
}

/** Fold events into display rows. Pure — no filesystem, no workflow file. */
export function rowsFrom(events: Event[]): Row[] {
  const rows: Row[] = [];
  const find = (step: string, attempt: number) =>
    rows.find((r) => r.step === step && r.attempt === attempt);

  for (const e of events) {
    const step = typeof e.step === "string" ? e.step : undefined;
    const attempt = typeof e.attempt === "number" ? e.attempt : 1;
    if (!step) continue;

    switch (e.type) {
      case "step.started":
        rows.push({
          step,
          attempt,
          kind: e.kind === "agent" ? "agent" : "run",
          status: "running",
          detail: "",
        });
        break;
      case "step.finished": {
        const row = find(step, attempt);
        if (row) {
          row.status = "ok";
          row.ms = typeof e.ms === "number" ? e.ms : undefined;
          row.output = typeof e.output === "string" ? e.output : undefined;
          row.artifacts = Array.isArray(e.produced) ? (e.produced as string[]) : [];
        }
        break;
      }
      case "step.failed": {
        const row = find(step, attempt);
        if (row) {
          row.status = "failed";
          row.ms = typeof e.ms === "number" ? e.ms : undefined;
          row.output = typeof e.output === "string" ? e.output : undefined;
          const missing = Array.isArray(e.missing) ? (e.missing as string[]) : [];
          row.detail =
            missing.length > 0
              ? `exited 0 but did not produce ${missing.join(", ")}`
              : typeof e.error === "string"
                ? e.error
                : `exit ${e.code}`;
          // The jump is its own row on the timeline rather than a clause here.
          if (typeof e.jump_to === "string") row.jumpTo = e.jump_to;
        }
        break;
      }
      case "loop.ceiling": {
        // The refused attempt never started, so it has no row of its own. The
        // ceiling belongs at the end of the loop — after the jump that would
        // have gone round again — which is wherever the timeline has got to.
        const row = rows.at(-1);
        if (row) {
          row.ceiling = {
            step,
            attempts: typeof e.attempts === "number" ? e.attempts : row.attempt,
            max: typeof e.max === "number" ? e.max : 0,
          };
        }
        break;
      }
      case "gate.awaiting":
        rows.push({
          step,
          attempt,
          kind: "ask",
          status: "waiting",
          detail: typeof e.ask === "string" ? e.ask : "",
        });
        break;
      case "gate.answered": {
        const row = [...rows].reverse().find((r) => r.step === step && r.kind === "ask");
        if (row) {
          row.status = e.result === "pass" ? "ok" : "answered-no";
          if (typeof e.reason === "string") row.detail = `${row.detail} — ${e.reason}`;
          if (typeof e.jump_to === "string") row.jumpTo = e.jump_to;
        }
        break;
      }
      default:
        break;
    }
  }
  return rows;
}

export type Summary = {
  runId: string;
  workflow: string;
  status: "finished" | "halted" | "paused" | "running";
  awaiting?: string;
  /** What the run was started to do, when it was started with one. */
  intent?: string;
  started?: string;
  ms: number;
};

export function summarize(events: Event[]): Summary {
  const first = events[0];
  const last = events.at(-1);
  const finished = events.find((e) => e.type === "run.finished");
  const paused = last?.type === "run.paused";

  let status: Summary["status"] = "running";
  if (finished) status = finished.result === "halted" ? "halted" : "finished";
  else if (paused) status = "paused";

  const started = first?.ts;
  const ms = started && last?.ts ? Date.parse(last.ts) - Date.parse(started) : 0;

  return {
    runId: typeof first?.run === "string" ? first.run : "unknown",
    workflow: typeof first?.workflow === "string" ? first.workflow : "unknown",
    status,
    awaiting: paused && typeof last?.awaiting === "string" ? last.awaiting : undefined,
    intent: typeof first?.intent === "string" && first.intent.trim() !== "" ? first.intent : undefined,
    started,
    ms,
  };
}

const MARKS: Record<Row["status"], string> = {
  ok: "✓",
  failed: "✗",
  waiting: "⏸",
  "answered-no": "✗",
  running: "▶",
};

const seconds = (ms: number): string => (ms >= 60_000 ? `${Math.round(ms / 1000)}s` : `${(ms / 1000).toFixed(1)}s`);

/**
 * The run itself, without a page around it. `report()` wraps this in a
 * standalone document; the server drops it into its own layout.
 */
export function runBody(events: Event[], prefix = ""): string {
  const s = summarize(events);
  const rows = rowsFrom(events);
  const link = (p: string) => `${prefix}${p}`;

  /**
   * A prefix means a server is serving this, which is the same thing as saying
   * a client script will run. A standalone report has neither, so it gets none
   * of the markup that only means something with one — no expand target, and
   * no `aria-expanded`, which on a report would promise a screen reader an
   * expandable widget that can never expand.
   */
  const interactive = prefix !== "";

  /**
   * `expandable` marks the links that sit inside a step card, where the client
   * script opens them in place. The ones in the notice have no card to expand
   * into, so they stay plain and go to the drawer.
   */
  const fileLink = (path: string, label: string, expandable = false) =>
    `<a href="${escape(link(path))}" data-file="${escape(link(path))}"${
      expandable && interactive ? ` aria-expanded="false"` : ""
    }>${escape(label)}</a>`;

  const items = rows
    .flatMap((r) => {
      const dur = r.ms !== undefined ? seconds(r.ms) : "";
      const tags = [
        ...(r.kind === "agent" ? [`<span class="tag">agent</span>`] : []),
        ...(r.attempt > 1 ? [`<span class="tag">attempt ${r.attempt}</span>`] : []),
      ].join("");
      const detail = r.detail
        ? `<div class="detail${r.status === "failed" || r.status === "answered-no" ? " bad" : ""}">${escape(r.detail)}</div>`
        : r.kind === "ask"
          ? `<div class="detail">waiting for a human</div>`
          : "";
      const files = [
        ...(r.artifacts ?? []).map((a) => fileLink(a, a.split("/").pop() ?? a, true)),
        ...(r.output ? [fileLink(`${r.output}/output.txt`, "output", true)] : []),
      ];
      // Chips, not a run of underlined links: three artifacts on one step used
      // to read as a single long blue sentence.
      const filesRow = files.length > 0 ? `<div class="files">${files.join("")}</div>` : "";
      // Where the client script renders a file in place. Empty and hidden in
      // the served HTML, absent entirely from a report, which has no script.
      const peek = files.length > 0 && interactive ? `\n          <div class="peek" hidden></div>` : "";

      const step = `      <li class="is-${r.status}">
        <span class="node ${r.status}">${MARKS[r.status]}</span>
        <div class="card">
          <div><span class="step-id">${escape(r.step)}</span>${tags}${detail}${filesRow}</div>
          <span class="dur">${dur}</span>${peek}
        </div>
      </li>`;

      // A backward jump gets its own row, so the loop is visible as a shape
      // rather than buried in a sentence. So does the ceiling that ends one.
      const arcs: string[] = [];
      if (r.jumpTo) {
        arcs.push(`      <li class="jump">
        <span class="node">↑</span>
        <span class="jump-label">back to <span class="to">${escape(r.jumpTo)}</span></span>
      </li>`);
      }
      if (r.ceiling) {
        const c = r.ceiling;
        arcs.push(`      <li class="jump ceiling">
        <span class="node">⏱</span>
        <span class="jump-label"><span class="to">${escape(c.step)}</span> stopped after ${c.attempts} attempt${c.attempts === 1 ? "" : "s"} — max ${c.max}</span>
      </li>`);
      }
      return [step, ...arcs];
    })
    .join("\n");

  const artifacts = artifactsFrom(events);
  const toRead =
    artifacts.length > 0
      ? `<div class="files"><span class="lbl">Worth reading first:</span>${artifacts
          .map((a) => fileLink(a.path, a.path.split("/").pop() ?? a.path))
          .join("")}</div>`
      : "";

  // A ceiling is an error pause, but not one you fix by fixing a command.
  const stopped = rows.at(-1)?.ceiling;
  const notice = !s.awaiting
    ? ""
    : s.awaiting === "error" && stopped
      ? `<div class="notice"><strong>${escape(stopped.step)} stopped after ${stopped.attempts} attempt${stopped.attempts === 1 ? "" : "s"}.</strong>
       Read what they produced, then raise <code>max:</code> and <code>wf resume</code> — or start again with what you learned.${toRead}</div>`
      : s.awaiting === "error"
        ? `<div class="notice"><strong>Stopped on an error.</strong> Fix the cause, then <code>wf resume</code>.</div>`
        : `<div class="notice"><strong>Waiting on ${escape(s.awaiting)}.</strong>
       Answer with <code>wf resume --pass</code> or <code>wf resume --fail "reason"</code>.${toRead}</div>`;

  const intent = s.intent ? `\n    <div class="run-intent">${escape(s.intent)}</div>` : "";

  // `sep`, not `dot` — a `.dot` is now the status marker in the run list, and
  // a decorative middot sharing that class rendered as a coloured circle.
  const meta = [escape(s.runId), seconds(s.ms), `${rows.length} step${rows.length === 1 ? "" : "s"}`].join(
    `<span class="sep">·</span>`,
  );

  return `  <div class="run-head">
    <h1>${escape(s.workflow)} <span class="badge ${s.status}">${s.status}</span></h1>
    <div class="run-meta">${meta}</div>${intent}
  </div>
  ${notice}
  <ol class="steps">
${items}
  </ol>`;
}

/** Render a complete, self-contained HTML page from events alone. */
export function report(events: Event[]): string {
  const s = summarize(events);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(s.workflow)} — ${escape(s.runId)}</title>
<style>${TOKENS}${RUN_STYLES}
main{max-width:52rem;margin:0 auto;padding:3rem 1.5rem}
footer{margin-top:2.5rem;color:var(--muted);font-size:.78rem;border-top:1px solid var(--border);padding-top:1rem}
</style>
</head>
<body>
  <main>
${runBody(events)}
    <footer>Generated from <code>run.jsonl</code> — this page never saw the runner.</footer>
  </main>
</body>
</html>
`;
}
