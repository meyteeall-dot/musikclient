/* Zwei Werkzeuge je Playlist: „Passende Songs finden“ (aus allen anderen Playlists, lokale Punkte, dann eine KI wählt und begründet)
   und „Sortiervorschläge“ (bis 25 Songs dieser Playlist, die woanders besser passen – nur lokale Punkte, deshalb schnell). */
import { completeJson, hasAi } from '../ai'
import { db, type Playlist, type Track } from '../data/db'
import { getOrg, type Org } from './organize'
import { fit, loadLibrary, rankWithout, suggest } from './suggest'

const CANDS = 40, FITS = 15, PLAN = 25
const MAX_SCAN = 600   // shortcut: Sortiervorschläge prüfen nur die ersten 600 Songs der Playlist; bei Bedarf in Stapeln
const tick = () => new Promise(r => setTimeout(r, 0))
const line = (t: Track) => `${t.artists[0]} – ${t.name}${t.year ? ` (${t.year})` : ''}`

export interface Found { track: Track; from: string; reason: string }

export async function findFits(p: Playlist): Promise<Found[]> {
  const lib = await loadLibrary()
  const src = lib.all.some(x => lib.cat[x.id] === 'source')   // gibt es Quell-Playlisten, kommen die Songs nur von dort
  const org = await getOrg(), placed = await placedIds(org, p.id, true)   // schon in einer (anderen) Main-Playlist: nicht mehr vorschlagen
  const own = lib.has.get(p.id) ?? new Set<string>()
  const never = new Set(lib.choices.filter(c => c.rejected && c.playlistId === p.id).map(c => c.trackId))
  const names = new Map(lib.all.map(x => [x.id, x.name]))
  const pool = new Map<string, { t: Track; from: string[] }>()
  for (const pt of await (await db).getAll('tracks')) {
    if (pt.id === p.id || (src && lib.cat[pt.id] !== 'source')) continue
    for (const t of pt.tracks) {
      if (own.has(t.id) || never.has(t.id) || placed.has(t.id)) continue
      const e = pool.get(t.id) ?? { t, from: [] }
      e.from.push(names.get(pt.id) ?? '?'); pool.set(t.id, e)
    }
  }
  const top = [...pool.values()].map(e => ({ ...e, s: fit(e.t, p, lib) })).sort((a, b) => b.s - a.s).slice(0, CANDS)
  const local = (n: number) => top.slice(0, n).map(e => ({ track: e.t, from: e.from[0], reason: 'Passt nach Punkten (Künstler, Genre, Stimmung, Epoche).' }))
  if (!(await hasAi())) return local(FITS)
  const prof = lib.profiles.find(x => x.id === p.id), tr = lib.tracks.get(p.id) ?? [], step = Math.max(1, Math.floor(tr.length / 25))
  try {
    const res = await Promise.race([completeJson<{ picks: { i: number; reason: string }[] }>({
      system: 'Du hilfst einem Nutzer, der seine Playlists sehr genau nach Klang, Stimmung, Genre und Epoche sortiert. Antworte ausschließlich mit JSON.',
      prompt: `Playlist „${p.name}“${prof ? ` – ${[prof.genres.join(', '), prof.era, prof.mood].filter(Boolean).join(' · ')}` : ''}
${lib.notes[p.id] ? `Meine Regel (hat Vorrang): ${lib.notes[p.id]}\n` : ''}Beispiele, die schon drin sind: ${tr.filter((_, i) => i % step === 0).slice(0, 25).map(line).join('; ') || '(keine)'}
Welche der Kandidaten passen am besten hinein? Wähle höchstens ${FITS}, beste zuerst, jeweils mit einem kurzen deutschen Satz. Lieber weniger als Unpassendes.
Format: {"picks":[{"i":0,"reason":"…"}]}

Kandidaten (aus: Playlist, in der er heute liegt):
${top.map((e, i) => `${i}: ${line(e.t)} [aus: ${e.from.slice(0, 2).join(', ')}]`).join('\n')}` }),
      new Promise<null>(r => setTimeout(() => r(null), 20_000))])
    if (!res) return local(FITS)
    const seen = new Set<number>()
    const out = (res.data.picks ?? []).filter(x => Number.isInteger(x.i) && top[x.i] && !seen.has(x.i) && seen.add(x.i))
      .slice(0, FITS).map(x => ({ track: top[x.i].t, from: top[x.i].from[0], reason: String(x.reason ?? '') }))
    return out.length ? out : local(FITS)
  } catch { return local(FITS) }   // KI weg: lieber Punkte als nichts
}

/** Songs, die schon in einer Main-Playlist liegen (genau diese Version) – gibt es keine Main-Playlists, in irgendeiner Nicht-Quell-Playlist. */
async function placedIds(org: Org, except?: string, mainOnly = false) {
  const d = await db, pls = await d.getAll('tracks')
  const hasMain = pls.some(pt => org.cat[pt.id] === 'main')
  const ids = new Set<string>()
  if (mainOnly && !hasMain) return ids   // ohne markierte Main-Playlists gibt es kein „schon einsortiert“
  for (const pt of pls) if (pt.id !== except && (hasMain ? org.cat[pt.id] === 'main' : org.cat[pt.id] !== 'source')) for (const t of pt.tracks) ids.add(t.id)
  return ids
}
/** Songs der Quell-Playlist, die noch in keiner Main-Playlist liegen = noch einzusortieren (auch wenn sie in der Quelle vergessen wurden). */
async function unsortedOf(p: Playlist, org: Org) {
  const sorted = await placedIds(org, p.id)
  const all = ((await (await db).get('tracks', p.id))?.tracks ?? [])
  return { all, todo: all.filter(t => !sorted.has(t.id)) }
}
export async function progress(p: Playlist) {
  const { all, todo } = await unsortedOf(p, await getOrg())
  return { sorted: all.length - todo.length, total: all.length }
}

export interface Plan { track: Track; to: { playlist: Playlist; reason: string }[] }

/** Songs → je die 3 besten anderen Playlists. Keine KI.
    Quell-Playlist: der Reihe nach je 25 noch nicht einsortierte Songs (ab `from`), alle bekommen Vorschläge. Sonst: die 25 Songs, die hier am schlechtesten passen.
    Ziele: sind Main-Playlists markiert, nur diese; sonst alle außer Quell-Playlists. */
export async function sortPlan(p: Playlist, onProgress?: (done: number, all: number) => void, from = 0): Promise<{ plan: Plan[]; more: boolean }> {
  const lib = await loadLibrary(), org = await getOrg()
  const source = org.cat[p.id] === 'source'
  const hasMain = lib.all.some(x => org.cat[x.id] === 'main')
  const okTarget = (id: string) => id !== p.id && (hasMain ? org.cat[id] === 'main' : org.cat[id] !== 'source')
  const { all, todo } = await unsortedOf(p, org)   // Quelle: nur, was noch in keiner anderen Playlist liegt
  const placed = source || org.cat[p.id] === 'main' ? null : await placedIds(org, p.id, true)   // Sonstiges: was schon in einer Main-Playlist liegt, ist erledigt
  const songs = source ? todo.slice(from, from + PLAN) : all.filter(t => !placed?.has(t.id)).slice(0, MAX_SCAN)   // shortcut: bei normalen Playlists nur die ersten 600 Songs
  const byId = new Map(lib.all.map(x => [x.id, x]))
  const found: { plan: Plan; pos: number }[] = []
  for (const [n, t] of songs.entries()) {
    if (n % 10 === 0) { onProgress?.(n, songs.length); await tick() }
    // test: Song zählt in seiner eigenen Playlist nicht mit, dafür kommt sie in die Rangfolge – so sieht man, auf welchem Platz sie liegt
    const r = await suggest(t, { test: true, local: true, lib }), rank = rankWithout(r.ranking ?? [], undefined, lib.weights)
    const to = r.suggestions.filter(s => okTarget(s.playlist.id))
    for (const id of rank) if (to.length < 3 && okTarget(id) && byId.has(id) && !to.some(s => s.playlist.id === id)) to.push({ playlist: byId.get(id)!, reason: 'Allgemein passend.' })
    found.push({ pos: rank.indexOf(p.id), plan: { track: t, to: to.slice(0, 3) } })
  }
  onProgress?.(songs.length, songs.length)
  const plan = source ? found.map(f => f.plan) : found.sort((a, b) => b.pos - a.pos).slice(0, PLAN).map(f => f.plan)
  return { plan, more: source && from + PLAN < todo.length }
}
