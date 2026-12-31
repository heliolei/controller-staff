// Shell / Electron host only: the page draws the window buttons, GNOME style (#91): a 24 px round background, darker on
// hover and press, close not red, dimmed while the window is unfocused (html.bs-blur). They keep their screen size
// whatever the page zoom (--zf, #93). no-drag, and rendered after every drag strip (Electron's later rect wins).
import { useEffect, useState } from 'react'
import { SHELL } from '@/lib/shell'

export default function WindowButtons() {
  const [max, setMax] = useState(!!window.boardShell?.maximized)
  useEffect(() => { if (!SHELL) return; const f = () => setMax(!!window.boardShell!.maximized); addEventListener('boardshell', f); return () => removeEventListener('boardshell', f) }, [])
  if (!SHELL) return null
  const bs = window.boardShell!
  return (
    <div id="wbtn">
      <span data-w="min" title="Minimize" onClick={() => bs.minimize!()}><svg viewBox="0 0 10 10"><path d="M0 5h10" /></svg></span>
      <span data-w="max" title={max ? 'Restore' : 'Maximize'} onClick={() => bs.maximize!()}>
        <svg viewBox="0 0 10 10">{max ? <g><rect x="0.5" y="2.5" width="7" height="7" /><path d="M2.5 2.5V.5h7v7h-2" /></g> : <rect x="0.5" y="0.5" width="9" height="9" />}</svg>
      </span>
      <span data-w="close" title="Close window" onClick={() => bs.close!()}><svg viewBox="0 0 10 10"><path d="M0 0l10 10M10 0L0 10" /></svg></span>
    </div>
  )
}
