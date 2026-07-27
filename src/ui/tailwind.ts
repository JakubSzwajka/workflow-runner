/**
 * Tailwind, compiled ahead of time, for `wf serve` only.
 *
 * `npm run styles` compiles `styles/app.css` into `styles.gen.css`, and that
 * file is **committed**. That is the whole trick: the repo's install story is
 * that there is no build (docs/install.md — `bin` points straight at
 * `src/cli.ts` and Node strips the types), and committing the output keeps it
 * true. `npm install -g .` from a fresh clone still works. The one new rule is
 * for whoever edits the styles: run `npm run styles`, commit both files.
 *
 * Why not the Play CDN, which needs no build at all: it compiles in the
 * browser by scanning the DOM after load, so anything structural is unstyled
 * until 275KB of compiler arrives — and stays unstyled if it never does. This
 * file is 3KB, inline, and present before the first paint. It also means the
 * page owes nothing to a network, which is the same property `wf report` has.
 *
 * `wf report` still does not get this. A report is a file you might archive or
 * send; tests/report.test.ts asserts it has no external references, and a
 * stylesheet it does not need is weight it does not need either.
 */
import { readFileSync } from "node:fs";

/**
 * Read once per process. Missing is not fatal: everything the page needs to be
 * readable lives in the hand-written layers, and utilities only ever refine.
 * A clone that has never run `npm run styles` loses some spacing, not the page
 * — which is the same failure mode the CDN had, minus the network.
 */
function load(): string {
  try {
    return readFileSync(new URL("./styles.gen.css", import.meta.url), "utf8");
  } catch {
    return "/* styles.gen.css missing — run `npm run styles` */";
  }
}

export const TAILWIND: string = load();
