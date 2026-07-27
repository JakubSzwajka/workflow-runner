/**
 * The drawer, and the two ways a file renders inside it.
 *
 * Server-only. Artifacts open here rather than navigating away, so you keep
 * the timeline while reading the thing it produced. Shadow is allowed on the
 * drawer despite rule 4: it genuinely floats above the page.
 */
export const DRAWER_STYLES = `
.scrim{
  position:fixed;inset:0;background:rgba(31,30,27,.28);opacity:0;pointer-events:none;
  transition:opacity .18s ease;z-index:20;
}
body.open .scrim,body.rail-open .scrim{opacity:1;pointer-events:auto}

.drawer{
  position:fixed;top:0;right:0;bottom:0;width:min(48rem,74vw);
  background:var(--bg);border-left:1px solid var(--border-strong);
  box-shadow:-16px 0 40px rgba(31,30,27,.10);
  transform:translateX(100%);transition:transform .2s cubic-bezier(.32,.72,0,1);
  z-index:21;display:flex;flex-direction:column;
}
body.open .drawer{transform:none}
.drawer header{
  display:flex;align-items:center;justify-content:space-between;gap:1rem;
  padding:1rem 1.5rem;border-bottom:1px solid var(--border);background:var(--surface);
}
.drawer h3{margin:0;font-size:.95rem;font-weight:600}
.drawer .path{font-family:var(--mono);font-size:.7rem;color:var(--muted);margin-top:.2rem}
.drawer .close{
  border:1px solid var(--border-strong);background:var(--bg);color:var(--muted);
  border-radius:var(--radius-sm);padding:.25rem .55rem;cursor:pointer;
  font:inherit;font-size:.72rem;line-height:1.4;
}
.drawer .close:hover{background:var(--sunk);color:var(--fg)}
.drawer .body{padding:1.5rem;overflow-y:auto;flex:1}
@media (max-width:900px){.drawer{width:100vw;border-left:none}}

pre.file{
  background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);
  padding:1rem 1.1rem;overflow-x:auto;font-family:var(--mono);font-size:.78rem;line-height:1.6;
  white-space:pre-wrap;word-break:break-word;margin:0;
}

/* Rendered markdown. Comfortable, not dense — same as everything else. */
.md{font-size:.88rem;line-height:1.65;max-width:44rem}
.md h1,.md h2,.md h3,.md h4{line-height:1.3;margin:1.6rem 0 .5rem;font-weight:600}
.md h1{font-size:1.15rem}
.md h2{font-size:1rem;padding-bottom:.3rem;border-bottom:1px solid var(--border)}
.md h3{font-size:.92rem}
.md h4{font-size:.86rem;color:var(--muted)}
.md > :first-child{margin-top:0}
.md p{margin:.7rem 0}
/* Stated rather than inherited: rendered inline, these lists are nested
   inside the steps list, and a browser quietly demotes a nested marker to a
   hollow circle. The same markdown must look the same in both places. */
.md ul{list-style:disc;margin:.6rem 0;padding-left:1.3rem}
.md ol{list-style:decimal;margin:.6rem 0;padding-left:1.3rem}
.md li{margin:.25rem 0;padding:0}
.md code{background:var(--sunk);padding:.1rem .3rem;border-radius:.25rem}
.md pre{
  background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);
  padding:.85rem 1rem;overflow-x:auto;margin:.8rem 0;
}
.md pre code{background:none;padding:0;font-size:.78rem;line-height:1.55}
.md blockquote{
  margin:.8rem 0;padding:.1rem 0 .1rem .9rem;border-left:2px solid var(--border-strong);
  color:var(--muted);
}
.md hr{border:none;border-top:1px solid var(--border);margin:1.5rem 0}
.md strong{font-weight:600;color:var(--ink)}
.md table{border-collapse:collapse;margin:.8rem 0;font-size:.82rem;display:block;overflow-x:auto}
.md td,.md th{border:1px solid var(--border);padding:.35rem .6rem;text-align:left}

/* ── Inline preview ────────────────────────────────────────────────────────
   The other way to read a file: in place, under the step that produced it, so
   a glance at plan.md does not cost you the timeline. Both states live here
   rather than with the timeline because both need the client script, and a
   report has none. */
.files a[aria-expanded="true"]{background:var(--ink);border-color:var(--ink);color:#fff}
.peek{
  grid-column:1/-1;margin-top:.65rem;padding-top:.7rem;border-top:1px solid var(--border);
  max-height:22rem;overflow:auto;
}
.peek:empty{display:none}
/* Cut off mid-file, the preview used to end in a flat edge that read as an
   empty box rather than as "there is more". Set by the client script only when
   the content actually overflows, so a short file gets no false promise. */
.peek.more{box-shadow:inset 0 -1.25rem 1rem -1rem rgba(31,30,27,.10)}
.peek-head{
  display:flex;align-items:center;justify-content:space-between;gap:.75rem;
  margin-bottom:.5rem;position:sticky;top:0;background:var(--bg);
}
/* A step that failed or is waiting keeps its fill, so the sticky header has to
   match it rather than punching a page-coloured hole in the card. */
li.is-waiting .peek-head{background:var(--warn-surface)}
li.is-failed .peek-head{background:var(--bad-surface)}
.peek-head .path{font-family:var(--mono);font-size:.7rem;color:var(--muted)}
.peek-open{
  font-size:.7rem;color:var(--muted);background:none;border:1px solid var(--border-strong);
  border-radius:.35rem;padding:.1rem .4rem;cursor:pointer;font-family:var(--sans);
}
.peek-open:hover{background:var(--sunk);color:var(--fg)}

/* Inside a step card the same content is a preview, so it steps down a size. */
.peek .md{font-size:.84rem;max-width:none}
.peek pre.file{font-size:.74rem;padding:.7rem .8rem}
`;
