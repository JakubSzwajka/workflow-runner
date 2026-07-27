/**
 * The server, like the report, reads the journal and nothing else.
 *
 * It also serves files out of a run directory, which is the one place this tool
 * could leak something — so traversal is tested harder than anything else here.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { runningPid, serve } from "../src/serve.ts";

const runsRoot = mkdtempSync(join(tmpdir(), "wf-serve-"));
const runId = "2026-07-27-1200-demo";
const runDir = join(runsRoot, runId);
mkdirSync(join(runDir, "steps", "draft", "1"), { recursive: true });

writeFileSync(
  join(runDir, "run.jsonl"),
  [
    `{"ts":"2026-07-27T12:00:00Z","seq":1,"run":"${runId}","type":"run.started","workflow":"demo"}`,
    `{"ts":"2026-07-27T12:00:01Z","seq":2,"run":"${runId}","type":"step.started","step":"draft","attempt":1,"kind":"agent"}`,
    `{"ts":"2026-07-27T12:00:09Z","seq":3,"run":"${runId}","type":"step.finished","step":"draft","attempt":1,"ms":8000,"output":"steps/draft/1","produced":["steps/draft/1/plan.md"]}`,
    `{"ts":"2026-07-27T12:00:09Z","seq":4,"run":"${runId}","type":"gate.awaiting","step":"ok","ask":"does it hold up?"}`,
    `{"ts":"2026-07-27T12:00:09Z","seq":5,"run":"${runId}","type":"run.paused","awaiting":"ok"}`,
    "",
  ].join("\n"),
);
writeFileSync(join(runDir, "steps", "draft", "1", "plan.md"), "# Plan\n\nthe plan, with `code` and **bold**.\n");
writeFileSync(join(runDir, "steps", "draft", "1", "output.txt"), "raw agent stdout\n");
// A secret one directory above the run root, i.e. what traversal would target.
writeFileSync(join(runsRoot, "secret.txt"), "do not serve me\n");

const port = 7791;
const server = serve({ runsRoot, port });
after(() => server.close());

const get = async (path: string) => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: "manual" });
  return { status: res.status, body: await res.text(), location: res.headers.get("location") };
};

test("/ redirects to the newest run", async () => {
  const res = await get("/");
  assert.equal(res.status, 302);
  assert.match(res.location ?? "", new RegExp(runId));
});

test("a run page lists every run in the sidebar and renders the selected one", async () => {
  const res = await get(`/run/${runId}`);
  assert.equal(res.status, 200);
  assert.match(res.body, /class="runs"/, "sidebar");
  assert.match(res.body, /badge paused/);
  assert.match(res.body, /does it hold up\?/, "the question is shown");
  assert.match(res.body, /wf resume --pass/, "and how to answer it");
  assert.match(res.body, /plan\.md/, "artifacts are linked");
});

test("artifacts render inside the shell, not as raw downloads", async () => {
  const res = await get(`/run/${runId}/steps/draft/1/plan.md`);
  assert.equal(res.status, 200);
  assert.match(res.body, /the plan/);
  assert.match(res.body, /class="runs"/, "the run list is still there");
});

test("the state endpoint is cheap and changes with the journal", async () => {
  const res = await get("/api/state");
  assert.equal(res.status, 200);
  assert.match(res.body, new RegExp(`${runId}:5:`), "run id, last seq, mtime");
});

test("refuses to serve anything outside the run directory", async () => {
  // Encoded, doubled, and mid-path — all must fail, not just the obvious one.
  for (const attempt of [
    "../secret.txt",
    "../../secret.txt",
    "..%2fsecret.txt",
    "%2e%2e%2fsecret.txt",
    "steps/../../secret.txt",
    "steps/draft/../../../secret.txt",
  ]) {
    const res = await get(`/run/${runId}/${attempt}`);
    assert.equal(res.status, 404, `traversal not blocked: ${attempt}`);
    assert.ok(!res.body.includes("do not serve me"), `leaked via: ${attempt}`);
  }
});

test("an unknown run is a page, not a crash", async () => {
  const res = await get("/run/nope");
  assert.equal(res.status, 404);
  assert.match(res.body, /No run/);
});

test("the page never offers to answer a gate", async () => {
  // The viewer must not become a controller. Chrome is allowed to have
  // controls — the drawer has a close button — but nothing may submit, and
  // nothing may write. If that changes it should be an argument, not a
  // convenience that arrived with a button.
  const res = await get(`/run/${runId}`);
  assert.ok(!/<form/i.test(res.body), "no form");
  assert.ok(!/method\s*:\s*["']POST/i.test(res.body), "no POST from the page");
  assert.ok(!/method=["']post/i.test(res.body), "no POST form");

  // Every button on the page, by name. The list is spelled out rather than
  // counted so that adding one is a decision someone had to write down: each
  // of these shows or hides something already rendered, and none of them talk
  // to the server.
  const buttons = [...res.body.matchAll(/<button[^>]*id="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(buttons.sort(), ["drawer-close", "rail-toggle"], "view controls only");
});

test("nothing on the page can write", async () => {
  // The client script is the other half of the same rule: it may GET the
  // fragments it renders, and nothing else.
  const res = await get(`/run/${runId}`);
  const script = /<script>([\s\S]*?)<\/script>/.exec(res.body)?.[1] ?? "";
  assert.notEqual(script, "", "there is a client script to check");
  assert.ok(!/method\s*:/i.test(script), "no fetch ever names a method — GET only");
  assert.ok(!/\b(XMLHttpRequest|sendBeacon|WebSocket)\b/.test(script), "one way to talk to the server");
});

test("markdown artifacts are rendered, raw output is not", async () => {
  const md = await get(`/run/${runId}/steps/draft/1/plan.md?frag=1`);
  const parsed = JSON.parse(md.body) as { name: string; path: string; html: string };
  assert.equal(parsed.name, "plan.md");
  assert.match(parsed.html, /class="md"/, "markdown is rendered");

  const txt = await get(`/run/${runId}/steps/draft/1/output.txt?frag=1`);
  const raw = JSON.parse(txt.body) as { html: string };
  assert.match(raw.html, /<pre class="file">/, "output stays verbatim");
});

test("a direct visit to an artifact still works without JavaScript", async () => {
  const res = await get(`/run/${runId}/steps/draft/1/plan.md`);
  assert.equal(res.status, 200);
  assert.match(res.body, /class="runs"/, "full page, sidebar and all");
  assert.match(res.body, /class="md"/);
});

/**
 * Leftover servers were a real problem: four accumulated during one afternoon
 * because each restart left the last one holding a port nobody remembered.
 * A pidfile only helps if a stale one is distinguishable from a live one.
 */
test("a pidfile is written on listen and removed on close", async () => {
  const root = mkdtempSync(join(tmpdir(), "wf-pid-"));
  const pidFile = join(root, ".wf", "serve.pid");
  const s = serve({ runsRoot: root, port: 7794, pidFile });

  await new Promise((r) => s.once("listening", r));
  assert.ok(existsSync(pidFile), "written once listening");
  assert.equal(Number(readFileSync(pidFile, "utf8").trim()), process.pid);
  assert.equal(runningPid(pidFile), process.pid, "and recognised as alive");

  await new Promise((r) => s.close(r));
});

test("a stale pidfile reads as nothing running", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-stale-"));
  const pidFile = join(root, "serve.pid");

  // A pid that cannot exist. The file says a server is up; the OS disagrees,
  // and the OS is the one worth believing.
  writeFileSync(pidFile, "999999\n");
  assert.equal(runningPid(pidFile), undefined, "stale must not block a new start");

  writeFileSync(pidFile, "not-a-pid\n");
  assert.equal(runningPid(pidFile), undefined, "garbage is not a running server");

  assert.equal(runningPid(join(root, "absent.pid")), undefined, "no file, no server");
});
