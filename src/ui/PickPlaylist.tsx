import { useEffect, useState } from 'react'
import { db, type Playlist } from '../data/db'
import { CATS, getOrg, pathOf, type Org } from '../features/organize'
import { CoverRow } from './Cover'
import { count, Icon } from './Kit'

/** Eigene Main-Playlist selbst wählen – mit Ordnerstruktur (Ordner antippen zum Öffnen) und Suchfeld. Sind keine Main-Playlists markiert, alle eigenen. */
export function PickPlaylist({ title, onPick, onClose }: { title: string; onPick: (p: Playlist) => void; onClose: () => void }) {
  const [items, setItems] = useState<Playlist[]>([])
  const [org, setOrg] = useState<Org | null>(null)
  const [dir, setDir] = useState<string | undefined>()
  const [q, setQ] = useState('')
  useEffect(() => {
    Promise.all([db.then(d => d.getAll('playlists')), getOrg()]).then(([a, o]) => {
      const mine = a.filter(p => p.ownedByMe || p.collaborative), main = mine.filter(p => o.cat[p.id] === 'main')
      setItems(main.length ? main : mine); setOrg(o)
    })
  }, [])
  if (!org) return null
  const folderOf = (id: string) => org.folders.some(f => f.id === org.at[id]) ? org.at[id] : undefined
  const path = pathOf(org, dir), byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'de')
  const search = q.trim().toLowerCase()
  const list = search ? items.filter(p => p.name.toLowerCase().includes(search)) : items.filter(p => folderOf(p.id) === dir)
  const has = (id: string): boolean => items.some(p => folderOf(p.id) === id) || org.folders.some(f => f.parent === id && has(f.id))   // nur Ordner mit Auswahl darin
  const subs = search ? [] : org.folders.filter(f => f.parent === dir && has(f.id)).sort(byName)
  return <section className="panel glass">
    <div className="head"><h2>{title}</h2><button className="iconbtn glass" aria-label="Abbrechen" onClick={onClose}><Icon n="x" /></button></div>
    <input className="field" type="search" enterKeyHint="search" placeholder="Playlist suchen" value={q} onChange={e => setQ(e.target.value)} autoCorrect="off" spellCheck={false} />
    {!search && <div className="actions crumb">
      {dir && <button className="pill glass mini" onClick={() => setDir(path.at(-2)?.id)}><Icon n="back" />Zurück</button>}
      <small className="cap">{path.length ? path.map(f => f.name).join(' › ') : 'Hauptebene'}</small>
    </div>}
    <ul className="list">
      {subs.map(f => <li key={f.id}><CoverRow folder title={f.name} onClick={() => setDir(f.id)} /></li>)}
      {[...list].sort(byName).map(p => <li key={p.id}><CoverRow image={p.image} title={p.name} onClick={() => onPick(p)}
        sub={`${count(p.total, 'Song')}${org.cat[p.id] ? ` · ${CATS[org.cat[p.id]]}` : ''}`} /></li>)}
      {!list.length && !subs.length && <li className="cap">Hier ist nichts.</li>}
    </ul>
  </section>
}
