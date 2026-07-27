/**
 * The run itself: header, notice, and the timeline of steps.
 *
 * Shared by the standalone report and the server's run pane, so nothing here
 * may assume Tailwind is present — `wf report` ships this stylesheet and
 * nothing else. Utilities are additive polish on top, never load-bearing.
 */
export const RUN_STYLES = `
.run-head{margin-bottom:1rem}
.run-head h1{
  font-size:1.05rem;margin:0 0 .25rem;font-weight:600;letter-spacing:-0.01em;
  display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;
}
.run-meta{
  color:var(--muted);font-size:.75rem;font-family:var(--mono);
  display:flex;align-items:center;gap:.4rem;flex-wrap:wrap;
}
.run-meta .sep{color:var(--border-strong)}
/* The intent is prose, not metadata — the one sentence saying what this run is
   for, so it reads like a sentence and not like a run id. */
.run-intent{
  margin-top:.5rem;font-size:.875rem;line-height:1.5;color:var(--fg);
  border-left:2px solid var(--border-strong);padding-left:.65rem;max-width:44rem;
}

.notice{
  background:var(--warn-surface);border:1px solid #eddcc0;border-radius:var(--radius);
  padding:.6rem .75rem;margin:.85rem 0;font-size:.8rem;line-height:1.55;
}
.notice strong{color:var(--warn)}
.notice code{background:rgba(176,115,26,.10);padding:.05rem .25rem;border-radius:var(--radius-sm)}
.notice .files{margin-top:.4rem}

/* ── Timeline ──────────────────────────────────────────────────────────────
   A rail down the left with a node per attempt, so the run reads top to
   bottom and a backward jump is a visible arc rather than a sentence.

   Every rule below is a direct-child selector on purpose. A step card can now
   contain rendered markdown, and markdown has lists in it — a loose
   "ol.steps li" gave every bullet in a plan its own rail segment and a 2.75rem
   indent. The timeline owns its own children and nothing deeper. */
ol.steps{list-style:none;padding:0;margin:0;position:relative}
ol.steps > li{position:relative;padding:0 0 0 1.9rem}

/* The spine, drawn between nodes rather than behind them. It has to actually
   reach the next node: stopping at the row boundary left a gap the width of
   the next node's offset, and a dotted-looking spine stops reading as one
   thread — which is the whole idea the timeline is carrying. */
ol.steps > li::before{
  content:"";position:absolute;left:.31rem;top:1.37rem;bottom:-.72rem;
  width:1px;background:var(--border-strong);
}
ol.steps > li:last-child::before{display:none}

/* A dot, not a badge on a ring. At 23px with an icon inside, the node was
   competing with the step name it sits next to; the run reads faster when the
   spine is quiet and only the failures interrupt it. */
.node{
  position:absolute;left:0;top:.72rem;width:.65rem;height:.65rem;
  border-radius:50%;background:var(--border-strong);z-index:1;
  font-size:0;color:transparent;
}
.node.ok{background:var(--ok)}
.node.failed,.node.answered-no{background:var(--bad)}
.node.waiting,.node.running{background:var(--warn)}
.node.running{animation:wf-pulse 1.6s ease-in-out infinite}

/* ── A step is a row ───────────────────────────────────────────────────────
   It used to be a card: border, fill, radius, 812px wide to hold two words.
   Cards say "this is a separate thing", and a timeline is the opposite claim.
   A hairline is enough, and it costs 40px a step instead of 90.

   The fill comes back only where there is something to read — a step that
   failed, a gate that is waiting, or a file expanded in place. */
.card{
  padding:.4rem .1rem .45rem;display:grid;grid-template-columns:1fr auto;
  gap:.75rem;align-items:baseline;border-bottom:1px solid var(--border);
  border-radius:0;
}
ol.steps > li:last-child > .card{border-bottom:none}
ol.steps > li.is-waiting > .card,
ol.steps > li.is-failed > .card{
  border:1px solid #eddcc0;border-radius:var(--radius-md);
  background:var(--warn-surface);padding:.45rem .6rem;margin:.15rem 0;
}
ol.steps > li.is-failed > .card{border-color:#f0cfc8;background:var(--bad-surface)}

.step-id{font-family:var(--mono);font-weight:500;font-size:.8rem;color:var(--fg)}
.tag{
  font-size:.65rem;color:var(--muted);
  border:1px solid var(--border-strong);border-radius:var(--radius-sm);padding:0 .28rem;
  margin-left:.35rem;vertical-align:.08em;white-space:nowrap;
}
.detail{color:var(--muted);font-size:.78rem;margin-top:.15rem;line-height:1.45}
.detail.bad{color:var(--bad)}
.dur{
  color:var(--muted);font-size:.72rem;font-family:var(--mono);
  font-variant-numeric:tabular-nums;white-space:nowrap;
}

/* ── Artifacts ─────────────────────────────────────────────────────────────
   Chips rather than a run of underlined links: on a step that produced three
   files the old row read as one long blue sentence. */
.files{margin-top:.3rem;display:flex;flex-wrap:wrap;gap:.25rem;align-items:center}
.files a{
  font-family:var(--mono);font-size:.7rem;color:var(--muted);
  background:none;border:1px solid var(--border-strong);border-radius:var(--radius-sm);
  padding:0 .3rem;text-decoration:none;transition:color .12s ease,border-color .12s ease;
}
.files a:hover{color:var(--fg);border-color:var(--muted);text-decoration:none}
.notice .files a{background:rgba(255,255,255,.5);border-color:#eddcc0}
.files .lbl{font-size:.7rem;color:var(--muted);margin-right:.1rem}

/* The expanded state of a chip, and the panel it opens, live in the
   server-only layer — a report has no script, so it can never reach either. */

/* A backward jump: its own row on the rail, so the loop is visible. */
ol.steps > li.jump{padding-left:1.9rem}
ol.steps > li.jump::before{border-left:1px dashed var(--bad);background:none;width:0;left:.305rem}
li.jump .node{background:var(--bg);box-shadow:0 0 0 1px var(--bad)}
.jump-label{color:var(--bad);font-size:.75rem;display:inline-block;padding:.3rem 0}
.jump-label .to{font-family:var(--mono);font-weight:500}

/* A ceiling ends the loop the jump started. Amber, not red: the run is parked
   waiting on a person, which is the same thing a human gate means. */
ol.steps > li.ceiling::before{border-left-color:var(--warn)}
li.ceiling .node{background:var(--bg);box-shadow:0 0 0 1px var(--warn)}
li.ceiling .jump-label{color:var(--warn)}
`;
