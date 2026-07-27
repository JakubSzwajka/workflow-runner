/**
 * The only adapter in MVP.
 *
 * Deliberately NOT an abstraction. The second adapter (`claude -p`) gets
 * written concretely next to this one, and whatever is genuinely shared gets
 * extracted then. An interface designed against one implementation is guesswork.
 */
import { spawnSync } from "node:child_process";

export type ExecResult = {
  code: number;
  output: string;
};

/** Run a command through the shell, capturing combined output. */
export function exec(command: string, cwd: string, env?: Record<string, string>): ExecResult {
  const result = spawnSync(command, {
    shell: true,
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: env ? { ...process.env, ...env } : process.env,
  });

  if (result.error) {
    return { code: 1, output: `failed to start: ${result.error.message}` };
  }

  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  // A signalled process reports a null code; treat that as failure, not success.
  const code = result.status ?? 1;
  return { code, output };
}
