// Message flow between sessions (#33), from /api/flow?ws=: the Flow view of a workspace's Overview. One view per
// workspace, kept across re-renders and tab switches so zoom, replay and the message list survive. Nodes are clustered
// by workspace: this one in the middle, the far ends of its messages around it. The SVG is driven imperatively (a
// 500 ms tick, rAF dots), moved from app.html's makeFlow as it was; React only mounts it.
import { useEffect, useRef } from 'react'
import { useStore } from '@/store'
import type { FlowData, FlowEdge, FlowNode, Line } from '@/lib/types'
import { esc } from '@/lib/md'
import { absDir, headWs } from '@/lib/names'
import { flowSig } from '@/lib/flowsig'
import { shortName } from '@/lib/branches'

const S0 = useStore.getState

// The board line a flow node stands for (#34): one of the node's sessions, else a live line with its name in its
// directory (board.json is up to ~1 min old, so its sid can lag a /clear). Only lines with a tmux pane can be opened.
export function flowLine(n: FlowNode): { ws: string; l: Line } | null {
  const W = S0().data?.workspaces || {}
  for (const k in W) for (const l of W[k].lines || []) {
    const cwd = absDir(W[k].root, l.cwd)   // #129: outside lines carry an absolute cwd
    if ((n.sids || []).includes(l.sid) || (n.live && l.name === n.name && cwd === n.cwd)) return { ws: k, l }
  }
  return null
}

export const F_LEG = (() => {
  const c = (fill: string, stroke: string, w: number, dash: string, op: number, extra = '') => '<svg width=22 height=22>' + extra + '<circle cx=11 cy=11 r=7 fill="' + fill + '" stroke="' + stroke + '" stroke-width=' + w + ' stroke-dasharray="' + dash + '" opacity=' + op + ' /></svg>'
  const a = (col: string, dash: string) => '<svg width=30 height=10><path d="M1,5 H22" stroke="' + col + '" stroke-width=2 stroke-dasharray="' + dash + '"/><path d="M21,1 L29,5 L21,9 z" fill="' + col + '"/></svg>'
  return '<div class=lgb><div><h5>Session</h5>' +
    '<div>' + c('var(--f-busy)', 'none', 1.5, '', 1, '<circle cx=11 cy=11 r=7 fill=none stroke="var(--f-busy)" stroke-width=2 class=breathe />') + 'working <span class=n data-c=busy></span></div>' +
    '<div>' + c('var(--f-idle)', 'none', 1.5, '', 1) + 'idle, waiting for input <span class=n data-c=idle></span></div>' +
    '<div>' + c('none', 'var(--mute)', 1.5, '', .6) + 'exited (seen this day) <span class=n data-c=gone></span></div>' +
    '<div>' + c('var(--f-idle)', 'var(--f-bad)', 2, '3 2', 1) + '⚠ two live sessions share one name <span class=n data-c=clash></span></div>' +
    '<div><svg width=30 height=14><path d="M6,7 H24" stroke="var(--mute)" stroke-width=10 stroke-linecap=round opacity=.2 /><circle cx=6 cy=7 r=4 fill="var(--f-idle)" /><circle cx=24 cy=7 r=4 fill="var(--f-idle)" /></svg>a branch line joined to the session it branched from</div></div>' +
    '<div><h5>Message (arrow = receiver)</h5><div>' + a('var(--f-ok)', '') + 'delivered</div><div>' + a('var(--f-warn)', '4 2') + 'delivered, no reply within 15 min</div>' +
    '<div>' + a('var(--f-bad)', '4 2') + 'sent but never received / received without a send</div><div>' + a('var(--acc)', '2 3') + 'dispatch line in _beacons/log</div></div></div>'
})()

interface View { x: number; y: number; w: number; h: number }
interface Pos { x: number; y: number; a: number; ctr: number | boolean }
interface Clu { k: string; c: FlowNode | false | undefined; ring: FlowNode[]; rr: number; rad: number; x: number; y: number }

export function makeFlow(ws: string | null) {
  const NS = 'http://www.w3.org/2000/svg', BAD: Record<string, number> = { lost: 1, error: 1, nosend: 1 }, SEP = '\u0001'
  const root = document.createElement('div'); root.className = 'flow'
  root.innerHTML = '<div class=fbar><span class=fseg><span data-a=live class=on>Live</span><span data-a=replay title="Play the day back in 30 s">Replay day</span></span>' +
    '<input type=date class=fday title="Day to show"><select class=ffx title="How an edge flows after a message"><option value=dash>marching dashes</option><option value=chev>chevrons</option><option value=comet>comet pulse</option><option value=static>static</option></select>' +
    '<span class=fclock>--:--</span><span class=fmeta></span></div>' +
    '<div class=fbody><div class=fgraph><svg></svg><div class=fzm><span data-z=out title="Zoom out">−</span><span data-z=reset class=fzv title="Reset view">100%</span><span data-z=in title="Zoom in">+</span><span data-z=reset title="Reset view (or double-click)">⟲</span></div>' +
    '<details class=flg><summary>Legend</summary>' + F_LEG + '</details></div>' +
    '<div class=fside><div class=fh>Messages</div><div class=fevs></div></div></div>'
  const q = <T extends Element = HTMLElement>(s: string) => root.querySelector(s) as T, S = q<SVGSVGElement>('svg'), lg = q<HTMLDetailsElement>('.flg')
  const fxSel = q<HTMLSelectElement>('.ffx'), dayIn = q<HTMLInputElement>('.fday'), evs = q('.fevs')
  lg.open = S0().flowLegend; fxSel.value = S0().flowFx || 'dash'
  lg.ontoggle = () => S0().setFlowLegend(lg.open)
  let data: FlowData | null = null, pos: Record<string, Pos> = {}, fam: Record<string, string> = {}, R = 16, clus: Clu[] = [], bb: { x0: number; y0: number; x1: number; y1: number } | null = null
  let view: View | null = null, base: View | null = null, sizeSig = '', lastSig = '', mode = 'live', timers: number[] = [], timer: number | null = null
  const seen = new Set<string>(), active: Record<string, number> = {}, HOLD: Record<string, number> = { live: 30000, replay: 1500 }
  const el = (tag: string, at: Record<string, string | number>, parent: Element = S) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, String(at[k])); parent.appendChild(e); return e as SVGElement }
  const hm = (t: string | number) => new Date(t).toTimeString().slice(0, 8), key = (e: FlowEdge) => e.t + e.from + e.text + e.state
  const color = (s: string) => s === 'ok' ? 'var(--f-ok)' : BAD[s] ? 'var(--f-bad)' : s === 'dispatch' ? 'var(--acc)' : 'var(--f-warn)'
  const short = (n: { name: string }) => { const t = n.name.replace(/@\d\dh\d\d-\d\d\w{3}·.*$/, ''); return t.length > 22 ? t.slice(0, 21) + '…' : t }   // dispatch's "line@time·ws" names
  function layout() {                                   // clusters of nodes by workspace, in abstract units; the view fits them
    const d = data!, deg: Record<string, number> = {}; d.edges.forEach(e => { deg[e.from] = (deg[e.from] || 0) + 1; deg[e.to] = (deg[e.to] || 0) + 1 })
    const N = d.nodes.length; R = N > 30 ? 10 : N > 16 ? 12 : N > 8 ? 14 : 16
    const groups: Record<string, FlowNode[]> = {}; d.nodes.forEach(n => (groups[n.ws || ''] = groups[n.ws || ''] || []).push(n))
    const HEAD_WS = headWs(S0().data), main = ws && groups[ws] ? ws : HEAD_WS && groups[HEAD_WS] ? HEAD_WS : null   // #231
    const keys = Object.keys(groups).sort((a, b) => +(b === main) - +(a === main) || +(a === '') - +(b === '') || a.localeCompare(b))
    const W = S0().data?.workspaces || {}
    // #225: a branch line's node → its parent's node (the board's line.parent, same workspace), when both are drawn
    const hit = new Map(d.nodes.map(n => [n.id, flowLine(n)] as const)); fam = {}
    d.nodes.forEach(n => { const h = hit.get(n.id), p = h?.l.parent; if (!h || !p) return
      const m = d.nodes.find(x => x !== n && hit.get(x.id)?.ws === h.ws && hit.get(x.id)?.l.role === p); if (m) fam[n.id] = m.id })
    // on the ring a branch comes right after its parent (a branch of the centre stays where it is: the centre is next to all)
    const famOrder = (ring: FlowNode[]) => { const out: FlowNode[] = [], put = (n: FlowNode) => { if (out.includes(n)) return; out.push(n); ring.filter(x => fam[x.id] === n.id).forEach(put) }
      ring.forEach(n => { if (!ring.some(x => x.id === fam[n.id])) put(n) }); ring.forEach(put); return out }
    clus = keys.map(k => { const ns = groups[k], rt = W[k]?.root
      const c = !!k && !W[k]?.other && (ns.find(n => n.cwd === rt) || [...ns].sort((a, b) => (deg[b.id] || 0) - (deg[a.id] || 0))[0])   // controller in the middle
      const ring = famOrder(ns.filter(n => n !== c)), m = ring.length, rr = m ? (c ? Math.max(R * 5.5, m * (2 * R + 34) / (2 * Math.PI)) : m > 1 ? Math.max(R * 2.5, m * (2 * R + 34) / (2 * Math.PI)) : 0) : 0
      return { k, c, ring, rr, rad: rr + R + (m ? 54 : 40), x: 0, y: 0 } })
    const ctr = main ? clus[0] : null, others = main ? clus.slice(1) : clus
    const tot = others.reduce((s, c) => s + 2 * c.rad + 24, 0), Rc = others.length < 2 && !ctr ? 0 : Math.max((ctr ? ctr.rad : 0) + Math.max(0, ...others.map(c => c.rad)) + 24, tot / (2 * Math.PI))
    if (ctr) { ctr.x = 0; ctr.y = 0 }
    const sx = Math.max(1, (S.clientWidth || 800) / (S.clientHeight || 500) * .85)   // ring stretched into an ellipse to fill a wide box (never closer)
    let a = -Math.PI / 2; others.forEach(c => { const da = (2 * c.rad + 24) / tot * 2 * Math.PI; a += da / 2; c.x = Rc * sx * Math.cos(a); c.y = Rc * Math.sin(a); a += da / 2 })
    pos = {}; clus.forEach(c => { if (c.c) pos[c.c.id] = { x: c.x, y: c.y, a: Math.PI / 2, ctr: 1 }
      c.ring.forEach((n, i) => { const m = c.ring.length, t = -Math.PI / 2 + (m % 2 ? 0 : Math.PI / m) + 2 * Math.PI * i / m   /* even count: bottom stays free for the centre's label */
        pos[n.id] = { x: c.x + c.rr * Math.cos(t), y: c.y + c.rr * Math.sin(t), a: t, ctr: c.ring.length === 1 && !c.c } }) })
    bb = { x0: Math.min(...clus.map(c => c.x - c.rad)), y0: Math.min(...clus.map(c => c.y - c.rad)), x1: Math.max(...clus.map(c => c.x + c.rad)), y1: Math.max(...clus.map(c => c.y + c.rad)) }
  }
  function fit(): View {                                // base view = all clusters, same aspect as the box, never above 130%
    const W = S.clientWidth || 800, H = S.clientHeight || 500, b = bb!; let w = Math.max(b.x1 - b.x0, W / 1.3), h = Math.max(b.y1 - b.y0, H / 1.3)
    if (w / h < W / H) w = h * W / H; else h = w * H / W; const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2
    return { x: cx - w / 2, y: cy - h / 2, w, h }
  }
  const setView = () => { const v = view!; S.setAttribute('viewBox', v.x + ' ' + v.y + ' ' + v.w + ' ' + v.h); q('.fzv').textContent = Math.round(base!.w / v.w * 100) + '%' }
  function zoomAt(f: number, cx: number, cy: number) { // f < 1 zooms in; (cx, cy) = fixed point, 0..1 of the visible area
    if (!view || !base) return; const w = Math.min(Math.max(view.w * f, base.w / 10), base.w * 4), k = w / view.w, px = view.x + cx * view.w, py = view.y + cy * view.h
    view = { x: px - (px - view.x) * k, y: py - (py - view.y) * k, w, h: view.h * k }; setView()
  }
  const resetView = () => { if (base) { view = { ...base }; setView() } }
  S.addEventListener('wheel', e => { if (!view) return; e.preventDefault(); const r = S.getBoundingClientRect()
    zoomAt(Math.min(Math.max(Math.exp(e.deltaY * .0015), .5), 2), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height) }, { passive: false })
  S.addEventListener('pointerdown', e => { if (!view || e.button || (e.target as Element).closest('.go')) return; const r = S.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, v0 = view
    S.setPointerCapture(e.pointerId); S.classList.add('drag')
    S.onpointermove = m => { view = { ...v0, x: v0.x - (m.clientX - x0) / r.width * v0.w, y: v0.y - (m.clientY - y0) / r.height * v0.h }; setView() }
    S.onpointerup = S.onpointercancel = () => { S.onpointermove = null; S.classList.remove('drag') } })
  S.addEventListener('dblclick', resetView)
  q('.fzm').onclick = e => { const z = (e.target as HTMLElement).dataset.z; if (z === 'in') zoomAt(1 / 1.25, .5, .5); else if (z === 'out') zoomAt(1.25, .5, .5); else if (z) resetView() }
  function curve(a: string, b: string) {               // A->B and B->A bow to opposite sides; stop short so the arrowhead shows
    const p = pos[a], q2 = pos[b], mx = (p.x + q2.x) / 2 - (q2.y - p.y) * .15, my = (p.y + q2.y) / 2 + (q2.x - p.x) * .15, dx = q2.x - mx, dy = q2.y - my, d = Math.hypot(dx, dy) || 1
    return 'M' + p.x + ',' + p.y + ' Q' + mx + ',' + my + ' ' + (q2.x - dx / d * (R + 3)) + ',' + (q2.y - dy / d * (R + 3))
  }
  function draw() {
    S.innerHTML = ''; if (!data) return
    if (!data.nodes.length) { view = base = null; S.removeAttribute('viewBox'); q('.fzv').textContent = '100%'
      el('text', { x: '50%', y: '50%', 'text-anchor': 'middle', opacity: .6 }).textContent = 'No sessions with messages this day'; return }
    layout(); const sg = S.clientWidth + 'x' + S.clientHeight + ':' + data.nodes.map(n => n.id + n.ws).sort().join()
    base = fit(); if (!view || sg !== sizeSig) { view = { ...base }; sizeSig = sg } setView()
    const fs = R >= 14 ? 12 : 11, defs = el('defs', {}), W = S0().data?.workspaces || {}, HEAD_WS = headWs(S0().data)   // #231
    for (const s of ['ok', 'noreply', 'lost', 'dispatch']) { const m = el('marker', { id: 'fa-' + (ws || '') + s, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: R * .8, markerHeight: R * .8,
      orient: 'auto-start-reverse', markerUnits: 'userSpaceOnUse' }, defs); el('path', { d: 'M0,0 L10,5 L0,10 z', fill: color(s) }, m) }
    clus.forEach(c => { if (!c.k && !c.ring.length) return; const real = c.k && W[c.k], go = real && c.k !== ws, g = el('g', { class: 'clu' + (go ? ' go' : '') })
      el('circle', { cx: c.x, cy: c.y, r: c.rad, fill: c.k === HEAD_WS ? 'color-mix(in srgb, var(--head-accent) 6%, transparent)' : 'rgba(128,128,128,.045)', stroke: c.k === HEAD_WS ? 'color-mix(in srgb, var(--head-accent) 45%, transparent)' : 'var(--line)', 'stroke-dasharray': c.k ? '' : '4 4' }, g)
      el('text', { x: c.x, y: c.y - c.rad + 18, 'text-anchor': 'middle', 'font-size': fs + 1, 'font-weight': 600, fill: c.k === HEAD_WS ? 'var(--head-accent)' : 'var(--mute)', style: 'fill:' + (c.k === HEAD_WS ? 'var(--head-accent)' : 'var(--mute)') }, g).textContent = c.k || 'outside the board'
      if (go) { el('title', {}, g).textContent = 'Open workspace ' + c.k; (g as SVGGElement).onclick = () => S0().goWs(c.k) } })
    for (const b in fam) { const p = pos[fam[b]], q2 = pos[b]; if (!p || !q2) continue   // #225: the tie of a branch to its parent, under the message edges
      const g = el('g', { class: 'ft' })
      el('path', { d: 'M' + p.x + ',' + p.y + ' L' + q2.x + ',' + q2.y, stroke: 'var(--mute)', 'stroke-width': R * 1.1, 'stroke-linecap': 'round', opacity: .2, fill: 'none' }, g)   // a soft stalk from circle to circle, unlike any message arrow
      el('title', {}, g).textContent = N(b) + ' branched from ' + N(fam[b]) }
    const pairs: Record<string, { n: number; s: string }> = {}
    data.edges.forEach(e => { if (!pos[e.from] || !pos[e.to] || e.from === e.to) return; const k = e.from + SEP + e.to, p = pairs[k] = pairs[k] || { n: 0, s: e.state }
      p.n++; if (BAD[e.state] || (e.state === 'noreply' && !BAD[p.s]) || (p.s === 'dispatch' && e.state !== 'dispatch')) p.s = e.state })
    const fx = fxSel.value
    for (const k in pairs) { const [a, b] = k.split(SEP), p = pairs[k], d = curve(a, b), c = color(p.s), g = el('g', { class: 'fe' }) as SVGGElement; g.dataset.k = k
      const dur = (BAD[p.s] ? 4 : 2.4) / (1 + Math.log2(p.n) / 2)   // busier pair flows faster; broken edges crawl
      const line = el('path', { d, fill: 'none', stroke: c, 'stroke-width': 1 + Math.log2(p.n), opacity: .6, 'stroke-dasharray': p.s === 'ok' ? '' : p.s === 'dispatch' ? '2 3' : '6 4',
        'marker-end': 'url(#fa-' + (ws || '') + (BAD[p.s] ? 'lost' : p.s) + ')' }, g)
      if (fx === 'dash') { line.classList.add('march'); line.style.animationDuration = dur / 2 + 's' }
      const ride = (shape: string, at: Record<string, string | number>, i: number, n: number) => { const m = el(shape, Object.assign({ class: 'rider' }, at), g)
        el('animateMotion', { dur: dur + 's', repeatCount: 'indefinite', rotate: 'auto', begin: -(dur * i / n) + 's', path: d }, m); return m }
      if (fx === 'chev') for (let i = 0; i < 3; i++) ride('path', { d: 'M-5,-5 L2,0 L-5,5', fill: 'none', stroke: c, 'stroke-width': 2.5 }, i, 3)
      if (fx === 'comet') { const m = ride('circle', { r: 4, fill: c }, 0, 1); el('animate', { attributeName: 'opacity', values: '0;1;1;0', dur: dur + 's', repeatCount: 'indefinite' }, m) } }
    tick()
    const cnt: Record<string, number> = { busy: 0, idle: 0, gone: 0, clash: 0 }; data.nodes.forEach(n => { const k = n.live ? n.status || 'idle' : 'gone'; cnt[k] = (cnt[k] || 0) + 1; if (n.clash) cnt.clash++ })
    root.querySelectorAll<HTMLElement>('.flg [data-c]').forEach(e => e.textContent = '× ' + (cnt[e.dataset.c!] || 0))
    data.nodes.forEach(n => { const p = pos[n.id]; if (!p) return; const hit = flowLine(n), go = hit && hit.l.target, g = el('g', { class: 'fn' + (go ? ' go' : '') }) as SVGGElement, busy = n.live && n.status === 'busy'
      if (go) g.onclick = e => { const h = flowLine(n); if (h && h.l.target) S0().goLine(h.ws, h.l, e.ctrlKey || e.metaKey) }
      if (busy) el('circle', { cx: p.x, cy: p.y, r: R + 2, fill: 'none', stroke: 'var(--f-busy)', 'stroke-width': 3, class: 'breathe' }, g)
      el('circle', { cx: p.x, cy: p.y, r: R, fill: n.live ? (busy ? 'var(--f-busy)' : 'var(--f-idle)') : 'var(--panel)', stroke: n.clash ? 'var(--f-bad)' : n.live ? 'none' : 'var(--mute)',
        'stroke-width': n.clash ? 3 : 1.5, 'stroke-dasharray': n.clash ? '4 3' : '', opacity: n.live ? 1 : .6 }, g)
      const ca = Math.cos(p.a), sa = Math.sin(p.a), off = R + 6
      const t = el('text', p.ctr ? { x: p.x, y: p.y + R + fs + 4, 'text-anchor': 'middle' } : { x: p.x + off * ca, y: p.y + off * sa + (sa > .5 ? fs * .9 : sa < -.5 ? -2 : fs * .35),
        'text-anchor': ca > .3 ? 'start' : ca < -.3 ? 'end' : 'middle' }, g)
      t.setAttribute('font-size', String(fs)); t.setAttribute('opacity', n.live ? '1' : '.65')
      t.textContent = short(fam[n.id] ? { name: shortName(n.name, hit?.l.parent || '') } : n) + (n.clash && n.sessions === 1 ? ' · ' + n.id.slice(0, 4) + ' ⚠' : '')
      el('title', {}, g).textContent = n.name + (hit?.l.parent ? ' · branched from ' + (fam[n.id] ? N(fam[n.id]) : hit.l.parent) : '') + '\n' + (n.cwd || '(no session answered to this address)') + '\n' + (n.live ? n.status : 'exited') + ' · ' + (n.sessions || 0) + ' session(s) this day' + (n.clash ? ' · ⚠ name clash' : '') +
        '\n' + (go ? 'Click to open this session' + (hit!.ws !== ws ? ' (workspace ' + hit!.ws + ')' : '') : hit ? 'No terminal to open (no tmux pane)' : 'No session to open (exited)') })
  }
  const activate = (e: FlowEdge) => { const k = e.from + SEP + e.to, until = (mode === 'live' ? +new Date(e.t) : Date.now()) + HOLD[mode]; active[k] = Math.max(active[k] || 0, until) }
  function tick() { const now = Date.now(); S.querySelectorAll<SVGGElement>('g.fe').forEach(g => g.classList.toggle('on', (active[g.dataset.k!] || 0) > now)) }
  let beat = 0   // #151: runs only while the view is on the page; it used to run for good in every workspace ever opened
  const N = (id: string) => (data!.nodes.find(n => n.id === id) || { name: id }).name
  function fire(e: FlowEdge, animate: boolean) { activate(e)   // light dot runs along the edge, receiver flashes
    if (animate && pos[e.from] && pos[e.to] && e.from !== e.to && S.querySelector('g')) {
      const p = el('path', { d: curve(e.from, e.to), fill: 'none', stroke: 'none' }) as SVGPathElement, L = p.getTotalLength()
      const dot = el('circle', { r: Math.max(4, R * .38), fill: color(e.state) }), t0 = performance.now(), stop = BAD[e.state] ? .55 : 1
      const step = (now: number) => { const f = Math.min((now - t0) / 900, 1) * stop, pt = p.getPointAtLength(L * f); dot.setAttribute('cx', String(pt.x)); dot.setAttribute('cy', String(pt.y))
        if (f < stop) { requestAnimationFrame(step); return }
        setTimeout(() => { dot.remove(); p.remove() }, BAD[e.state] ? 1500 : 0)   // broken edge: dot dies mid-way
        if (!BAD[e.state] || e.state === 'nosend') { const r = el('circle', { cx: pos[e.to].x, cy: pos[e.to].y, r: R, fill: 'none', stroke: color(e.state), 'stroke-width': 3, class: 'flash' }); setTimeout(() => r.remove(), 600) } }
      step(t0) }
    const d = document.createElement('div'); d.className = 'ev ' + e.state; d.title = hm(e.t) + '  ' + N(e.from) + ' → ' + N(e.to) + '\n' + e.text + (e.lag != null ? '\ndelivered after ' + e.lag + ' s' : '')
    d.innerHTML = '<span class=tm>' + hm(e.t).slice(0, 5) + '</span> <b>' + esc(short({ name: N(e.from) })) + '</b> → <b>' + esc(short({ name: N(e.to) })) + '</b> ' + (e.state === 'ok' ? '' : '[' + e.state + '] ') + esc(e.text)
    evs.prepend(d); while (evs.children.length > 300) evs.lastChild!.remove()
  }
  async function load() {
    const day = dayIn.value, u = new URLSearchParams(); if (day) u.set('day', day); if (ws) u.set('ws', ws)
    data = await (await fetch('/api/flow?' + u)).json() as FlowData; if (!dayIn.value) dayIn.value = data.day
    const bad = data.edges.filter(e => BAD[e.state]).length
    q('.fmeta').textContent = data.nodes.length + ' sessions · ' + data.edges.length + ' messages' + (bad ? ' · ' + bad + ' broken' : '')
  }
  const visible = () => root.isConnected && root.offsetParent !== null && !document.hidden
  async function live() {
    timer = null; if (mode !== 'live') return
    if (visible()) { try {
      await load(); const d = data!, fresh = d.edges.filter(e => !seen.has(key(e)))
      const sig = flowSig(S.clientWidth + 'x' + S.clientHeight, d, n => flowLine(n)?.l)   // redraw only on change: keeps the flow smooth
      if (sig !== lastSig) { draw(); lastSig = sig }
      if (seen.size) fresh.forEach((e, i) => timers.push(window.setTimeout(() => fire(e, true), i * 400)))
      else d.edges.slice(-30).forEach(e => fire(e, false))     // first load: list recent history without animating it all
      fresh.forEach(e => seen.add(key(e))); q('.fclock').textContent = 'live · ' + hm(Date.now())
    } catch { q('.fclock').textContent = 'cannot load /api/flow' } }
    timer = window.setTimeout(live, 3000)
  }
  const clearAll = () => { timers.forEach(clearTimeout); timers = []; if (timer) { clearTimeout(timer); timer = null } for (const k in active) delete active[k]; evs.innerHTML = '' }
  async function replay() {
    clearAll(); mode = 'replay'; try { await load() } catch { q('.fclock').textContent = 'cannot load /api/flow'; return }
    lastSig = ''; draw(); const d = data!
    if (!d.edges.length) { q('.fclock').textContent = 'no messages this day'; return }
    const T = d.edges.map(e => +new Date(e.t)), t0 = T[0], span = Math.max(T[T.length - 1] - t0, 1)
    d.edges.forEach((e, i) => timers.push(window.setTimeout(() => { fire(e, true); q('.fclock').textContent = 'replay · ' + hm(e.t) }, (T[i] - t0) / span * 30000)))
    timers.push(window.setTimeout(() => { q('.fclock').textContent += ' · done' }, 31000))
  }
  const setMode = (m: string) => { root.querySelectorAll<HTMLElement>('.fseg span').forEach(s => s.classList.toggle('on', s.dataset.a === m)); if (m === 'live') { clearAll(); mode = 'live'; seen.clear(); lastSig = ''; live() } else replay() }
  q('.fseg').onclick = e => { const a = (e.target as HTMLElement).dataset.a; if (a) setMode(a) }
  dayIn.onchange = () => setMode(mode)
  fxSel.onchange = () => { S0().setFlowFx(fxSel.value); draw() }
  new ResizeObserver(() => { if (data && visible() && S.clientWidth + 'x' + S.clientHeight !== sizeSig.split(':')[0]) draw() }).observe(S)
  return { el: root, kick() { if (mode === 'live' && !data) { if (timer) clearTimeout(timer); live() } },
    on() { if (!beat) beat = window.setInterval(tick, 500) }, off() { clearInterval(beat); beat = 0 } }
}

const FLOWS: Record<string, ReturnType<typeof makeFlow>> = {}
export const flowView = (ws: string | null) => FLOWS[ws || ''] || (FLOWS[ws || ''] = makeFlow(ws || null))

export default function Flow({ ws }: { ws: string }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { const f = flowView(ws); box.current!.appendChild(f.el); f.on(); f.kick(); return () => { f.off(); f.el.remove() } }, [ws])
  return <div ref={box} className="flex min-h-105 flex-1 flex-col [&>.flow]:flex-1" />
}
