/**
 * Provider config: how `agent:` turns into a command.
 *
 *   built-ins        →  ~/.wf/config.yaml  →  ./.wf/config.yaml
 *   (claude, codex)      every repo            this repo wins
 *
 * Same shadowing rule as workflows, and for the same reason: a project should
 * be able to override the machine-wide default without touching it. It's also
 * what makes `sandbox/` possible — a fake provider there cannot leak into real
 * work elsewhere.
 *
 * All three layers are optional; the built-ins alone make `agent:` work.
 *
 *   default_provider: claude
 *   max_attempts: 3
 *   providers:
 *     claude: claude -p {prompt}
 *     codex:  codex exec {prompt}
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";

export type Config = {
  defaultProvider: string;
  providers: Record<string, string>;
  /** Attempts any one step gets before the run parks. A step's `max:` wins. */
  maxAttempts: number;
};

export const GLOBAL_CONFIG = join(homedir(), ".wf", "config.yaml");
export const REPO_CONFIG = join(".wf", "config.yaml");

const BUILT_IN: Config = {
  defaultProvider: "claude",
  providers: {
    claude: "claude -p {prompt}",
    codex: "codex exec {prompt}",
  },
  // Deliberately low. An `on_fail` cycle between two agents is a way to spend
  // real money while nobody is watching, and a ceiling that parks the run is
  // recoverable — raise `max:` and resume — in a way a drained account is not.
  maxAttempts: 3,
};

/** Fold one config file over what's accumulated so far. */
function layer(base: Config, path: string): Config {
  if (!existsSync(path)) return base;

  let doc: unknown;
  try {
    doc = parseYaml(readFileSync(path, "utf8"));
  } catch (err) {
    throw new Error(`${path}: ${(err as Error).message}`);
  }
  if (doc === null || typeof doc !== "object") return base;

  const raw = doc as Record<string, unknown>;
  const providers = { ...base.providers };
  if (raw.providers && typeof raw.providers === "object") {
    for (const [name, command] of Object.entries(raw.providers as Record<string, unknown>)) {
      if (typeof command === "string" && command.trim() !== "") providers[name] = command;
    }
  }

  const requested = typeof raw.default_provider === "string" ? raw.default_provider : undefined;
  if (requested && !providers[requested]) {
    throw new Error(
      `${path}: default_provider \`${requested}\` is not in providers (${Object.keys(providers).join(", ")})`,
    );
  }

  let maxAttempts = base.maxAttempts;
  if ("max_attempts" in raw) {
    const value = raw.max_attempts;
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
      throw new Error(`${path}: max_attempts must be a whole number of attempts, at least 1`);
    }
    maxAttempts = value;
  }

  return { defaultProvider: requested ?? base.defaultProvider, providers, maxAttempts };
}

/**
 * Load config, nearest wins. Pass explicit paths only in tests — normal use
 * reads the global file then the repo one.
 */
export function loadConfig(...paths: string[]): Config {
  const files = paths.length > 0 ? paths : [GLOBAL_CONFIG, resolve(REPO_CONFIG)];
  return files.reduce(layer, BUILT_IN);
}

/** Wrap a string so a shell treats it as one literal argument. */
export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

/**
 * Turn a provider template plus a prompt into a runnable command.
 * The prompt is quoted, never interpolated raw — prompts contain quotes,
 * newlines, backticks and `$`, all of which the shell would otherwise eat.
 */
export function commandFor(config: Config, provider: string | undefined, prompt: string): string {
  const name = provider ?? config.defaultProvider;
  const template = config.providers[name];
  if (!template) {
    throw new Error(
      `unknown provider \`${name}\` — known: ${Object.keys(config.providers).join(", ")}. Add it to ${REPO_CONFIG} or ${GLOBAL_CONFIG}`,
    );
  }
  return template.includes("{prompt}")
    ? template.replaceAll("{prompt}", shellQuote(prompt))
    : `${template} ${shellQuote(prompt)}`;
}
