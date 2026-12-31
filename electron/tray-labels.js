// What the tray menu shows for a label built from data (a window title). No Electron in here, so `node --test` can load it.
//
// The menu had one row per workspace, with names(workspaces) giving each its shown name (#171); that list is gone (#173),
// and names() with it.
'use strict';

// safe(text): a label that reads the same in the GNOME tray (#172). Chromium sends `_` as `__` over dbusmenu (a single
// `_` marks a mnemonic there), and the ubuntu-appindicators extension undoes only the first one
// (dbusMenu.js: `.replace(/_([^_])/, '$1')`, not global), so `a_b_c` was shown as `a_b__c`. U+02CD (modifier letter low
// macron) looks the same as `_` and is not special to either side. Linux only: other platforms show `_` as it is.
function safe(text, platform = process.platform) {
  return platform === 'linux' ? String(text).replace(/_/g, 'ˍ') : String(text);
}

// downWhy(health): why the icon is the red one, or '' (B302). No tmux server on a machine that never had a session is how a
// fresh install looks, not a fault (#125: ever_seen false; the page says the same). A server older than #125 leaves
// ever_seen out: then it counts as down, as before.
function downWhy(hl) {
  if (!hl) return 'csb-server is not answering';
  if (hl.up !== false) return '';
  if (hl.tmux === 'missing') return 'tmux is not installed';
  return hl.ever_seen === false ? '' : 'the main tmux server is down';
}

module.exports = { safe, downWhy };
