import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { commandFor, loadConfig, shellQuote } from "../src/config.ts";

const write = (yaml: string): string => {
  const path = join(mkdtempSync(join(tmpdir(), "wf-config-")), "config.yaml");
  writeFileSync(path, yaml);
  return path;
};

test("falls back to built-in providers when there is no config file", () => {
  const config = loadConfig(join(tmpdir(), "definitely-not-here-wf.yaml"));
  assert.equal(config.defaultProvider, "claude");
  assert.ok(config.providers.claude);
});

test("the built-in loop ceiling is low, and a config can move it", () => {
  // The default is what protects a machine where nobody has written a config,
  // which is exactly the machine most likely to leave an agent loop running.
  assert.equal(loadConfig(join(tmpdir(), "definitely-not-here-wf.yaml")).maxAttempts, 3);
  assert.equal(loadConfig(write("max_attempts: 8\n")).maxAttempts, 8);
  assert.throws(() => loadConfig(write("max_attempts: 0\n")), /at least 1/);
  assert.throws(() => loadConfig(write("max_attempts: lots\n")), /whole number/);
});

test("a nearer config layers over a further one", () => {
  // Global sets the machine default; a repo overrides it without touching it.
  // This is what lets sandbox/ use a fake provider without leaking anywhere.
  const global = write("default_provider: claude\nproviders:\n  shared: from-global {prompt}\n");
  const repo = write("default_provider: fake\nproviders:\n  fake: ./fake.sh {prompt}\n");

  const config = loadConfig(global, repo);
  assert.equal(config.defaultProvider, "fake", "the repo wins");
  assert.equal(config.providers.shared, "from-global {prompt}", "global entries survive");
  assert.ok(config.providers.claude, "built-ins survive both");
});

test("a repo config that only adds providers keeps the global default", () => {
  const global = write("default_provider: codex\n");
  const repo = write("providers:\n  extra: tool {prompt}\n");
  const config = loadConfig(global, repo);
  assert.equal(config.defaultProvider, "codex");
  assert.ok(config.providers.extra);
});

test("user providers merge over the built-ins", () => {
  const config = loadConfig(write("default_provider: pi\nproviders:\n  pi: pi run {prompt}\n"));
  assert.equal(config.defaultProvider, "pi");
  assert.equal(config.providers.pi, "pi run {prompt}");
  assert.ok(config.providers.claude, "built-ins survive");
});

test("rejects a default_provider that is not defined", () => {
  assert.throws(() => loadConfig(write("default_provider: ghost\n")), /not in providers/);
});

test("substitutes the prompt into the template", () => {
  const config = loadConfig(write("providers:\n  x: mytool --go {prompt} --end\n"));
  assert.equal(commandFor(config, "x", "hello"), "mytool --go 'hello' --end");
});

test("appends the prompt when the template has no placeholder", () => {
  const config = loadConfig(write("providers:\n  x: mytool\n"));
  assert.equal(commandFor(config, "x", "hello"), "mytool 'hello'");
});

test("uses the default provider when a step names none", () => {
  const config = loadConfig(write("default_provider: x\nproviders:\n  x: mytool {prompt}\n"));
  assert.equal(commandFor(config, undefined, "hi"), "mytool 'hi'");
});

test("names the known providers when one is missing", () => {
  const config = loadConfig(write("providers:\n  x: mytool {prompt}\n"));
  assert.throws(() => commandFor(config, "nope", "hi"), /unknown provider `nope`/);
  assert.throws(() => commandFor(config, "nope", "hi"), /known: claude, codex, x/);
});

test("quotes prompts so the shell cannot interpret them", () => {
  // Prompts routinely contain all of these. Any one of them unquoted is either
  // a broken command or an injection.
  const nasty = `it's $(rm -rf /) \`whoami\` "quoted" $HOME\nnewline`;
  const quoted = shellQuote(nasty);
  assert.ok(quoted.startsWith("'") && quoted.endsWith("'"));
  assert.ok(!quoted.includes("$(rm -rf /)'"), "command substitution stays inside quotes");
  assert.match(quoted, /'\\''/, "embedded single quotes are escaped");
});

test("a quoted prompt survives a real shell round-trip", async () => {
  const { execFileSync } = await import("node:child_process");
  const prompt = `it's a "test" with $HOME and \`backticks\``;
  const out = execFileSync("sh", ["-c", `printf %s ${shellQuote(prompt)}`], { encoding: "utf8" });
  assert.equal(out, prompt, "what the shell passes along is exactly what we wrote");
});
