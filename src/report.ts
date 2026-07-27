/**
 * Render a run as a self-contained HTML file.
 *
 * This module imports NOTHING from the runner. Its only input is a list of
 * events. That is the property the whole design rests on: the runner never
 * draws, the viewer never executes, and they meet at the journal.
 *
 * tests/report.test.ts enforces it against a hand-written fixture.
 */
import type { Event } from "./journal.ts";

type Row = {
  step: string;
  attempt: number;
  kind: "run" | "agent" | "ask";
  status: "ok" | "failed" | "waiting" | "answered-no" | "running";
  detail: string;
  ms?: number;
  output?: string;
  artifacts?: string[];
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

const escape = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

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
          const why =
            missing.length > 0
              ? `exited 0 but did not produce ${missing.join(", ")}`
              : typeof e.error === "string"
                ? e.error
                : `exit ${e.code}`;
          row.detail = typeof e.jump_to === "string" ? `${why} → back to ${e.jump_to}` : why;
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
    started,
    ms,
  };
}

const CSS = `
:root{--bg:#fff;--fg:#111;--muted:#666;--line:#e5e5e5;--ok:#137333;--bad:#c5221f;--wait:#a16207;--code:#f6f6f6}
@media(prefers-color-scheme:dark){:root{--bg:#111;--fg:#eee;--muted:#999;--line:#2a2a2a;--ok:#5bb974;--bad:#f28b82;--wait:#fbbc04;--code:#1a1a1a}}
*{box-sizing:border-box}
body{margin:0;padding:2.5rem 1.5rem;background:var(--bg);color:var(--fg);
  font:15px/1.55 ui-sans-serif,-apple-system,"Segoe UI",sans-serif}
main{max-width:56rem;margin:0 auto}
h1{font-size:1.35rem;margin:0 0 .25rem;font-weight:600}
.sub{color:var(--muted);font-size:.85rem;margin-bottom:2rem}
.badge{display:inline-block;padding:.15rem .5rem;border-radius:.25rem;font-size:.75rem;
  font-weight:600;letter-spacing:.02em;text-transform:uppercase}
.badge.finished{background:var(--ok);color:#fff}
.badge.halted,.badge.failed{background:var(--bad);color:#fff}
.badge.paused,.badge.running{background:var(--wait);color:#000}
ol{list-style:none;padding:0;margin:0;border-top:1px solid var(--line)}
li{display:grid;grid-template-columns:1.5rem 1fr auto;gap:.75rem;align-items:baseline;
  padding:.7rem .25rem;border-bottom:1px solid var(--line)}
.mark{font-size:1rem;line-height:1}
.mark.ok{color:var(--ok)}.mark.failed{color:var(--bad)}
.mark.waiting,.mark.running{color:var(--wait)}.mark.answered-no{color:var(--bad)}
.id{font-weight:600;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9rem}
.detail{color:var(--muted);font-size:.85rem;margin-top:.15rem}
.dur{color:var(--muted);font-size:.8rem;font-variant-numeric:tabular-nums;white-space:nowrap}
.attempt{color:var(--muted);font-weight:400;font-size:.8rem}
a{color:inherit}
footer{margin-top:2.5rem;color:var(--muted);font-size:.8rem;border-top:1px solid var(--line);padding-top:1rem}
code{background:var(--code);padding:.1rem .3rem;border-radius:.2rem;font-size:.85em}
`;

const MARKS: Record<Row["status"], string> = {
  ok: "✓",
  failed: "✗",
  waiting: "⏸",
  "answered-no": "✗",
  running: "▶",
};

/** Render a complete, self-contained HTML page from events alone. */
export function report(events: Event[]): string {
  const s = summarize(events);
  const rows = rowsFrom(events);

  const items = rows
    .map((r) => {
      const dur = r.ms !== undefined ? `${(r.ms / 1000).toFixed(1)}s` : "";
      const attempt = r.attempt > 1 ? ` <span class="attempt">attempt ${r.attempt}</span>` : "";
      const kind = r.kind === "agent" ? ` <span class="attempt">agent</span>` : "";
      const detail = r.detail
        ? `<div class="detail">${escape(r.detail)}</div>`
        : r.kind === "ask"
          ? `<div class="detail">waiting for a human</div>`
          : "";
      const links = [
        ...(r.output ? [`<a href="${escape(r.output)}/output.txt">output</a>`] : []),
        ...(r.artifacts ?? []).map((a) => `<a href="${escape(a)}">${escape(a.split("/").pop() ?? a)}</a>`),
      ];
      const link = links.length > 0 ? `<div class="detail">${links.join(" · ")}</div>` : "";
      return `      <li>
        <span class="mark ${r.status}">${MARKS[r.status]}</span>
        <div><span class="id">${escape(r.step)}</span>${kind}${attempt}${detail}${link}</div>
        <span class="dur">${dur}</span>
      </li>`;
    })
    .join("\n");

  const artifacts = artifactsFrom(events);
  const toRead =
    s.awaiting && s.awaiting !== "error" && artifacts.length > 0
      ? `<p class="detail">Worth reading first: ${artifacts
          .map((a) => `<a href="${escape(a.path)}">${escape(a.path.split("/").pop() ?? a.path)}</a>`)
          .join(" · ")}</p>`
      : "";

  const awaiting = s.awaiting
    ? s.awaiting === "error"
      ? `<p class="detail">Stopped on an error. Fix it, then <code>wf resume</code>.</p>`
      : `<p class="detail">Waiting on <code>${escape(s.awaiting)}</code>. Answer with <code>wf resume --pass</code> or <code>wf resume --fail "reason"</code>.</p>${toRead}`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(s.workflow)} — ${escape(s.runId)}</title>
<style>${CSS}</style>
</head>
<body>
  <main>
    <h1>${escape(s.workflow)} <span class="badge ${s.status}">${s.status}</span></h1>
    <div class="sub">${escape(s.runId)} · ${(s.ms / 1000).toFixed(1)}s total · ${rows.length} step${rows.length === 1 ? "" : "s"}</div>
    ${awaiting}
    <ol>
${items}
    </ol>
    <footer>Generated from <code>run.jsonl</code> — this page never saw the runner.</footer>
  </main>
</body>
</html>
`;
}
