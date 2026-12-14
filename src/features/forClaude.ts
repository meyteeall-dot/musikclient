/* Kompakter Text der Playlists zum Einfügen in einen Chat: nur das, was für Fragen nötig ist (keine IDs, Adressen, Verlauf). */
import { db } from '../data/db'
import { getNotes } from './notes'
import { CATS, getOrg, pathOf } from './organize'

export async function forClaude(): Promise<string> {
  const d = await db, org = await getOrg(), notes = await getNotes()
  const prof = new Map((await d.getAll('profiles')).map(p => [p.id, p]))
  const tracks = new Map((await d.getAll('tracks')).map(t => [t.id, t.tracks]))
  const out = ['Meine Spotify-Playlists (Name [Kategorie · Ordner], Notiz, Profil, Songs als „Künstler – Titel (Jahr)“).']
  for (const p of (await d.getAll('playlists')).sort((a, b) => a.name.localeCompare(b.name, 'de'))) {
    const t = tracks.get(p.id) ?? [], pr = prof.get(p.id), f = pathOf(org, org.at[p.id]).map(x => x.name).join(' › ')
    out.push(`\n## ${p.name} [${[org.cat[p.id] ? CATS[org.cat[p.id]] : '', f].filter(Boolean).join(' · ') || 'ohne Einordnung'}] – ${p.total} Songs`)
    if (notes[p.id]) out.push(`Meine Regel: ${notes[p.id]}`)
    if (pr) out.push(`Profil: ${[pr.genres.join(', '), pr.era, pr.mood, pr.summary].filter(Boolean).join(' · ')}`)
    if (t.length) out.push(t.map(x => `${x.artists[0]} – ${x.name}${x.year ? ` (${x.year})` : ''}`).join('; '))
  }
  return out.join('\n')
}
