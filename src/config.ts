/**
 * Provider config: how `agent:` turns into a command.
 *
 * Lives at ~/.wf/config.yaml. Entirely optional — the built-in defaults cover
 * the CLIs most likely to be installed, so `agent:` works with no config at all.
 *
 *   default_provider: claude
 *   providers:
 *     claude: claude -p {prompt}
 *     codex:  codex exec {prompt}
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";

export type Config = {
  defaultProvider: string;
  providers: Record<string, string>;
};

export const CONFIG_PATH = join(homedir(), ".wf", "config.yaml");

const BUILT_IN: Config = {
  defaultProvider: "claude",
  providers: {
    claude: "claude -p {prompt}",
    codex: "codex exec {prompt}",
  },
};

export function loadConfig(path = CONFIG_PATH): Config {
  if (!existsSync(path)) return BUILT_IN;

  let doc: unknown;
  try {
    doc = parseYaml(readFileSync(path, "utf8"));
  } catch (err) {
    throw new Error(`${path}: ${(err as Error).message}`);
  }
  if (doc === null || typeof doc !== "object") return BUILT_IN;

  const raw = doc as Record<string, unknown>;
  const providers = { ...BUILT_IN.providers };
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

  return { defaultProvider: requested ?? BUILT_IN.defaultProvider, providers };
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
      `unknown provider \`${name}\` — known: ${Object.keys(config.providers).join(", ")}. Add it to ${CONFIG_PATH}`,
    );
  }
  return template.includes("{prompt}")
    ? template.replaceAll("{prompt}", shellQuote(prompt))
    : `${template} ${shellQuote(prompt)}`;
}
