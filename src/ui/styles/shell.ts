/**
 * What the shell needs that a utility should not be asked to say.
 *
 * The gutters, the column split and the bars are utilities in `layout.ts`.
 * What is left here is the rail's two positions and the run list — a stateful
 * off-canvas panel and a repeated widget, which are the two things utilities
 * in markup express worst.
 *
 * Server-only: `wf report` has no rail, because a report is one run in a file.
 */
export const SHELL_STYLES = `
/* ── The rail, in both of its positions ────────────────────────────────────
   Above 900px it is a column that stays put while the pane scrolls. Below, it
   is a panel parked off-screen — a 19rem sidebar on a split-screen laptop left
   the timeline about thirty characters wide. */
.rail{position:fixed;inset:0 auto 0 0;z-index:25;width:min(19rem,82vw);
  transform:translateX(-100%);transition:transform .2s cubic-bezier(.32,.72,0,1);
  border-right:1px solid var(--border-strong);
}
body.rail-open .rail{transform:none}
@media (min-width:900px){
  .rail{
    position:sticky;top:0;height:100dvh;width:auto;inset:auto;
    transform:none;border-right:1px solid var(--border);
  }
}

/* ── The run list ──────────────────────────────────────────────────────────
   Ten runs of one workflow and two of another are unreadable as a flat list,
   so the workflow name groups them; everything below is one row of that. */
.runs{list-style:none;margin:0;padding:0 .4rem}
.runs a{
  display:block;padding:.3rem .5rem;border-radius:var(--radius-md);
  color:var(--fg);text-decoration:none;
  transition:background .12s ease;
}
.runs a:hover{background:var(--sunk);text-decoration:none}
.runs a.on{background:var(--ink);color:#fff}
.runs a.on .rid,.runs a.on .when{color:rgba(255,255,255,.62)}
.runs .top{display:flex;align-items:center;gap:.4rem}
.runs .rid{font-family:var(--mono);font-size:.7rem;color:var(--muted);min-width:0;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* The time sits at the end of the id row rather than owning a line. */
.runs .when{font-size:.68rem;color:var(--muted);margin-left:auto;flex:none}
/* Ten runs of the same workflow look identical without this. The intent is
   what actually tells them apart, so it goes in the list — one line of it. */
.runs .int{
  display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;
  font-size:.78rem;line-height:1.4;color:var(--fg);margin-top:.1rem;
}
.runs a.on .int{color:rgba(255,255,255,.85)}
/* On the selected row the dot has to survive an ink background. */
.runs a.on .dot{background:rgba(255,255,255,.45)}
.runs a.on .dot.finished{background:#7fd6a2}
.runs a.on .dot.paused,.runs a.on .dot.running{background:#f0c980}
.runs a.on .dot.halted,.runs a.on .dot.failed{background:#f0a49c}

/* Filtering hides rows, then any group left with none. */
.runs li.hide,.grp.hide{display:none}

/* Empty states carry the next command rather than just reporting absence —
   and say it once. The rail used to state it, then the pane restated it in
   different words, which reads as two different pieces of news. */
.empty{color:var(--muted);padding:1.25rem;font-size:.8rem;line-height:1.6}
.empty code{
  background:var(--sunk);border:1px solid var(--border);border-radius:var(--radius-sm);
  padding:.05rem .3rem;
}
main .empty{padding:1.5rem 0;text-align:left}
`;
