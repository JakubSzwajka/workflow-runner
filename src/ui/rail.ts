/**
 * The rail: every run in this directory, grouped by workflow.
 *
 * It takes a view model rather than the server's own entries, so nothing here
 * knows about directories, mtimes or ports — the rail renders runs, and the
 * server is the only thing that knows where they came from.
 *
 * The chrome is utilities; the list rows are `.runs` in `styles/shell.ts`,
 * because a row has three states (hover, selected, filtered out) and reads
 * far better as a component than as a class string repeated per run.
 */
import type { Summary } from "../report.ts";
import { escape } from "./escape.ts";

export type RailRun = { id: string; summary: Summary };

const AGO = [
  [86_400_000, "d"],
  [3_600_000, "h"],
  [60_000, "m"],
] as const;

export function ago(iso: string | undefined, now: number): string {
  if (!iso) return "";
  const delta = now - Date.parse(iso);
  for (const [ms, unit] of AGO) {
    if (delta >= ms) return `${Math.floor(delta / ms)}${unit} ago`;
  }
  return "just now";
}

// Short on purpose: the pane says what to do about it, and saying it twice in
// two different wordings reads as two separate pieces of news.
const EMPTY = `<div class="empty">No runs yet.</div>`;

/**
 * One run, in two lines rather than three.
 *
 * The status used to be a badge on its own line and the time a third line.
 * A dot carries the same four states in the space of a bullet, and the time
 * rides on the id row — which takes a row from 81px to about 48px, and the
 * rail from "eight runs fill the viewport" to twice that.
 *
 * The dot is colour-only, so the status is repeated as visually-hidden text.
 */
function item(run: RailRun, selected: string | undefined, now: number): string {
  const s = run.summary;
  // The filter reads this rather than the rendered markup, so a match on the
  // intent does not depend on how the intent happens to be wrapped.
  const haystack = escape(`${s.workflow} ${run.id} ${s.intent ?? ""} ${s.status}`.toLowerCase());
  return `<li data-find="${haystack}"><a class="${run.id === selected ? "on" : ""}" href="/run/${encodeURIComponent(run.id)}">
        <span class="top">
          <span class="dot ${s.status}"></span><span class="sr">${s.status}</span>
          <span class="rid">${escape(run.id)}</span>
          <span class="when">${ago(s.started, now)}</span>
        </span>
        ${s.intent ? `<span class="int">${escape(s.intent)}</span>` : ""}
      </a></li>`;
}

const HEADING = "text-[.68rem] font-medium text-muted px-3.5 mb-1";

const SEARCH_INPUT = [
  "w-full font-sans text-[.78rem] text-fg bg-bg appearance-none",
  "border border-line-strong rounded-[var(--radius-chip)] px-2 py-1",
  "placeholder:text-muted",
  "focus:outline-2 focus:outline-link focus:-outline-offset-1 focus:border-transparent",
].join(" ");

/**
 * Runs arrive newest-first and stay that way inside each group; the groups
 * themselves follow the workflow whose newest run is newest, so the workflow
 * you are actually working on stays at the top.
 */
export function rail(runs: RailRun[], selected: string | undefined, now: number): string {
  const groups = new Map<string, RailRun[]>();
  for (const run of runs) {
    const key = run.summary.workflow;
    const list = groups.get(key);
    if (list) list.push(run);
    else groups.set(key, [run]);
  }

  const body =
    runs.length === 0
      ? EMPTY
      : [...groups]
          .map(
            ([workflow, list], i) => `<div class="grp" data-find="${escape(workflow.toLowerCase())}">
      <h2 class="${HEADING} ${i === 0 ? "mt-0" : "mt-[.9rem]"}">${escape(workflow)}</h2>
      <ul class="runs">${list.map((r) => item(r, selected, now)).join("")}</ul>
    </div>`,
          )
          .join("");

  // The search box earns its place at about a dozen runs; below that it is
  // noise, and the rail is short enough to read.
  const search =
    runs.length >= 8
      ? `<div class="px-3.5 pb-2">
      <input id="rail-search" type="search" placeholder="Filter runs…" autocomplete="off" spellcheck="false" aria-label="Filter runs" class="${SEARCH_INPUT}">
    </div>`
      : "";

  return `<div class="flex items-baseline justify-between gap-2 px-3.5 pt-3.5 pb-2">
      <a class="font-mono font-semibold text-[.85rem] tracking-[-.02em] text-ink hover:no-underline hover:text-muted" href="/">wf</a>
      <span class="text-[.7rem] text-muted tabular-nums">${runs.length} run${runs.length === 1 ? "" : "s"}</span>
    </div>
    ${search}
    <nav class="flex-1 min-h-0 overflow-y-auto pb-4">${body}</nav>`;
}
