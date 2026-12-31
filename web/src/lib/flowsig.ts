// When the Flow view must be drawn again: its box, its messages, its nodes, and the board line each node stands for
// (B287). The line decides the tie of a branch to its parent and whether a node can be opened, and it comes from the
// page's board.json, up to 30 s behind /api/flow: a line woken a moment ago is a node before the page knows its line, and
// with the nodes alone in here the drawing made then, without the tie, was never made again.
import type { FlowData, FlowNode, Line } from './types'

export const flowSig = (box: string, d: Pick<FlowData, 'edges' | 'nodes'>, lineOf: (n: FlowNode) => Pick<Line, 'role' | 'parent' | 'target'> | undefined) =>
  box + ':' + d.edges.length + d.nodes.map(n => { const l = lineOf(n); return n.id + n.status + (l ? '|' + [l.role, l.parent || '', l.target || ''].join('|') : '') }).join()
