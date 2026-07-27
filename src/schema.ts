/**
 * Parse and validate a workflow file.
 *
 * Pure functions over a string. No filesystem, no execution — everything here
 * is testable without touching the world, which is why it's build-order step 1.
 */
import { parse as parseYaml } from "yaml";

export type Step = {
  id: string;
  /** A shell command. Exit 0 continues. */
  run?: string;
  /** A question for a human. The run pauses and the process exits. */
  ask?: string;
  /** Id of a step to jump back to when this one fails. */
  on_fail?: string;
};

export type Workflow = {
  name: string;
  steps: Step[];
};

const WORKFLOW_KEYS = new Set(["name", "steps"]);
const STEP_KEYS = new Set(["id", "run", "ask", "on_fail"]);

/**
 * Fields we designed, then deliberately postponed out of MVP. Naming them
 * produces a useful error instead of a confusing "unknown field", and stops
 * them creeping back in one workflow at a time.
 */
const POSTPONED: Record<string, string> = {
  produce: "postponed — MVP does not track artifacts",
  done_when: "postponed — a step finishes when its command exits 0",
  gate: "gates collapsed into steps — use `ask:` on a step of its own",
  repeat_with: "postponed — no loops in MVP",
  max: "postponed — no loops in MVP",
  retries: "postponed — a failing step pauses the run",
  by: "postponed — `run:` is a command, `ask:` is a human",
  skip_when: "postponed",
  do: "MVP runs shell commands — use `run:`. Prose steps arrive with the agent adapter",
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

    const hasRun = typeof step.run === "string" && step.run.trim() !== "";
    const hasAsk = typeof step.ask === "string" && step.ask.trim() !== "";
    if (hasRun && hasAsk) problems.push(`${label}: has both \`run\` and \`ask\` — pick one`);
    if (!hasRun && !hasAsk) problems.push(`${label}: needs \`run\` (a command) or \`ask\` (a human)`);

    if ("on_fail" in step && typeof step.on_fail !== "string") {
      problems.push(`${label}: \`on_fail\` must be a step id`);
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
