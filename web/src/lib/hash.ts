// #ws=<k>[&lock=1][&t=<target>]: parse and build. A window opened for one workspace (#57) arrives with &lock=1 and an
// optional session; it is locked and the hash is reduced to #ws=<k>.
export interface Hash { ws: string | null; lock: boolean; t: string | null }

export function parseHash(h: string = location.hash): Hash {
  const m = h.match(/^#ws=([^&]+)(&lock=1)?(?:&t=(.+))?$/)
  if (!m) return { ws: null, lock: false, t: null }
  return { ws: decodeURIComponent(m[1]), lock: !!m[2], t: m[3] ? decodeURIComponent(m[3]) : null }
}

export const wsHash = (k: string | null) => (k ? '#ws=' + encodeURIComponent(k) : '')
