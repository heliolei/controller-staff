// The window's width, followed on resize (#223: the narrow-window folds of the workspace page)
import { useEffect, useState } from 'react'

export function useWidth() {
  const [w, setW] = useState(innerWidth)
  useEffect(() => { const f = () => setW(innerWidth); addEventListener('resize', f); return () => removeEventListener('resize', f) }, [])
  return w
}
