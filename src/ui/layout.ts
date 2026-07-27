/**
 * The page around a run pane. Server-only — `report()` builds its own, smaller
 * document, because a report has no rail, no drawer and no script.
 *
 * The division of labour with Tailwind, which is the thing to keep straight:
 * **utilities lay things out, hand-written rules make widgets.** The chrome
 * here — bars, gutters, the column split — is utilities in the markup. The
 * timeline, the run list, the drawer and rendered markdown stay in
 * `styles/`, because they are repeated things with states, and because two of
 * them are shared with `wf report`, which never sees a utility.
 */
import { CLIENT_SCRIPT } from "./client.ts";
import { DRAWER_MARKUP } from "./drawer.ts";
import { escape } from "./escape.ts";
import { rail, type RailRun } from "./rail.ts";
import { RUN_STYLES } from "./styles/timeline.ts";
import { DRAWER_STYLES } from "./styles/drawer.ts";
import { SHELL_STYLES } from "./styles/shell.ts";
import { TOKENS } from "./styles/base.ts";
import { TAILWIND } from "./tailwind.ts";

/**
 * Utilities go last so they can win a tie. They still lose to anything more
 * specific — `.runs a` beats `p-2` — which is the right way round: a utility
 * should adjust the chrome, not quietly redress a component.
 */
const STYLES = `${TOKENS}${RUN_STYLES}${SHELL_STYLES}${DRAWER_STYLES}${TAILWIND}`;

const TOPBAR = `<div class="flex items-center gap-2 sticky top-0 z-[15] bg-rail border-b border-line px-4 py-3 wide:hidden">
    <button id="rail-toggle" type="button" aria-label="Show runs"
      class="font-sans text-[.78rem] text-fg bg-bg border border-line-strong rounded-[var(--radius-chip)] px-2.5 py-1 cursor-pointer hover:bg-sunk">Runs</button>
    <a class="font-mono font-semibold text-ink hover:no-underline" href="/">wf</a>
  </div>`;

export function page(
  title: string,
  runs: RailRun[],
  selected: string | undefined,
  body: string,
  now: number,
): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title>
<style>${STYLES}</style>
</head>
<body>
  ${TOPBAR}
  <div class="grid min-h-dvh grid-cols-1 wide:grid-cols-[19rem_minmax(0,1fr)]">
    <aside class="rail flex flex-col min-h-0 bg-rail border-r border-line" aria-label="Runs">
${rail(runs, selected, now)}
    </aside>
    <main class="min-w-0 max-w-[52rem] px-4 pt-5 pb-12 wide:px-7 wide:pt-7 wide:pb-16">
${body}
    </main>
  </div>
${DRAWER_MARKUP}
${CLIENT_SCRIPT}
</body>
</html>
`;
}
