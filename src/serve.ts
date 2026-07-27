/**
 * A local page over the journal.
 *
 * Like `report.ts`, this NEVER imports the runner. It reads run directories and
 * renders them; it cannot start, answer, or change a run. That is the rule the
 * whole design rests on, and a button that answered a gate would break it — the
 * page shows the command to paste instead.
 *
 * What is left here after the split is routing and the filesystem. Everything
 * that produces markup lives in `ui/`; see `theme.ts` for the map.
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
import { escape } from "./ui/escape.ts";
import { page } from "./ui/layout.ts";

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
    const now = Date.now();
    const html = (title: string, selected: string | undefined, body: string) =>
      page(title, runs, selected, body, now);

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
        res.end(
          html(
            "wf",
            undefined,
            `<div class="empty">No runs in this directory yet. Start one with <code>wf run &lt;name&gt;</code> and it appears here.</div>`,
          ),
        );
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
        res.end(html("not found", undefined, `<div class="empty">No run <code>${escape(id)}</code>.</div>`));
        return;
      }

      const rest = runMatch[2];
      if (!rest || rest === "/") {
        const events = readJournal(entry.dir);
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(
          html(
            `${entry.summary.workflow} — ${id}`,
            id,
            runBody(events, `/run/${encodeURIComponent(id)}/`),
          ),
        );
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

        // The drawer and the inline preview both ask for a fragment; a direct
        // visit gets a whole page, so every link works with JavaScript off.
        if (url.searchParams.get("frag") === "1") {
          res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
          res.end(JSON.stringify({ name: short, path: name, html: rendered }));
          return;
        }
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(
          html(
            name,
            id,
            `<div class="font-mono text-[.75rem] text-muted mb-2"><a href="/run/${encodeURIComponent(id)}">← ${escape(entry.summary.workflow)}</a></div>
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
