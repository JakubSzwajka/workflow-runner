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
