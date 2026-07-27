/**
 * A local page over the journal.
 *
 * Like `report.ts`, this NEVER imports the runner. It reads run directories and
 * renders them; it cannot start, answer, or change a run. That is the rule the
 * whole design rests on, and a button that answered a gate would break it — the
 * page shows the command to paste instead.
 *
 * Styling follows the `teams` visual language (see theme.ts): warm light, ink as
 * the accent, colour only where it means something.
 */
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import type { Event } from "./journal.ts";
import { runBody, summarize, type Summary } from "./report.ts";
import { escape, RUN_STYLES, TOKENS } from "./theme.ts";

type RunEntry = { id: string; dir: string; summary: Summary; mtime: number; seq: number };

function readJournal(dir: string): Event[] {
  const file = join(dir, "run.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as Event];
      } catch {
        return []; // a half-written last line while a run is live
      }
    });
}

/** Every run under `runsRoot`, newest first. */
function listRuns(runsRoot: string): RunEntry[] {
  if (!existsSync(runsRoot)) return [];
  return readdirSync(runsRoot, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(runsRoot, e.name, "run.jsonl")))
    .map((e) => {
      const dir = join(runsRoot, e.name);
      const events = readJournal(dir);
      const last = events.at(-1);
      return {
        id: e.name,
        dir,
        summary: summarize(events),
        mtime: statSync(join(dir, "run.jsonl")).mtimeMs,
        seq: typeof last?.seq === "number" ? last.seq : 0,
      };
    })
    .sort((a, b) => b.id.localeCompare(a.id));
}

const AGO = [
  [86_400_000, "d"],
  [3_600_000, "h"],
  [60_000, "m"],
] as const;

function ago(iso: string | undefined, now: number): string {
  if (!iso) return "";
  const delta = now - Date.parse(iso);
  for (const [ms, unit] of AGO) {
    if (delta >= ms) return `${Math.floor(delta / ms)}${unit} ago`;
  }
  return "just now";
}

const LAYOUT_STYLES = `
.shell{display:grid;grid-template-columns:19rem 1fr;min-height:100dvh}
aside{background:var(--rail);border-right:1px solid var(--border);padding:1.25rem 0;overflow-y:auto}
aside h2{
  font-size:.68rem;text-transform:uppercase;letter-spacing:.07em;color:var(--subtle);
  margin:0 0 .6rem;padding:0 1.25rem;font-weight:600;
}
.runs{list-style:none;margin:0;padding:0 .6rem}
.runs a{
  display:block;padding:.55rem .65rem;border-radius:var(--radius-sm);
  color:var(--fg);text-decoration:none;margin-bottom:.15rem;
}
.runs a:hover{background:var(--sunk);text-decoration:none}
.runs a.on{background:var(--ink);color:#fff}
.runs a.on .rid,.runs a.on .when{color:rgba(255,255,255,.65)}
.runs .top{display:flex;align-items:center;gap:.4rem;justify-content:space-between}
.runs .wf{font-weight:600;font-size:.85rem}
.runs .rid{font-family:var(--mono);font-size:.68rem;color:var(--subtle);margin-top:.15rem}
.runs .when{font-size:.68rem;color:var(--subtle)}
.runs a.on .badge.paused{background:transparent;border-color:rgba(255,255,255,.3);color:#f0c980}
.runs a.on .badge.finished{background:transparent;border-color:rgba(255,255,255,.3);color:#7fd6a2}
main{padding:2.5rem 2.25rem;max-width:56rem;overflow-y:auto}
.empty{color:var(--muted);padding:2rem 1.25rem;font-size:.85rem}
.crumb{font-size:.75rem;color:var(--subtle);margin-bottom:.35rem;font-family:var(--mono)}
pre.file{
  background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);
  padding:1rem 1.1rem;overflow-x:auto;font-family:var(--mono);font-size:.78rem;line-height:1.6;
  white-space:pre-wrap;word-break:break-word;
}
`;

/** Poll for changes and swap the main pane. Keeps scroll position. */
const LIVE_SCRIPT = `
<script>
(function(){
  var key = location.pathname + location.search;
  setInterval(async function(){
    try {
      var r = await fetch('/api/state', {cache:'no-store'});
      var next = await r.text();
      if (window.__wfState === undefined) { window.__wfState = next; return; }
      if (next !== window.__wfState) {
        window.__wfState = next;
        var doc = new DOMParser().parseFromString(await (await fetch(key,{cache:'no-store'})).text(), 'text/html');
        var main = document.querySelector('main'), aside = document.querySelector('aside');
        if (main && doc.querySelector('main')) main.innerHTML = doc.querySelector('main').innerHTML;
        if (aside && doc.querySelector('aside')) aside.innerHTML = doc.querySelector('aside').innerHTML;
      }
    } catch (e) { /* server stopped; keep the last render */ }
  }, 1500);
})();
</script>`;

function page(title: string, runs: RunEntry[], selected: string | undefined, body: string): string {
  const now = Date.now();
  const items =
    runs.length === 0
      ? `<div class="empty">No runs yet.<br><br>Start one with <code>wf run &lt;name&gt;</code>.</div>`
      : `<ul class="runs">${runs
          .map(
            (r) => `<li><a class="${r.id === selected ? "on" : ""}" href="/run/${encodeURIComponent(r.id)}">
      <span class="top"><span class="wf">${escape(r.summary.workflow)}</span>
      <span class="badge ${r.summary.status}">${r.summary.status}</span></span>
      <span class="rid">${escape(r.id)}</span>
      <span class="when">${ago(r.summary.started, now)}</span>
    </a></li>`,
          )
          .join("")}</ul>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title>
<style>${TOKENS}${RUN_STYLES}${LAYOUT_STYLES}</style>
</head>
<body>
  <div class="shell">
    <aside>
      <h2>Runs</h2>
      ${items}
    </aside>
    <main>
${body}
    </main>
  </div>
${LIVE_SCRIPT}
</body>
</html>
`;
}

const MIME: Record<string, string> = {
  ".md": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jsonl": "text/plain; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

/**
 * Resolve a path inside a run directory, refusing anything that escapes it.
 * The server exposes agent output and artifacts — `../../.ssh/id_rsa` must not
 * resolve, however it is encoded.
 */
function safeJoin(root: string, rel: string): string | undefined {
  const target = resolve(root, normalize(decodeURIComponent(rel)).replace(/^(\.\.(\/|\\|$))+/, ""));
  return target === root || target.startsWith(root + sep) ? target : undefined;
}

export type ServeOptions = { runsRoot: string; port: number; host?: string };

export function serve(options: ServeOptions): ReturnType<typeof createServer> {
  const { runsRoot, port, host = "127.0.0.1" } = options;

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", `http://${host}:${port}`);
    const path = url.pathname;
    const runs = listRuns(runsRoot);

    // A cheap change token, so the page can poll without re-rendering anything.
    if (path === "/api/state") {
      res.writeHead(200, { "content-type": "text/plain", "cache-control": "no-store" });
      res.end(runs.map((r) => `${r.id}:${r.seq}:${r.mtime}`).join("|"));
      return;
    }

    if (path === "/") {
      const newest = runs[0];
      if (!newest) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(page("wf", runs, undefined, `<div class="empty">Nothing to show yet.</div>`));
        return;
      }
      res.writeHead(302, { location: `/run/${encodeURIComponent(newest.id)}` });
      res.end();
      return;
    }

    const runMatch = /^\/run\/([^/]+)(\/.*)?$/.exec(path);
    if (runMatch) {
      const id = decodeURIComponent(runMatch[1] ?? "");
      const entry = runs.find((r) => r.id === id);
      if (!entry) {
        res.writeHead(404, { "content-type": "text/html; charset=utf-8" });
        res.end(page("not found", runs, undefined, `<div class="empty">No run <code>${escape(id)}</code>.</div>`));
        return;
      }

      const rest = runMatch[2];
      if (!rest || rest === "/") {
        const events = readJournal(entry.dir);
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(page(`${entry.summary.workflow} — ${id}`, runs, id, runBody(events, `/run/${encodeURIComponent(id)}/`)));
        return;
      }

      // A file inside the run: artifacts, step output, the journal itself.
      const target = safeJoin(entry.dir, rest.slice(1));
      if (!target || !existsSync(target) || statSync(target).isDirectory()) {
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("not found");
        return;
      }
      const ext = extname(target);
      // Text renders in the shell so you keep the run list; anything else streams.
      if (ext === ".md" || ext === ".txt" || ext === ".jsonl") {
        const body = readFileSync(target, "utf8");
        const name = target.slice(entry.dir.length + 1);
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(
          page(
            name,
            runs,
            id,
            `<div class="crumb"><a href="/run/${encodeURIComponent(id)}">← ${escape(entry.summary.workflow)}</a></div>
  <div class="run-head"><h1>${escape(name.split("/").pop() ?? name)}</h1>
  <div class="run-meta">${escape(name)}</div></div>
  <pre class="file">${escape(body)}</pre>`,
          ),
        );
        return;
      }
      res.writeHead(200, { "content-type": MIME[ext] ?? "application/octet-stream" });
      createReadStream(target).pipe(res);
      return;
    }

    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  });

  server.listen(port, host);
  return server;
}
