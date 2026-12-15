import { useEffect, useState } from 'react'
import type { Playlist, Profile } from '../data/db'
import { progress } from '../features/fit'
import { addFolder, CATS, deleteFolder, flatFolders, getOrg, moveTo, pathOf, renameFolder, saveOrg, setCat, type Cat, type Org } from '../features/organize'
import { CoverRow } from './Cover'

type Filter = 'all' | Cat | 'none'
const FILTERS: [Filter, string][] = [['all', 'Alle'], ['main', 'Main'], ['source', 'Quellen'], ['other', 'Sonstiges'], ['none', 'Ohne']]

/** Playlist-Liste mit Kategorien (Main / Quelle / Sonstiges), Ordnern und Unterordnern; „Auswählen“ für mehrere auf einmal. */
export function Playlists({ items, profiles, excluded, noLearn, onOpen, onManage }: { items: Playlist[]; profiles: Map<string, Profile>; excluded: Set<string>; noLearn: Set<string>; onOpen: (id: string) => void; onManage: () => void }) {
  const [org, setOrg] = useState<Org | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [dir, setDir] = useState<string | undefined>()   // geöffneter Ordner (nur bei „Alle“)
  const [pick, setPick] = useState<Set<string> | null>(null)   // null = nicht im Auswahlmodus
  const [target, setTarget] = useState('')
  const [done, setDone] = useState('')   // Rückmeldung nach „In Ordner legen“
  useEffect(() => { getOrg().then(setOrg) }, [])
  const [prog, setProg] = useState<Record<string, string>>({})   // Quell-Playlist → „x von y einsortiert“
  useEffect(() => {
    if (!org) return
    for (const p of items) if (org.cat[p.id] === 'source') progress(p).then(r => setProg(o => ({ ...o, [p.id]: `${r.total - r.sorted} offen` })))
  }, [org, items])
  if (!org) return null
  const change = (o: Org) => { setOrg(o); saveOrg(o) }
  const ask = (q: string, v = '') => (window.prompt(q, v) ?? '').trim()
  const ids = [...(pick ?? [])]
  const toggle = (id: string) => setPick(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })

  const folderOf = (id: string) => org.folders.some(f => f.id === org.at[id]) ? org.at[id] : undefined   // verwaiste Zuordnung = Hauptebene
  const shown = items.filter(p => filter === 'all' ? folderOf(p.id) === dir : filter === 'none' ? !org.cat[p.id] && !folderOf(p.id) : org.cat[p.id] === filter)
    .sort((a, b) => +excluded.has(a.id) + +noLearn.has(a.id) - +excluded.has(b.id) - +noLearn.has(b.id))   // abgewählte ans Ende
  const subs = filter === 'all' ? org.folders.filter(f => f.parent === dir).sort((a, b) => a.name.localeCompare(b.name, 'de')) : []
  const inside = (id: string): number => items.filter(p => org.at[p.id] === id).length + org.folders.filter(f => f.parent === id).reduce((n, f) => n + inside(f.id), 0)
  const path = pathOf(org, dir)

  return <ul className="list">
    <li className="actions center">
      <button className="pill glass" onClick={onManage}>Playlists verwalten</button>
      <button className={'pill glass' + (pick ? ' hot' : '')} aria-pressed={!!pick} onClick={() => setPick(pick ? null : new Set())}>{pick ? 'Fertig' : 'Auswählen'}</button>
    </li>
    <li className="actions center">{FILTERS.map(([k, l]) => <button key={k} className={'pill glass mini' + (filter === k ? ' hot' : '')} aria-pressed={filter === k}
      onClick={() => { setFilter(k); setDir(undefined) }}>{l}</button>)}</li>
    {filter === 'all' && <li className="actions center">
      {dir && <button className="pill glass mini" onClick={() => setDir(path.at(-2)?.id)}>↑ Zurück</button>}
      <small className="cap">{path.length ? path.map(f => f.name).join(' › ') : 'Hauptebene'}</small>
      <button className="pill glass mini" onClick={() => { const n = ask('Name des neuen Ordners'); if (n) change(addFolder(org, n, dir)) }}>{dir ? '+ Unterordner' : '+ Ordner'}</button>
      {dir && <button className="pill glass mini" onClick={() => { const n = ask('Neuer Name', path.at(-1)!.name); if (n) change(renameFolder(org, dir, n)) }}>Umbenennen</button>}
      {dir && <button className="pill glass mini" onClick={() => { if (confirm(`Ordner „${path.at(-1)!.name}“ löschen? Inhalt rückt eine Ebene nach oben.`)) { const up = path.at(-2)?.id; change(deleteFolder(org, dir)); setDir(up) } }}>Löschen</button>}
    </li>}
    {subs.map(f => <li key={f.id}><CoverRow title={`📁 ${f.name}`} sub={`${inside(f.id)} Playlists`} onClick={() => setDir(f.id)} /></li>)}
    {shown.map(p => {
      const pr = profiles.get(p.id), c = org.cat[p.id], sel = pick?.has(p.id)
      return <li key={p.id}><CoverRow image={p.image} title={`${sel ? '✓ ' : ''}${p.name}`} onClick={() => pick ? toggle(p.id) : onOpen(p.id)} accent={sel || excluded.has(p.id) || noLearn.has(p.id)}
        sub={`${p.total} Songs · ${p.ownedByMe ? 'eigene' : p.owner}${c ? ` · ${CATS[c]}` : ''}${c === 'source' && prog[p.id] ? ` · ${prog[p.id]}` : ''}${folderOf(p.id) ? ` · 📁 ${pathOf(org, folderOf(p.id)).map(f => f.name).join(' › ')}` : ''}${excluded.has(p.id) ? ' · nicht vorschlagen' : ''}${noLearn.has(p.id) ? ' · kein Vorbild' : ''}${p.tracksBlocked ? ' · Tracks gesperrt' : p.tracksSnapshot ? '' : ' · wird noch eingelesen'}`}
        extra={pr && <small className="prof">{[pr.genres.slice(0, 2).join(', '), pr.era, pr.mood].filter(Boolean).join(' · ')}</small>} /></li>
    })}
    {!shown.length && !subs.length && <li className="cap">Hier ist nichts.</li>}
    {pick && <li className="panel glass">
      <p className="cap left">{ids.length ? `${ids.length} ausgewählt` : 'Tippe oben auf Playlists, um sie auszuwählen'} · <button className="pill glass mini" onClick={() => setPick(new Set(shown.map(p => p.id)))}>alle hier</button></p>
      <div className="actions">{(Object.keys(CATS) as Cat[]).map(c => <button key={c} className="pill glass" disabled={!ids.length} onClick={() => change(setCat(org, ids, c))}>{CATS[c]}</button>)}
        <button className="pill glass" disabled={!ids.length} onClick={() => change(setCat(org, ids))}>Ohne Kategorie</button></div>
      <div className="actions">
        <select className="field" aria-label="Ordner" value={target} onChange={e => {
          if (e.target.value !== '+') return setTarget(e.target.value)
          const n = ask('Name des neuen Ordners'); if (!n) return
          const o = addFolder(org, n, dir); change(o); setTarget(o.folders.at(-1)!.id)   // gleich als Ziel wählen
        }}>
          <option value="">Hauptebene (kein Ordner)</option>
          <option value="+">+ Neuer Ordner …</option>
          {flatFolders(org).map(({ f, depth }) => <option key={f.id} value={f.id}>{'— '.repeat(depth)}{f.name}</option>)}
        </select>
        <button className="pill glass hot" disabled={!ids.length} onClick={() => { change(moveTo(org, ids, target || undefined)); setDone(`${ids.length} Playlists ${target ? `in „${org.folders.find(f => f.id === target)?.name}“` : 'auf die Hauptebene'} gelegt ✓`); setPick(new Set()) }}>In Ordner legen</button>
      </div>
      {done && <p className="cap left">{done}</p>}
    </li>}
  </ul>
}
