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
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import type { Event } from "./journal.ts";
import { markdownToHtml } from "./markdown.ts";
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
/* Scoped to the rail: the drawer is an <aside> too, and an unscoped rule here
   was uppercasing every markdown heading rendered inside it. */
.rail{background:var(--rail);border-right:1px solid var(--border);padding:1.25rem 0;overflow-y:auto}
.rail h2{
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
/* Ten runs of the same workflow look identical without this. The intent is
   what actually tells them apart, so it goes in the list. */
.runs .int{
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
  font-size:.72rem;color:var(--muted);margin-top:.2rem;
}
.runs a.on .int{color:rgba(255,255,255,.75)}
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

/* ── Drawer ────────────────────────────────────────────────────────────────
   Artifacts open here rather than navigating away, so you keep the timeline
   while reading the thing it produced. Shadow is allowed: it floats. */
.scrim{
  position:fixed;inset:0;background:rgba(31,30,27,.28);opacity:0;pointer-events:none;
  transition:opacity .18s ease;z-index:20;
}
.drawer{
  position:fixed;top:0;right:0;bottom:0;width:min(46rem,72vw);
  background:var(--bg);border-left:1px solid var(--border-strong);
  box-shadow:-16px 0 40px rgba(31,30,27,.10);
  transform:translateX(100%);transition:transform .2s cubic-bezier(.32,.72,0,1);
  z-index:21;display:flex;flex-direction:column;
}
body.open .scrim{opacity:1;pointer-events:auto}
body.open .drawer{transform:none}
.drawer header{
  display:flex;align-items:center;justify-content:space-between;gap:1rem;
  padding:1rem 1.5rem;border-bottom:1px solid var(--border);background:var(--surface);
}
.drawer h3{margin:0;font-size:.92rem;font-weight:600}
.drawer .path{font-family:var(--mono);font-size:.7rem;color:var(--subtle);margin-top:.15rem}
.drawer .close{
  border:1px solid var(--border-strong);background:var(--bg);color:var(--muted);
  border-radius:var(--radius-sm);padding:.25rem .55rem;cursor:pointer;font-size:.75rem;line-height:1.4;
}
.drawer .close:hover{background:var(--sunk);color:var(--fg)}
.drawer .body{padding:1.5rem;overflow-y:auto;flex:1}

/* Rendered markdown. Comfortable, not dense — same as everything else. */
.md{font-size:.88rem;line-height:1.65;max-width:44rem}
.md h1,.md h2,.md h3,.md h4{line-height:1.3;margin:1.6rem 0 .5rem;font-weight:600}
.md h1{font-size:1.15rem}
.md h2{font-size:1rem;padding-bottom:.3rem;border-bottom:1px solid var(--border)}
.md h3{font-size:.92rem}
.md h4{font-size:.86rem;color:var(--muted)}
.md > :first-child{margin-top:0}
.md p{margin:.7rem 0}
.md ul,.md ol{margin:.6rem 0;padding-left:1.3rem}
.md li{margin:.25rem 0}
.md code{background:var(--sunk);padding:.1rem .3rem;border-radius:.25rem}
.md pre{
  background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);
  padding:.85rem 1rem;overflow-x:auto;margin:.8rem 0;
}
.md pre code{background:none;padding:0;font-size:.78rem;line-height:1.55}
.md blockquote{
  margin:.8rem 0;padding:.1rem 0 .1rem .9rem;border-left:2px solid var(--border-strong);
  color:var(--muted);
}
.md hr{border:none;border-top:1px solid var(--border);margin:1.5rem 0}
.md strong{font-weight:600;color:var(--ink)}
.md table{border-collapse:collapse;margin:.8rem 0;font-size:.82rem}
.md td,.md th{border:1px solid var(--border);padding:.35rem .6rem;text-align:left}
`;

/**
 * Two behaviours, both progressive enhancement — every link still works with
 * JS off, it just navigates instead of sliding in.
 *
 *   1. poll a cheap state token and swap the panes, keeping scroll position
 *   2. open artifacts in a drawer rather than leaving the timeline
 */
const CLIENT_SCRIPT = `
<script>
(function(){
  var body = document.body;
  var drawer = document.getElementById('drawer');
  var title = document.getElementById('drawer-title');
  var path = document.getElementById('drawer-path');
  var content = document.getElementById('drawer-body');

  function close(){ body.classList.remove('open'); history.replaceState(null,'',location.pathname); }

  async function open(href, push){
    try {
      var res = await fetch(href + (href.indexOf('?') < 0 ? '?' : '&') + 'frag=1', {cache:'no-store'});
      if (!res.ok) { location.href = href; return; }
      var data = await res.json();
      title.textContent = data.name;
      path.textContent = data.path;
      content.innerHTML = data.html;
      content.scrollTop = 0;
      body.classList.add('open');
      if (push !== false) history.replaceState(null, '', location.pathname + '?open=' + encodeURIComponent(data.path));
    } catch (e) { location.href = href; }
  }

  document.addEventListener('click', function(ev){
    var a = ev.target.closest && ev.target.closest('a[data-file]');
    if (!a || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button !== 0) return;
    ev.preventDefault();
    open(a.getAttribute('data-file'));
  });
  document.addEventListener('keydown', function(ev){ if (ev.key === 'Escape') close(); });
  document.getElementById('drawer-close').addEventListener('click', close);
  document.getElementById('scrim').addEventListener('click', close);

  // Deep link: /run/<id>?open=<path> restores the drawer on load.
  var wanted = new URLSearchParams(location.search).get('open');
  if (wanted) open(location.pathname.replace(/\\/$/, '') + '/' + wanted, false);

  setInterval(async function(){
    try {
      var next = await (await fetch('/api/state', {cache:'no-store'})).text();
      if (window.__wfState === undefined) { window.__wfState = next; return; }
      if (next !== window.__wfState) {
        window.__wfState = next;
        var html = await (await fetch(location.pathname, {cache:'no-store'})).text();
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var main = document.querySelector('main'), rail = document.querySelector('.rail');
        if (main && doc.querySelector('main')) main.innerHTML = doc.querySelector('main').innerHTML;
        if (rail && doc.querySelector('.rail')) rail.innerHTML = doc.querySelector('.rail').innerHTML;
      }
    } catch (e) { /* server stopped; keep the last render */ }
  }, 1500);
})();
</script>`;

const DRAWER_MARKUP = `
  <div class="scrim" id="scrim"></div>
  <aside class="drawer" id="drawer" aria-hidden="true">
    <header>
      <div><h3 id="drawer-title"></h3><div class="path" id="drawer-path"></div></div>
      <button class="close" id="drawer-close">Esc</button>
    </header>
    <div class="body" id="drawer-body"></div>
  </aside>`;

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
      ${r.summary.intent ? `<span class="int">${escape(r.summary.intent)}</span>` : ""}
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
    <aside class="rail">
      <h2>Runs</h2>
      ${items}
    </aside>
    <main>
${body}
    </main>
  </div>
${DRAWER_MARKUP}
${CLIENT_SCRIPT}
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

/**
 * Who, if anyone, is already serving here.
 *
 * A stale pidfile is common — a crash, a reboot, a `kill -9` — so the file
 * alone proves nothing. `kill(pid, 0)` asks the OS whether the process exists
 * without touching it, which is the only answer worth trusting.
 */
export function runningPid(pidFile: string): number | undefined {
  if (!existsSync(pidFile)) return undefined;
  const pid = Number(readFileSync(pidFile, "utf8").trim());
  if (!Number.isInteger(pid) || pid <= 0) return undefined;
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    return undefined; // dead: the file outlived the process
  }
}

export type ServeOptions = {
  runsRoot: string;
  port: number;
  host?: string;
  /** Exit after this long with nobody looking. 0 disables. */
  idleMs?: number;
  pidFile?: string;
  onIdle?: () => void;
};

export function serve(options: ServeOptions): ReturnType<typeof createServer> {
  const { runsRoot, port, host = "127.0.0.1", idleMs = 0, pidFile, onIdle } = options;

  /**
   * Shut down when nobody is watching.
   *
   * The page polls every 1.5s, so an open tab keeps this alive indefinitely and
   * a closed one stops the clock immediately. The server therefore lives
   * exactly as long as someone is looking at it, which is the behaviour you
   * want from something you start and forget.
   */
  let idleTimer: NodeJS.Timeout | undefined;
  const touch = () => {
    if (idleMs <= 0) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      onIdle?.();
      cleanup();
      server.close(() => process.exit(0));
    }, idleMs);
    idleTimer.unref();
  };

  const cleanup = () => {
    if (pidFile && existsSync(pidFile) && Number(readFileSync(pidFile, "utf8").trim()) === process.pid) {
      rmSync(pidFile, { force: true });
    }
  };

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    touch();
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
      const isText = ext === ".md" || ext === ".txt" || ext === ".jsonl" || ext === ".json";
      if (isText) {
        const raw = readFileSync(target, "utf8");
        const name = target.slice(entry.dir.length + 1);
        const short = name.split("/").pop() ?? name;
        // Markdown gets rendered; everything else stays verbatim, because the
        // point of `output.txt` is to see exactly what the agent printed.
        const rendered =
          ext === ".md"
            ? `<div class="md">${markdownToHtml(raw)}</div>`
            : `<pre class="file">${escape(raw)}</pre>`;

        // The drawer asks for a fragment; a direct visit gets a whole page, so
        // every link still works with JavaScript off.
        if (url.searchParams.get("frag") === "1") {
          res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
          res.end(JSON.stringify({ name: short, path: name, html: rendered }));
          return;
        }
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(
          page(
            name,
            runs,
            id,
            `<div class="crumb"><a href="/run/${encodeURIComponent(id)}">← ${escape(entry.summary.workflow)}</a></div>
  <div class="run-head"><h1>${escape(short)}</h1>
  <div class="run-meta">${escape(name)}</div></div>
  ${rendered}`,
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

  server.listen(port, host, () => {
    if (pidFile) {
      mkdirSync(dirname(pidFile), { recursive: true });
      writeFileSync(pidFile, `${process.pid}\n`);
    }
    touch();
  });

  // Leaving a pidfile behind is how the next start gets confused, so remove it
  // on every ordinary exit — including ctrl-c, which is how this usually ends.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, () => {
      cleanup();
      process.exit(0);
    });
  }
  process.once("exit", cleanup);

  return server;
}
