/* Kompakte Fassung der Playlists für einen Chat (Text zum Einfügen oder JSON-Datei): nur das, was für Fragen nötig ist – keine IDs, Adressen, Verlauf. */
import { db } from '../data/db'
import { getNotes } from './notes'
import { CATS, getOrg, pathOf } from './organize'

export async function claudeData() {
  const d = await db, org = await getOrg(), notes = await getNotes()
  const prof = new Map((await d.getAll('profiles')).map(p => [p.id, p]))
  const tracks = new Map((await d.getAll('tracks')).map(t => [t.id, t.tracks]))
  return (await d.getAll('playlists')).sort((a, b) => a.name.localeCompare(b.name, 'de')).map(p => {
    const pr = prof.get(p.id)
    return {
      name: p.name, songs_gesamt: p.total,
      kategorie: org.cat[p.id] ? CATS[org.cat[p.id]] : undefined,
      ordner: pathOf(org, org.at[p.id]).map(x => x.name).join(' › ') || undefined,
      regel: notes[p.id], profil: pr ? [pr.genres.join(', '), pr.era, pr.mood, pr.summary].filter(Boolean).join(' · ') : undefined,
      songs: (tracks.get(p.id) ?? []).map(x => `${x.artists[0]} – ${x.name}${x.year ? ` (${x.year})` : ''}`),
    }
  })
}

export async function forClaude(): Promise<string> {
  const out = ['Meine Spotify-Playlists (Name [Kategorie · Ordner], Notiz, Profil, Songs als „Künstler – Titel (Jahr)“).']
  for (const p of await claudeData()) {
    out.push(`\n## ${p.name} [${[p.kategorie, p.ordner].filter(Boolean).join(' · ') || 'ohne Einordnung'}] – ${p.songs_gesamt} Songs`)
    if (p.regel) out.push(`Meine Regel: ${p.regel}`)
    if (p.profil) out.push(`Profil: ${p.profil}`)
    if (p.songs.length) out.push(p.songs.join('; '))
  }
  return out.join('\n')
}

/** Als JSON-Datei herunterladen. */
export async function claudeFile() {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(await claudeData())], { type: 'application/json' }))
  a.download = `musikclient-fuer-claude-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
