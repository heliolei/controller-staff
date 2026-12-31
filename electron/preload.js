// The page's side of the Electron host (#88): window.boardShell as HOST.md §1 defines it, for host 'electron'.
//
// Only identity and window members. The clipboard / drag / focus members (readText, readURIs, dragURIs, poke) are
// WebKitGTK patches and stay undefined here, so the page takes the browser path for each (HOST.md §1.3, §1.4). No resize
// (the frameless window has native resize borders) and no move: the drag strips are `-webkit-app-region: drag`, set
// below, so the compositor moves the window and the page never sees the press; move() exists only because the page
// calls it from its strip handler, which a press on a no-drag hole of a strip could still reach.
//
// boardShell is built in the main world (executeInMainWorld) rather than exposed with exposeInMainWorld, whose copy
// is frozen: `maximized` has to change, and the page reads it as a plain property (`boardShell.maximized`).
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const post = m => ipcRenderer.send('csb', m);
const api = {
  close: () => post({ op: 'close' }),
  minimize: () => post({ op: 'minimize' }),
  maximize: () => post({ op: 'maximize' }),                     // toggles
  open: u => post({ op: 'open', url: String(u) }),
  lock: k => post({ op: 'lock', ws: k == null ? null : String(k) }),   // the window's workspace lock, kept by the host (#78)
  token: () => ipcRenderer.invoke('csb-token'),                 // #157: the server's action token, read by the main process
  pick: (o) => ipcRenderer.invoke('csb-pick', o && o.kind === 'session' ? { kind: 'session', dir: typeof o.dir === 'string' ? o.dir : undefined } : undefined),   // #175: o only titles the dialog / picks where it opens                   // #159: the native folder dialog; answers a ticket, never takes a path
  onState: cb => { ipcRenderer.on('csb-state', (_e, st) => cb(st)); },
};

contextBridge.executeInMainWorld({
  func: api => {
    if (window.boardShell) return;
    const S = window.boardShell = {
      host: 'electron', version: 1, maximized: false,
      move: () => {},
      close: api.close, minimize: api.minimize, maximize: api.maximize, open: api.open, lock: api.lock, token: api.token, pick: api.pick,
      _state: st => { S.maximized = !!st.maximized; document.documentElement.classList.toggle('bs-max', S.maximized);
                      document.documentElement.classList.toggle('bs-blur', st.focused === false);   // #91
                      document.documentElement.style.setProperty('--zf', st.zoom || 1);             // #93
                      window.dispatchEvent(new CustomEvent('boardshell', { detail: st })); },
    };
    api.onState(st => S._state(st));
  },
  args: [api],
});

// The drag strips (the page's own selector for them): the strip itself drags, its controls do not.
// Only under html.shell, which the page sets once it has seen boardShell.host.
const DRAG = `html.shell #drag, html.shell #tabs, html.shell .sbhd { -webkit-app-region: drag }
  html.shell :is(#drag, #tabs, .sbhd) :is(.tab, button, a, input, select, textarea, summary, .sbt, #theme, #wbtn, #cmenu) { -webkit-app-region: no-drag }`;
window.addEventListener('DOMContentLoaded', () => {
  const css = document.createElement('style'); css.dataset.host = 'electron'; css.textContent = DRAG;
  document.head.appendChild(css);
});
