/* Playlist-Gesundheit: wie einheitlich ist sie (Steckbriefe), wie vollständig sind die Steckbriefe, wann wurde zuletzt etwas gelegt. Lokal, ohne KI. */
import { db, type Playlist } from '../data/db'
import { getStyles } from './style'

export async function health(p: Playlist) {
  const d = await db, styles = await getStyles()
  const tracks = (await d.get('tracks', p.id))?.tracks ?? []
  const tagged = tracks.map(t => styles.get(t.id)).filter(s => s && (s.g.length || s.l)) as NonNullable<ReturnType<typeof styles.get>>[]
  const top = (xs: string[]) => { const c = new Map<string, number>(); for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1); return [...c].sort((a, b) => b[1] - a[1])[0] }
  const g = top(tagged.flatMap(s => [...new Set(s.g)])), l = top(tagged.map(s => s.l).filter(Boolean))
  const last = Math.max(0, ...(await d.getAll('choices')).filter(c => c.playlistId === p.id && !c.rejected).map(c => c.at))
  return {
    n: tracks.length, tagged: tagged.length,
    genre: g && { name: g[0], share: g[1] / tagged.length }, lang: l && { name: l[0], share: l[1] / tagged.length },
    last: last || undefined,
  }
}
