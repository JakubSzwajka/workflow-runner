/**
 * The committed stylesheet has to match the markup that asks for it.
 *
 * `src/ui/styles.gen.css` is build output that lives in git, which is what
 * keeps `npm install -g .` working with no build step. The price is a file
 * that can go stale: add a utility class to some markup, forget
 * `npm run styles`, and the page quietly loses a rule. Nothing else in the
 * repo would notice — so this does.
 *
 * It recompiles into a temp file and compares. That makes the check exact
 * rather than a heuristic about which classes are in use.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const COMMITTED = "src/ui/styles.gen.css";
const SOURCE = "src/ui/styles/app.css";
const CLI = "node_modules/.bin/tailwindcss";

test("the generated stylesheet is committed", () => {
  assert.ok(existsSync(COMMITTED), `${COMMITTED} must be committed — run \`npm run styles\``);
  const css = readFileSync(COMMITTED, "utf8");
  assert.ok(css.length > 500, "suspiciously small; did the compile fail?");
  assert.match(css, /--color-ink/, "the theme bridge reached the output");
});

test("and is in sync with the markup", { skip: !existsSync(CLI) && "tailwindcss CLI not installed" }, () => {
  const out = join(mkdtempSync(join(tmpdir(), "wf-styles-")), "check.css");
  execFileSync(CLI, ["-i", SOURCE, "-o", out, "--minify"], { stdio: "pipe" });

  assert.equal(
    readFileSync(out, "utf8"),
    readFileSync(COMMITTED, "utf8"),
    `${COMMITTED} is stale — run \`npm run styles\` and commit the result`,
  );
});
