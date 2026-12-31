// The board server's 15 endpoints, typed. Reads: board.json, health, chat, flow, restart (moved / check / job), ready,
// image?path. Writes: send focus restart image raise window viewing paths open — the dev proxy refuses the
// ones that act on sessions or windows until S2.
import type { ActResult, Board, Health, Setup, SetupResult, SkillUpdate } from './types'

export async function getBoard(): Promise<Board> {
  const r = await fetch('/board.json?' + Date.now())   // absolute: the page may be served from a subfolder (web/dist/)
  if (!r.ok) { await r.body?.cancel().catch(() => {}); throw new Error('board.json ' + r.status) }   // #112 rule
  return r.json()
}

// two failed polls in a row = the board server is gone; a 404 (server older than #54) is not an outage
export async function getHealth(): Promise<{ h: Health | null; gone: boolean }> {
  try { const q = await fetch('/api/health?_=' + Date.now()); if (!q.ok) await q.body?.cancel().catch(() => {}); return { h: q.ok ? await q.json() : null, gone: false } } catch { return { h: null, gone: true } }
}

// POST JSON; throws the server's error on a non-2xx answer
export const postJ = <T = any>(u: string, o: unknown): Promise<T> =>
  fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) })
    .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status); return j })

// fire and forget, like app.html's fetch(...).catch(()=>{}). The body is read to its end and dropped (#112): a response
// nobody reads keeps its shm transfer buffer and one fd open in the renderer for good (keepalive or not), and the
// viewing beat alone filled the renderer's 1024 fds in about 23 h
export const postQuiet = (u: string, o: unknown, keepalive = false) =>
  fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o), keepalive }).then(r => r.arrayBuffer()).catch(() => {})

// a non-OK answer (404 from an older server, 403, 500) gives null; its body is cancelled, not left unread (#201, #112 rule)
export const getJ = async <T = any>(u: string): Promise<T | null> => {
  const q = await fetch(u)
  if (q.ok) return q.json()
  await q.body?.cancel().catch(() => {}); return null
}

// #157: a workflow action. Only a board window of the Electron host can ask: its main process reads the server's token
// and hands it over through preload (boardShell.token). A 403 is tried once more with a fresh token (the server
// restarted since). The answer is always an ActResult; a refusal before any script ran comes back as {ran: false}.
async function actPost<T extends { ran: boolean; verb: string; reason?: string | null }>(body: { verb: string } & Record<string, unknown>, where: string): Promise<T> {
  const tk = window.boardShell?.token, no = (reason: string) => ({ ran: false, verb: body.verb, reason }) as T
  if (!tk) return no(where)
  try {
    for (let i = 0; ; i++) {
      const r = await fetch('/api/act', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSB-Token': (await tk()) || '' }, body: JSON.stringify(body) })
      const j = await r.json().catch(() => ({}))
      if (r.status === 403 && i === 0) continue
      return r.ok ? j : no(j.error || 'HTTP ' + r.status)
    }
  } catch (e) { return no('the board server did not answer (' + (e as Error).message + ')') }
}
export const act = (ws: string, pid: number, verb: string) =>
  actPost<ActResult>({ ws, pid, verb }, "Checks run from the board's own window (Electron), started after this version was installed.")
// #159: the two setup actions name a folder only by the ticket the host's folder dialog gave (boardShell.pick)
export const setupAct = (verb: 'create-workspace' | 'start-controller', pick: string, flag = false) =>
  actPost<SetupResult>({ verb, pick, ...(flag ? { [verb === 'create-workspace' ? 'apply' : 'trust']: true } : {}) }, "This runs from the board's own window (the desktop app).")
// #175: a one-off session: the page names its folder itself (typed, pasted, or filled by the host's folder dialog)
export interface NewSessionResult { ran: boolean; verb: string; reason?: string | null; field?: 'name' | 'path' | null; name?: string; target?: string | null; dir?: string }
export const newSessionAct = (name: string, path: string) =>
  actPost<NewSessionResult>({ verb: 'new-session', name, path }, "This runs from the board's own window (the desktop app).")
// #210: wake a line the board lists as asleep (#209): {verb, ws, role}; the server picks resume or a clean session
export interface WakeResult {
  ran: boolean; verb: string; reason?: string | null; role?: string; mode?: 'resume' | 'fresh'; how?: 'launch' | 'dispatch' | 'start-controller'
  stage?: 'started' | 'trust' | 'bypass-warning' | 'waiting' | 'failed'; secs?: number; tmux?: string | null; note?: string | null; lines?: string[]; attach?: string | null; sent?: boolean
  code?: number; cmd?: string   // wake-refused: dispatch's exit code; the command to open the line by hand (exit 7)
}
export const wakeAct = (ws: string, role: string) =>
  actPost<WakeResult>({ verb: 'wake', ws, role }, "Waking runs from the board's own window (the desktop app).")
// #211: line-sleep for one live line (role) or the whole workspace (role null); step 'preview' = its --dry-run,
// 'confirmed' = the real run with --yes (one line, after the user saw its warnings). The answer is line-sleep's own JSON.
export interface SleepRow { role: string; name: string; pid: number | null; result: 'slept' | 'would-sleep' | 'confirm' | 'skipped' | 'refused' | 'failed' | 'partial'; reason: string; code: number; warnings: string[]; why?: string; warn_codes?: string[] }   // why / warn_codes: line-sleep v4.91
export interface SleepResult { ran: boolean; verb: string; reason?: string | null; role?: string | null; step?: string; rc?: number; ok?: boolean; dry_run?: boolean; results?: SleepRow[]; upgrade?: boolean }
export const sleepAct = (ws: string, role: string | null, step: 'preview' | 'sleep' | 'confirmed') =>
  actPost<SleepResult>(role ? { verb: 'sleep', ws, role, step } : { verb: 'sleep-workspace', ws, step }, "Sleep runs from the board's own window (the desktop app).")
// B264 step 3: "Don't auto-sleep" on / off for one line: {verb, ws, role, on}; the server makes or removes its marker
export interface KeepAwakeResult { ran: boolean; verb: string; reason?: string | null; role?: string; on?: boolean; path?: string }
export const keepAwakeAct = (ws: string, role: string, on: boolean) =>
  actPost<KeepAwakeResult>({ verb: 'keep-awake', ws, role, on }, "This runs from the board's own window (the desktop app).")
export const getNewSession = async (): Promise<{ dir: string; home: string } | null> => { try { return await getJ('/api/new-session?_=' + Date.now()) } catch { return null } }
// #160: install what the app carries; the request names nothing but the verb
export const installAct = (apply = false) =>
  actPost<SetupResult>({ verb: 'install-skills', ...(apply ? { apply: true } : {}) }, "This runs from the board's own window (the desktop app).")
// #163: update the installed skills to the version the app carries; same shape as install-skills
export const updateAct = (apply = false) =>
  actPost<SetupResult>({ verb: 'update-skills', ...(apply ? { apply: true } : {}) }, "This runs from the board's own window (the desktop app).")
export const getUpdate = async (): Promise<SkillUpdate | null> => { try { return (await getJ<{ update: SkillUpdate }>('/api/setup?only=update&_=' + Date.now()))?.update ?? null } catch { return null } }
export const getSetup = async (): Promise<Setup | null> => { try { return await getJ<Setup>('/api/setup?_=' + Date.now()) } catch { return null } }

export interface Moved { jid: string; newpid?: number; done?: boolean; ok?: boolean }
export async function getMoved(): Promise<Record<string, Moved>> { try { return (await getJ('/api/restart?moved=1')) || {} } catch { return {} } }

export const viewing = (target: string, wid: string) => postQuiet('/api/viewing', { target, wid }, true)
export const focusPane = (t: string | null) => { if (t) postQuiet('/api/focus', { target: t }) }
export const raise = (token: string) => postQuiet('/api/raise', { token })
export const sendTo = (o: { target: string; text: string; context: string; images: string[] }) =>
  fetch('/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) }).then(r => r.json())
export const termPaths = (t: string, paths: unknown) =>
  postJ('/api/paths', { target: t, paths: Array.isArray(paths) ? paths.slice(0, 64).map(String) : [] }).then(j => j.found || {}).catch(() => ({}))

// #207: no xterm selection (a plain drag is Claude Code's own selection): the text it just copied into tmux's newest
// buffer, if that is recent and still on this pane's screen; '' otherwise, and from a server without /api/termsel
export const termSel = (t: string): Promise<string> =>
  postJ('/api/termsel', { target: t }).then(j => typeof j.text === 'string' ? j.text : '').catch(() => '')

// Images (#43, #47): the same limits as server.py
export const IMG_MB = 20, IMG_PER_MSG = 10, IMG_PX = 2000
export async function uploadImage(f: File | string): Promise<{ path: string; w?: number; h?: number }> {   // a File, or a file:// URI the server reads itself
  if (typeof f === 'string') return postJ('/api/image', { uri: f })
  if (f.size > IMG_MB * 1024 * 1024) throw new Error('images up to ' + IMG_MB + ' MB')
  const r = await fetch('/api/image', { method: 'POST', headers: { 'Content-Type': f.type || 'application/octet-stream' }, body: f })
  const j = await r.json().catch(() => ({ error: 'HTTP ' + r.status })); if (!r.ok || !j.path) throw new Error(j.error || ('HTTP ' + r.status)); return j
}
