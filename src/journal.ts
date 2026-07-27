/**
 * The journal: an append-only log that IS the run.
 *
 * The runner holds no state that isn't written here first, which is what makes
 * `resume` possible after the process dies and what lets `report` work without
 * the runner in the picture at all.
 *
 * See docs/journal.md for the event contract.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { indexOf, type Workflow } from "./schema.js";

export type Event = {
  ts: string;
  seq: number;
  run: string;
  type: string;
} & Record<string, unknown>;

/** Everything the runner needs, derived only from events. Never stored. */
export type State = {
  /** Index into workflow.steps of the next step to execute. */
  cursor: number;
  /** Ids of steps that have completed at least once, in order of completion. */
  done: string[];
  /** Set while the run is parked on a human gate or an error. */
  awaiting?: string;
  finished: boolean;
  /** Highest seq seen — the next event continues from here. */
  seq: number;
};

export function readEvents(file: string): Event[] {
  const text = readFileSync(file, "utf8");
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line, i) => {
      try {
        return JSON.parse(line) as Event;
      } catch {
        throw new Error(`${file}: line ${i + 1} is not valid JSON`);
      }
    });
}

/** Append one event. The only write path — nothing else touches the file. */
export function appendEvent(file: string, event: Omit<Event, "ts">): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...event });
  appendFileSync(file, `${line}\n`);
}

/**
 * Fold events forward into current state.
 *
 * This is the whole of `resume`. `wf run` on an empty journal and `wf resume`
 * on a half-finished one call this and then enter the same loop — resuming is
 * not a feature, it is what happens when the journal isn't empty.
 *
 * Unknown event types are ignored, so adding one never breaks an old reader.
 */
export function replay(events: Event[], workflow: Workflow): State {
  const state: State = { cursor: 0, done: [], finished: false, seq: 0 };

  for (const event of events) {
    if (typeof event.seq === "number" && event.seq > state.seq) state.seq = event.seq;
    const step = typeof event.step === "string" ? event.step : undefined;

    switch (event.type) {
      case "step.started": {
        if (step) state.cursor = indexOf(workflow, step);
        // Something is running, so the run is no longer parked. Without this,
        // an error pause would still look pending after a successful resume.
        state.awaiting = undefined;
        break;
      }
      case "step.finished": {
        if (step) {
          state.done.push(step);
          state.cursor = indexOf(workflow, step) + 1;
        }
        break;
      }
      case "step.failed": {
        const jump = typeof event.jump_to === "string" ? event.jump_to : undefined;
        if (jump) state.cursor = indexOf(workflow, jump);
        else if (step) state.cursor = indexOf(workflow, step);
        break;
      }
      case "gate.awaiting": {
        if (step) state.cursor = indexOf(workflow, step);
        state.awaiting = step;
        break;
      }
      case "gate.answered": {
        state.awaiting = undefined;
        if (!step) break;
        if (event.result === "pass") {
          state.done.push(step);
          state.cursor = indexOf(workflow, step) + 1;
        } else {
          const target = workflow.steps[indexOf(workflow, step)]?.on_fail;
          state.cursor = target ? indexOf(workflow, target) : indexOf(workflow, step);
        }
        break;
      }
      case "run.paused": {
        state.awaiting = typeof event.awaiting === "string" ? event.awaiting : state.awaiting;
        break;
      }
      case "run.resumed": {
        state.awaiting = undefined;
        break;
      }
      case "run.finished": {
        state.finished = true;
        state.awaiting = undefined;
        break;
      }
      default:
        break; // additive by design
    }
  }

  return state;
}

/** How many times a step has been started — used to number attempt directories. */
export function attemptsOf(events: Event[], stepId: string): number {
  return events.filter((e) => e.type === "step.started" && e.step === stepId).length;
}
