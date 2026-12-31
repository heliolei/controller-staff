// node --test electron/test/tray-labels.test.js   (no Electron, no display)
'use strict';
const test = require('node:test'), assert = require('node:assert');
const { safe, downWhy } = require('../tray-labels');

test('#172 no underscore reaches the GNOME tray, so none can be doubled', () => {
  // what the tray extension does to a label after Chromium has doubled every `_`
  const gnome = s => s.replace(/_/g, '__').replace(/_([^_])/, '$1');
  assert.strictEqual(gnome('paper_draft_fig_set'), 'paper_draft__fig__set');   // the bug, as in the screenshot
  for (const name of ['2_side_dev', 'paper_draft_fig_set', 'web_app_booking_widgets', 'home_administrative']) {
    const shown = gnome(safe(name, 'linux'));
    assert.ok(!shown.includes('_'), shown);
    assert.strictEqual(shown.replace(/ˍ/g, '_'), name);
  }
  assert.strictEqual(safe('a_b_c', 'darwin'), 'a_b_c');
});

test('B302 a fresh install, where tmux has never run, is not a fault; a tmux server that went away is', () => {
  assert.strictEqual(downWhy(null), 'csb-server is not answering');
  assert.strictEqual(downWhy({ up: true, ever_seen: true }), '');
  assert.strictEqual(downWhy({ up: null, ever_seen: true }), '');                              // a hung tmux: neither up nor down
  assert.strictEqual(downWhy({ up: false, tmux: 'installed', ever_seen: false }), '');
  assert.strictEqual(downWhy({ up: false, tmux: 'installed', ever_seen: true }), 'the main tmux server is down');
  assert.strictEqual(downWhy({ up: false }), 'the main tmux server is down');                   // a server older than #125
  assert.strictEqual(downWhy({ up: false, tmux: 'missing', ever_seen: false }), 'tmux is not installed');
});
