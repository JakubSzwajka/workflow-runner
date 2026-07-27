/**
 * Tokens and the handful of primitives every page needs.
 *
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
 *
 * These same custom properties are handed to Tailwind as its theme in
 * `ui/tailwind.ts`, so a utility class and a hand-written rule cannot drift
 * apart: there is one palette, declared here.
 */
export const TOKENS = `
:root{
  --bg:#f4f3f0;          /* page, cream */
  --surface:#ffffff;     /* cards */
  --sunk:#efeeea;        /* hover, inset */
  --rail:#eae8e3;        /* sidebar */
  --ink:#1f1e1b;         /* primary accent */

  /* Two text tones, not three. A --subtle used to sit between these two and it
     earned nothing: run ids, durations and captions each landed in a slightly
     different grey with no rule saying which got which. One secondary tone, the
     way muted-foreground works, and hierarchy comes from size and weight
     instead. --border-strong carries the purely decorative marks. */
  --fg:#28261f;
  --muted:#6c6a63;

  --border:#e6e4df;
  --border-strong:#d8d5ce;
  --link:#2f6fed;
  --ok:#1f8a4c;
  --warn:#b0731a;
  --warn-surface:#fbf1e0;
  --bad:#c5221f;
  --bad-surface:#fdf0ee;

  /* One scale, derived, so nothing picks a radius by eye. Cards and panels get
     --radius; rows and inputs one step down; badges and chips two. */
  --radius:0.5rem;
  --radius-md:calc(var(--radius) - 2px);
  --radius-sm:calc(var(--radius) - 4px);
  --mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,monospace;
  --sans:ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
}
*{box-sizing:border-box}
html{background:var(--bg)}
body{
  margin:0;background:var(--bg);color:var(--fg);
  font:14px/1.55 var(--sans);
  -webkit-font-smoothing:antialiased;
}
a{color:var(--link);text-decoration:none}
a:hover{text-decoration:underline}
code,.mono{font-family:var(--mono);font-size:.85em}

/* Keyboard users had nothing at all before this — the rail is a list of links
   and the timeline is full of them, so tabbing through was invisible. */
:focus-visible{outline:2px solid var(--link);outline-offset:2px;border-radius:.25rem}

/* Status. The only colour in the interface — and less of it than there was.
   A solid green FINISHED was the loudest thing on a page whose most common
   state is "finished, nothing to do here". Fills are now spent only on the
   states that want you: paused and failed. Everything else is an outline. */
.badge{
  display:inline-block;padding:.05rem .35rem;border-radius:var(--radius-sm);
  font-size:.7rem;font-weight:500;line-height:1.45;
  border:1px solid var(--border-strong);color:var(--muted);
  vertical-align:middle;white-space:nowrap;
}
.badge.finished{color:var(--ok);border-color:#c3e0ce}
.badge.halted,.badge.failed{background:var(--bad-surface);color:var(--bad);border-color:#f0cfc8}
.badge.paused{background:var(--warn-surface);color:var(--warn);border-color:#eddcc0}
.badge.running{color:var(--muted);border-color:var(--border-strong)}

/* The rail says status with a dot instead, so a row costs one line rather
   than two. The label rides along for screen readers. */
.dot{
  width:.4rem;height:.4rem;border-radius:50%;flex:none;
  background:var(--border-strong);
}
.dot.finished{background:var(--ok)}
.dot.paused{background:var(--warn)}
.dot.halted,.dot.failed{background:var(--bad)}
.dot.running{background:var(--warn);animation:wf-pulse 1.6s ease-in-out infinite}
.sr{
  position:absolute;width:1px;height:1px;overflow:hidden;
  clip-path:inset(50%);white-space:nowrap;
}

.mark{font-size:.95rem;line-height:1.4}
.mark.ok{color:var(--ok)}
.mark.failed,.mark.answered-no{color:var(--bad)}
.mark.waiting,.mark.running{color:var(--warn)}

/* A run in flight is the one thing on the page that changes by itself, so it
   is the one thing allowed to move. Anyone who has asked not to see motion
   gets the colour without the pulse. */
@keyframes wf-pulse{0%,100%{opacity:1}50%{opacity:.45}}
@media (prefers-reduced-motion:reduce){
  *,*::before,*::after{animation-duration:.001ms!important;transition-duration:.001ms!important}
}
`;
