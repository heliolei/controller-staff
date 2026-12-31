// #154: does a tab's Chat box hold text that was not sent? Each mounted Chat pane registers a reader under its tab id;
// openLine asks before a tab is taken over. Only the yes / no crosses over: the text stays in the text box.
const readers = new Map<string, () => boolean>()
export const draftReader = (id: string, f: () => boolean) => { readers.set(id, f); return () => { if (readers.get(id) === f) readers.delete(id) } }
export const hasDraft = (id: string) => { try { return !!readers.get(id)?.() } catch { return false } }
// not empty and not only whitespace
export const isDraft = (v: string | null | undefined) => !!v && v.trim() !== ''
