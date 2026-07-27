/**
 * Parse and validate a workflow file.
 *
 * Pure functions over a string. No filesystem, no execution — everything here
 * is testable without touching the world, which is why it's build-order step 1.
 */
import { createHash } from "node:crypto";
import { parse as parseYaml } from "yaml";

export type Step = {
  id: string;
  /** A shell command. Exit 0 continues. */
  run?: string;
  /** A prompt for an agent. Runs headlessly through a provider. */
  agent?: string;
  /** Which provider runs `agent:`. Defaults to config's default_provider. */
  provider?: string;
  /** A question for a human. The run pauses and the process exits. */
  ask?: string;
  /** Files the step must leave in its own directory, or it counts as failed. */
  produce?: string | string[];
  /** Id of a step to jump back to when this one fails. */
  on_fail?: string;
  /** How many attempts this step gets before the run parks. */
  max?: number;
};

export type Workflow = {
  name: string;
  /**
   * What this run is *about*, described rather than given. Its presence makes
   * `--intent` required; its text is what the user is told when they omit one.
   */
  intent?: string;
  steps: Step[];
};

const WORKFLOW_KEYS = new Set(["name", "intent", "steps"]);
const STEP_KEYS = new Set(["id", "run", "agent", "provider", "ask", "produce", "on_fail", "max"]);

/**
 * The fields that decide what a step *does*.
 *
 * This is the rule behind `fingerprint`: `on_fail` and `max` change the shape
 * of the workflow around a step, not the work it already did, so editing them
 * must not invalidate a result that is still perfectly good.
 */
const DEFINING_KEYS = ["run", "agent", "provider", "ask", "produce"] as const;

/**
 * What the runner itself contributes to an `agent:` step's definition.
 *
 * The preamble is code, not YAML, so upgrading `wf` changes what every agent
 * step is asked to do without a byte of the workflow file moving — and the
 * "this step has changed since it ran" refusal could not see it. Folding a
 * version into the hash makes that refusal cover the runner too.
 *
 * Bump it when the preamble's *contract* changes, not when its wording does.
 *
 *   1  the original preamble
 *   2  verdict.txt — an agent step answers PASS or BLOCK
 */
const CONTRACT_VERSION = 2;

/**
 * A short hash of what a step does, recorded with its result.
 *
 * Replay trusts the journal, which is what makes resuming cheap — and what made
 * editing a *finished* step and resuming quietly reuse the old result. The hash
 * is how a later process notices. `id` is deliberately out of it: renaming a
 * step orphans its events, so it re-runs anyway.
 */
export function fingerprint(step: Step): string {
  const defining = DEFINING_KEYS.map((key) => {
    const value = step[key];
    if (value === undefined) return null;
    return key === "produce" ? (Array.isArray(value) ? value : [value]) : value;
  });
  // Only `agent:` steps carry the preamble, so only they are disturbed when it
  // changes. A `run:` step's hash stays byte-identical across this upgrade.
  const payload = step.agent ? [CONTRACT_VERSION, defining] : defining;
  return createHash("sha1").update(JSON.stringify(payload)).digest("hex").slice(0, 12);
}

/**
 * Fields we designed, then deliberately postponed out of MVP. Naming them
 * produces a useful error instead of a confusing "unknown field", and stops
 * them creeping back in one workflow at a time.
 */
const POSTPONED: Record<string, string> = {
  done_when: "postponed — a step finishes when its command exits 0 and its `produce:` files exist",
  gate: "gates collapsed into steps — use `ask:` on a step of its own",
  repeat_with: "postponed — no loops in MVP",
  retries: "postponed — a failing step pauses the run",
  by: "postponed — `run:` is a command, `agent:` is a model, `ask:` is a human",
  skip_when: "postponed",
  do: "use `agent:` for a prompt, or `run:` for a command",
};

export class ValidationError extends Error {
  // Written out longhand rather than as a parameter property: Node runs these
  // files by stripping types, and a parameter property would need rewriting.
  readonly problems: string[];

  constructor(problems: string[]) {
    super(`invalid workflow:\n  ${problems.join("\n  ")}`);
    this.name = "ValidationError";
    this.problems = problems;
  }
}

/** Validate an already-parsed document. Returns problems; empty means valid. */
export function validate(doc: unknown): string[] {
  const problems: string[] = [];

  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    return ["workflow must be a mapping with `name` and `steps`"];
  }
  const raw = doc as Record<string, unknown>;

  for (const key of Object.keys(raw)) {
    if (!WORKFLOW_KEYS.has(key)) {
      const why = POSTPONED[key];
      problems.push(why ? `\`${key}\`: ${why}` : `unknown top-level key \`${key}\``);
    }
  }

  if (typeof raw.name !== "string" || raw.name.trim() === "") {
    problems.push("`name` must be a non-empty string");
  }

  // `intent:` holds the description shown when a run is started without one,
  // so an empty string would produce a demand with no explanation attached.
  if ("intent" in raw && (typeof raw.intent !== "string" || raw.intent.trim() === "")) {
    problems.push("`intent` must describe what the run needs, e.g. `intent: what to build, in a sentence`");
  }

  if (!Array.isArray(raw.steps) || raw.steps.length === 0) {
    problems.push("`steps` must be a non-empty list");
    return problems;
  }

  const ids = new Set<string>();
  raw.steps.forEach((entry, i) => {
    const where = `step ${i + 1}`;
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      problems.push(`${where}: must be a mapping`);
      return;
    }
    const step = entry as Record<string, unknown>;
    const label = typeof step.id === "string" ? `step \`${step.id}\`` : where;

    for (const key of Object.keys(step)) {
      if (!STEP_KEYS.has(key)) {
        const why = POSTPONED[key];
        problems.push(why ? `${label}: \`${key}\` ${why}` : `${label}: unknown field \`${key}\``);
      }
    }

    if (typeof step.id !== "string" || step.id.trim() === "") {
      problems.push(`${where}: \`id\` must be a non-empty string`);
    } else if (ids.has(step.id)) {
      problems.push(`${label}: duplicate id`);
    } else {
      ids.add(step.id);
    }

    const filled = (key: string) => typeof step[key] === "string" && (step[key] as string).trim() !== "";
    const kinds = (["run", "agent", "ask"] as const).filter(filled);
    if (kinds.length > 1) {
      problems.push(`${label}: has ${kinds.map((k) => `\`${k}\``).join(" and ")} — a step does one thing`);
    }
    if (kinds.length === 0) {
      problems.push(`${label}: needs \`run\` (a command), \`agent\` (a prompt), or \`ask\` (a human)`);
    }

    if ("provider" in step) {
      if (typeof step.provider !== "string" || step.provider.trim() === "") {
        problems.push(`${label}: \`provider\` must be a provider name`);
      } else if (!filled("agent")) {
        problems.push(`${label}: \`provider\` only applies to \`agent:\` steps`);
      }
    }

    if ("produce" in step) {
      const files = Array.isArray(step.produce) ? step.produce : [step.produce];
      if (files.some((f) => typeof f !== "string" || f.trim() === "")) {
        problems.push(`${label}: \`produce\` must be a filename or a list of them`);
      } else if (filled("ask")) {
        problems.push(`${label}: \`produce\` does not apply to \`ask:\` — a human answers, it writes nothing`);
      } else if (files.some((f) => (f as string).includes(".."))) {
        problems.push(`${label}: \`produce\` names files inside the step's own directory — no \`..\``);
      }
    }

    if ("on_fail" in step && typeof step.on_fail !== "string") {
      problems.push(`${label}: \`on_fail\` must be a step id`);
    }

    if ("max" in step) {
      const max = step.max;
      if (typeof max !== "number" || !Number.isInteger(max) || max < 1) {
        problems.push(`${label}: \`max\` must be a whole number of attempts, at least 1`);
      }
    }
  });

  // Resolved last, so every id is known.
  raw.steps.forEach((entry, i) => {
    if (entry === null || typeof entry !== "object") return;
    const step = entry as Record<string, unknown>;
    if (typeof step.on_fail !== "string") return;
    const label = typeof step.id === "string" ? `step \`${step.id}\`` : `step ${i + 1}`;
    if (!ids.has(step.on_fail)) {
      problems.push(`${label}: \`on_fail\` points at \`${step.on_fail}\`, which is not a step`);
    } else if (step.on_fail === step.id) {
      problems.push(`${label}: \`on_fail\` points at itself — that is an infinite loop`);
    }
  });

  return problems;
}

/** Parse YAML source into a Workflow. Throws ValidationError. */
export function parse(source: string): Workflow {
  let doc: unknown;
  try {
    doc = parseYaml(source);
  } catch (err) {
    throw new ValidationError([`could not parse YAML: ${(err as Error).message}`]);
  }
  const problems = validate(doc);
  if (problems.length > 0) throw new ValidationError(problems);
  return doc as Workflow;
}

/** Index of a step by id, or -1. */
export function indexOf(workflow: Workflow, id: string): number {
  return workflow.steps.findIndex((s) => s.id === id);
}
