/**
 * The drawer's markup. One scrim serves both it and the narrow-screen rail,
 * so there is never a second dimmed layer over the first.
 */
export const DRAWER_MARKUP = `
  <div class="scrim" id="scrim"></div>
  <aside class="drawer" id="drawer" aria-hidden="true" aria-label="File">
    <header>
      <div><h3 id="drawer-title"></h3><div class="path" id="drawer-path"></div></div>
      <button class="close" id="drawer-close" aria-label="Close">Esc</button>
    </header>
    <div class="body" id="drawer-body"></div>
  </aside>`;
