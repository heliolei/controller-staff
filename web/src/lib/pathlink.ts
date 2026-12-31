// #222: a file path printed in a session's reply (Terminal link, Chat link), opened: a file under the workspace root in
// a file tab on the board (#206: text, Markdown, images), any other file in its default app (#71's /api/open)
import { useStore } from '@/store'
import { termPaths } from './api'
import { fileTabForAbs } from './fileview'
import { termOpen } from '@/components/workspace/SendBar'

// true when it went to a file tab (the terminal does not take the focus back then)
export async function openPrinted(t: string, p: string): Promise<boolean> {
  const f: Record<string, { abs?: string }> = await termPaths(t, [p]), abs = f[p]?.abs
  const s = useStore.getState(), ws = s.curWs, ft = abs && ws ? fileTabForAbs(s.data?.workspaces[ws], ws, abs) : null
  if (ft) { s.openFile(ft); return true }
  await termOpen(t, p); return false
}
