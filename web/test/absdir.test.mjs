// B248: "Copy directory" gives a path that works anywhere, not the one board.json has relative to the workspace root.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { absDir } from '../src/lib/names.ts'

test('a line\'s directory is absolute: root for ".", root + cwd for a staff line, as it is for a session outside', () => {
  assert.equal(absDir('/w/head', '.'), '/w/head')
  assert.equal(absDir('/w/head', '_lines/fix2'), '/w/head/_lines/fix2')
  assert.equal(absDir('/w/head/', '_lines/fix2'), '/w/head/_lines/fix2')
  assert.equal(absDir('', '/Users/u/data/x'), '/Users/u/data/x')
  assert.equal(absDir('/w/head', '/elsewhere'), '/elsewhere')
})
test('the session menu copies that path', () => {
  assert.match(readFileSync(new URL('../src/components/chrome/ContextMenu.tsx', import.meta.url), 'utf8'), /'Copy directory', act: \(\) => copyText\(absDir\(/)
})
