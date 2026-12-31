// The localStorage entry every board window shares (index.ts persists the store under it); read here without the store,
// so a slice can look at what another window wrote without importing index.ts (#223).
export const KEY = 'csb'
export const readStored = (): Record<string, any> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}')?.state || {} } catch { return {} } }
