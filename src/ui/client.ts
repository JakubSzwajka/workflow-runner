/**
 * Everything the page does in a browser. Four behaviours, all of them
 * progressive enhancement — every link still works with JS off, it just
 * navigates instead of expanding.
 *
 *   1. open a file inline, under the step that produced it
 *   2. or in the drawer, for a full-height read
 *   3. filter the rail
 *   4. poll a cheap state token and swap the panes
 *
 * The rule the server is built on holds here too: this script only ever GETs.
 * There is nothing in it that can answer a gate, and there should never be.
 */
export const CLIENT_SCRIPT = `
<script>
(function(){
  var body = document.body;
  var drawer = { title: null, path: null, content: null };
  var peeked = null;  // {file: string} — survives a poll-driven re-render

  function el(id){ return document.getElementById(id); }

  // ── Fetching a file ──────────────────────────────────────────────────────
  // One endpoint serves both the inline preview and the drawer; the server
  // does not know or care which one asked.
  async function frag(href){
    var res = await fetch(href + (href.indexOf('?') < 0 ? '?' : '&') + 'frag=1', {cache:'no-store'});
    if (!res.ok) throw new Error('http ' + res.status);
    return await res.json();
  }

  // ── Drawer ───────────────────────────────────────────────────────────────
  function closeDrawer(){
    body.classList.remove('open');
    el('drawer').setAttribute('aria-hidden', 'true');
    history.replaceState(null, '', location.pathname);
  }

  async function openDrawer(href, push){
    try {
      var data = await frag(href);
      el('drawer-title').textContent = data.name;
      el('drawer-path').textContent = data.path;
      el('drawer-body').innerHTML = data.html;
      el('drawer-body').scrollTop = 0;
      el('drawer').setAttribute('aria-hidden', 'false');
      body.classList.add('open');
      if (push !== false) history.replaceState(null, '', location.pathname + '?open=' + encodeURIComponent(data.path));
    } catch (e) { location.href = href; }
  }

  // ── Inline preview ───────────────────────────────────────────────────────
  // Reading plan.md should not cost you the timeline, and most of the time you
  // want a glance rather than a full read. The drawer is one click further in.
  function collapse(link){
    var card = link.closest('.card');
    var peek = card && card.querySelector('.peek');
    if (peek) { peek.innerHTML = ''; peek.hidden = true; }
    link.setAttribute('aria-expanded', 'false');
    peeked = null;
  }

  async function togglePeek(link){
    var card = link.closest('.card');
    var peek = card && card.querySelector('.peek');
    var href = link.getAttribute('data-file');
    if (!peek) { openDrawer(href); return; }

    if (link.getAttribute('aria-expanded') === 'true') { collapse(link); return; }

    // One preview at a time: two open at once and the timeline stops being one.
    var open = document.querySelector('.files a[aria-expanded="true"]');
    if (open) collapse(open);

    try {
      var data = await frag(href);
      peek.innerHTML =
        '<div class="peek-head"><span class="path"></span>' +
        '<button class="peek-open" type="button">Open in panel</button></div>' +
        '<div class="peek-content"></div>';
      peek.querySelector('.path').textContent = data.path;
      peek.querySelector('.peek-content').innerHTML = data.html;
      peek.querySelector('.peek-open').addEventListener('click', function(){ openDrawer(href); });
      peek.hidden = false;
      // Only promise more content when there is some.
      peek.classList.toggle('more', peek.scrollHeight > peek.clientHeight + 4);
      link.setAttribute('aria-expanded', 'true');
      peeked = href;
    } catch (e) { location.href = href; }
  }

  document.addEventListener('click', function(ev){
    var a = ev.target.closest && ev.target.closest('a[data-file]');
    if (!a || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button !== 0) return;
    ev.preventDefault();
    // In a notice there is no card to expand into, so those go to the drawer.
    if (a.closest('.card')) togglePeek(a); else openDrawer(a.getAttribute('data-file'));
  });

  document.addEventListener('keydown', function(ev){
    if (ev.key !== 'Escape') return;
    if (body.classList.contains('open')) closeDrawer();
    else body.classList.remove('rail-open');
  });

  el('drawer-close').addEventListener('click', closeDrawer);
  el('scrim').addEventListener('click', function(){
    closeDrawer();
    body.classList.remove('rail-open');
  });

  // ── The rail ─────────────────────────────────────────────────────────────
  var toggle = el('rail-toggle');
  if (toggle) toggle.addEventListener('click', function(){ body.classList.toggle('rail-open'); });

  function applyFilter(){
    var input = el('rail-search');
    var q = input ? input.value.trim().toLowerCase() : '';
    document.querySelectorAll('.rail-body .grp').forEach(function(grp){
      var shown = 0;
      grp.querySelectorAll('.runs li').forEach(function(li){
        var hit = q === '' || (li.getAttribute('data-find') || '').indexOf(q) >= 0;
        li.classList.toggle('hide', !hit);
        if (hit) shown++;
      });
      grp.classList.toggle('hide', shown === 0);
    });
  }
  document.addEventListener('input', function(ev){
    if (ev.target && ev.target.id === 'rail-search') applyFilter();
  });

  // ── Live refresh ─────────────────────────────────────────────────────────
  // A blunt swap of both panes. It is cheap and it is correct; what it costs
  // is anything the DOM was holding, so the two pieces of state worth keeping
  // are put back by hand. Patching instead of swapping is the real fix, and
  // it is a bigger change than this pass.
  async function refresh(){
    var input = el('rail-search');
    var query = input ? input.value : '';
    var wasPeeked = peeked;

    var html = await (await fetch(location.pathname, {cache:'no-store'})).text();
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var main = document.querySelector('main'), railBody = document.querySelector('.rail');
    if (main && doc.querySelector('main')) main.innerHTML = doc.querySelector('main').innerHTML;
    if (railBody && doc.querySelector('.rail')) railBody.innerHTML = doc.querySelector('.rail').innerHTML;

    var restored = el('rail-search');
    if (restored && query) { restored.value = query; applyFilter(); }
    if (wasPeeked) {
      var link = document.querySelector('.card a[data-file="' + wasPeeked.replace(/"/g, '\\\\"') + '"]');
      if (link) togglePeek(link);
    }
  }

  setInterval(async function(){
    try {
      var next = await (await fetch('/api/state', {cache:'no-store'})).text();
      if (window.__wfState === undefined) { window.__wfState = next; return; }
      if (next !== window.__wfState) { window.__wfState = next; await refresh(); }
    } catch (e) { /* server stopped; keep the last render */ }
  }, 1500);

  // Deep link: /run/<id>?open=<path> restores the drawer on load.
  var wanted = new URLSearchParams(location.search).get('open');
  if (wanted) openDrawer(location.pathname.replace(/\\/$/, '') + '/' + wanted, false);
})();
</script>`;
