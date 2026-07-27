/**
 * Visual language, borrowed from the `teams` project's locked token set.
 * (~/DEV/priv/teams/docs/knowledge/design/visual-language.md)
 *
 * The five rules it states, and how they apply here:
 *
 *  1. Warm light only. Cream page, white surfaces. Dark was rejected twice
 *     there, so there is no `prefers-color-scheme` block here either.
 *  2. Ink is the accent — near-black, never a saturated brand colour. So a
 *     selected run is ink, not blue.
 *  3. Colour is meaning, and there is little of it. Green = it worked, amber =
 *     waiting on you, red = it failed. Step kinds are NOT coloured.
 *  4. Depth from tone and hairlines, not shadow.
 *  5. Comfortable, not dense. Mono only for true metadata — run ids, durations,
 *     paths, step ids. Never for prose like an `ask:` question.
 */

export const TOKENS = `
:root{
  --bg:#f4f3f0;          /* page, cream */
  --surface:#ffffff;     /* cards */
  --sunk:#efeeea;        /* hover, inset */
  --rail:#eae8e3;        /* sidebar */
  --ink:#1f1e1b;         /* primary accent */
  --fg:#28261f;
  --muted:#6c6a63;
  --subtle:#9a978e;
  --border:#e6e4df;
  --border-strong:#d8d5ce;
  --link:#2f6fed;
  --ok:#1f8a4c;
  --warn:#b0731a;
  --warn-surface:#fbf1e0;
  --bad:#c5221f;
  --radius:0.75rem;
  --radius-sm:0.5rem;
  --mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,monospace;
}
*{box-sizing:border-box}
html{background:var(--bg)}
body{
  margin:0;background:var(--bg);color:var(--fg);
  font:14px/1.55 ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
  -webkit-font-smoothing:antialiased;
}
a{color:var(--link);text-decoration:none}
a:hover{text-decoration:underline}
code,.mono{font-family:var(--mono);font-size:.85em}

/* Status. The only colour in the interface. */
.badge{
  display:inline-block;padding:.1rem .45rem;border-radius:var(--radius-sm);
  font-size:.7rem;font-weight:600;letter-spacing:.03em;text-transform:uppercase;
  border:1px solid transparent;vertical-align:middle;
}
.badge.finished{background:var(--ok);color:#fff}
.badge.halted,.badge.failed{background:var(--bad);color:#fff}
.badge.paused{background:var(--warn-surface);color:var(--warn);border-color:#eddcc0}
.badge.running{background:var(--sunk);color:var(--muted);border-color:var(--border)}

.mark{font-size:.95rem;line-height:1.4}
.mark.ok{color:var(--ok)}
.mark.failed,.mark.answered-no{color:var(--bad)}
.mark.waiting,.mark.running{color:var(--warn)}
`;

/** Shared by the standalone report and the server's run pane. */
export const RUN_STYLES = `
.run-head{margin-bottom:1.5rem}
.run-head h1{font-size:1.15rem;margin:0 0 .3rem;font-weight:600;letter-spacing:-0.01em}
.run-meta{color:var(--subtle);font-size:.8rem;font-family:var(--mono)}
/* The intent is prose, not metadata — the one sentence saying what this run is
   for, so it reads like a sentence and not like a run id. */
.run-intent{margin-top:.6rem;font-size:.9rem;color:var(--fg);border-left:2px solid var(--border-strong);padding-left:.65rem}

.notice{
  background:var(--warn-surface);border:1px solid #eddcc0;border-radius:var(--radius);
  padding:.75rem .9rem;margin:1rem 0;font-size:.85rem;
}
.notice strong{color:var(--warn)}
.notice .files{margin-top:.4rem}
.notice .files a{font-family:var(--mono);font-size:.8rem}

/* ── Timeline ──────────────────────────────────────────────────────────────
   A rail down the left with a node per attempt, so the run reads top to
   bottom and a backward jump is a visible arc rather than a sentence. */
ol.steps{list-style:none;padding:0;margin:0;position:relative}
ol.steps li{
  position:relative;padding:0 0 .9rem 2.6rem;
}
ol.steps li:last-child{padding-bottom:0}

/* the rail itself, drawn between nodes rather than behind them */
ol.steps li::before{
  content:"";position:absolute;left:.72rem;top:1.5rem;bottom:-.15rem;
  width:1px;background:var(--border-strong);
}
ol.steps li:last-child::before{display:none}

.node{
  position:absolute;left:0;top:.05rem;width:1.45rem;height:1.45rem;
  display:grid;place-items:center;border-radius:50%;
  background:var(--surface);border:1px solid var(--border-strong);
  font-size:.72rem;line-height:1;z-index:1;
}
.node.ok{border-color:var(--ok);color:var(--ok)}
.node.failed,.node.answered-no{border-color:var(--bad);color:var(--bad)}
.node.waiting,.node.running{border-color:var(--warn);color:var(--warn);background:var(--warn-surface)}

.card{
  background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);
  padding:.6rem .8rem;display:grid;grid-template-columns:1fr auto;gap:.6rem;align-items:baseline;
}
.card:hover{border-color:var(--border-strong)}
li.is-waiting .card{background:var(--warn-surface);border-color:#eddcc0}
li.is-failed .card{border-color:#f0cfc8}

.step-id{font-family:var(--mono);font-weight:600;font-size:.85rem;color:var(--ink)}
.tag{
  font-size:.65rem;text-transform:uppercase;letter-spacing:.04em;color:var(--subtle);
  border:1px solid var(--border-strong);border-radius:.25rem;padding:0 .3rem;margin-left:.4rem;
}
.detail{color:var(--muted);font-size:.82rem;margin-top:.2rem}
.detail.bad{color:var(--bad)}
.files{margin-top:.3rem;font-size:.78rem}
.files a{font-family:var(--mono)}
.files .sep{color:var(--border-strong);margin:0 .35rem}
.dur{color:var(--subtle);font-size:.75rem;font-family:var(--mono);font-variant-numeric:tabular-nums;white-space:nowrap}

/* A backward jump: its own row on the rail, so the loop is visible. */
li.jump{padding-left:2.6rem;padding-bottom:.9rem}
li.jump::before{border-left:1px dashed var(--bad);background:none;width:0;left:.715rem}
li.jump .node{border-style:dashed;border-color:var(--bad);color:var(--bad);background:var(--bg)}
.jump-label{
  color:var(--bad);font-size:.76rem;display:inline-block;padding:.1rem 0;
}
.jump-label .to{font-family:var(--mono);font-weight:600}

/* A ceiling ends the loop the jump started. Amber, not red: the run is parked
   waiting on a person, which is the same thing a human gate means. */
li.ceiling::before{border-left-color:var(--warn)}
li.ceiling .node{border-color:var(--warn);color:var(--warn);background:var(--warn-surface)}
li.ceiling .jump-label{color:var(--warn)}
`;

export const escape = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
