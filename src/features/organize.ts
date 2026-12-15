/* Ordnung der Playlists: Kategorie (Main / Quelle / Sonstiges) und Ordner mit beliebig vielen Unterordnern.
   Nur lokal (kv 'organize'), ändert nichts bei Spotify. */
import { kv } from '../data/db'

export type Cat = 'main' | 'source' | 'other'
export const CATS: Record<Cat, string> = { main: 'Main', source: 'Quelle', other: 'Sonstiges' }
export interface Folder { id: string; name: string; parent?: string }
export interface Org { cat: Record<string, Cat>; folders: Folder[]; at: Record<string, string> }   // at: Playlist-ID → Ordner-ID

export const getOrg = async (): Promise<Org> => ({ cat: {}, folders: [], at: {}, ...(await kv.get<Org>('organize')) })
export const saveOrg = (o: Org) => kv.set('organize', o)

export const setCat = (o: Org, ids: string[], cat?: Cat): Org => {
  const c = { ...o.cat }
  for (const id of ids) if (cat) c[id] = cat; else delete c[id]
  return { ...o, cat: c }
}
export const moveTo = (o: Org, ids: string[], folder?: string): Org => {
  const at = { ...o.at }
  for (const id of ids) if (folder) at[id] = folder; else delete at[id]
  return { ...o, at }
}
export const addFolder = (o: Org, name: string, parent?: string): Org =>
  ({ ...o, folders: [...o.folders, { id: crypto.randomUUID(), name: name.trim(), parent }] })
export const renameFolder = (o: Org, id: string, name: string): Org =>
  ({ ...o, folders: o.folders.map(f => f.id === id ? { ...f, name: name.trim() } : f) })
/** Ordner löschen: Unterordner und Playlists rücken eine Ebene nach oben, nichts geht verloren. */
export function deleteFolder(o: Org, id: string): Org {
  const up = o.folders.find(f => f.id === id)?.parent
  const at = { ...o.at }
  for (const [p, f] of Object.entries(at)) if (f === id) { if (up) at[p] = up; else delete at[p] }
  return { ...o, at, folders: o.folders.filter(f => f.id !== id).map(f => f.parent === id ? { ...f, parent: up } : f) }
}
/** Ordner mit Einrückungstiefe, in Baum-Reihenfolge (für die Auswahlliste). */
export function flatFolders(o: Org, parent?: string, depth = 0): { f: Folder; depth: number }[] {
  return o.folders.filter(f => f.parent === parent).sort((a, b) => a.name.localeCompare(b.name, 'de'))
    .flatMap(f => [{ f, depth }, ...flatFolders(o, f.id, depth + 1)])
}
/** Pfad „Eltern › Kind“ für die Anzeige. */
export function pathOf(o: Org, id?: string): Folder[] {
  const out: Folder[] = []
  for (let f = o.folders.find(x => x.id === id); f; f = o.folders.find(x => x.id === f!.parent)) out.unshift(f)
  return out
}

/** Tageszähler „heute einsortiert“ (aus Quell-Playlists). */
export const DAILY_GOAL = 25
const today = () => new Date().toISOString().slice(0, 10)
export const getDaily = async () => { const d = await kv.get<{ day: string; n: number }>('daily'); return d?.day === today() ? d.n : 0 }
export const bumpDaily = async (by: number) => kv.set('daily', { day: today(), n: Math.max(0, (await getDaily()) + by) })
