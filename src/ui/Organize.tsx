import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Playlist, Profile } from '../data/db'
import { progress } from '../features/fit'
import { addFolder, CATS, deleteFolder, flatFolders, getOrg, moveTo, pathOf, renameFolder, saveOrg, setCat, type Cat, type Org } from '../features/organize'
import { CoverRow } from './Cover'
import { ask, Back, count, Icon, Seg } from './Kit'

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
  const newFolder = async () => { const n = await ask('Name des neuen Ordners', { value: '', ok: 'Anlegen' }); return n ? addFolder(org, n, dir) : null }
  const ids = [...(pick ?? [])]
  const toggle = (id: string) => setPick(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })

  const folderOf = (id: string) => org.folders.some(f => f.id === org.at[id]) ? org.at[id] : undefined   // verwaiste Zuordnung = Hauptebene
  const shown = items.filter(p => filter === 'all' ? folderOf(p.id) === dir : filter === 'none' ? !org.cat[p.id] && !folderOf(p.id) : org.cat[p.id] === filter)
    .sort((a, b) => +excluded.has(a.id) + +noLearn.has(a.id) - +excluded.has(b.id) - +noLearn.has(b.id))   // abgewählte ans Ende
  const subs = filter === 'all' ? org.folders.filter(f => f.parent === dir).sort((a, b) => a.name.localeCompare(b.name, 'de')) : []
  const inside = (id: string): number => items.filter(p => org.at[p.id] === id).length + org.folders.filter(f => f.parent === id).reduce((n, f) => n + inside(f.id), 0)
  const path = pathOf(org, dir)

  const up = path.at(-2)?.id
  return <ul className="list">
    {dir && <Back label={path.at(-2)?.name ?? 'Playlists'} onClick={() => setDir(up)} />}
    <li className="actions grid wide">
      <button className="pill glass" onClick={onManage}>Verwalten</button>
      <button className={'pill glass' + (pick ? ' hot' : '')} aria-pressed={!!pick} onClick={() => { setPick(pick ? null : new Set()); setDone('') }}>{pick ? 'Fertig' : 'Auswählen'}</button>
    </li>
    <li className="wide"><Seg label="Kategorie" options={FILTERS} value={filter} onChange={k => { setFilter(k); setDir(undefined) }} /></li>
    {filter === 'all' && <li className="actions crumb wide">
      <b>{path.length ? path.map(f => f.name).join(' › ') : 'Hauptebene'}</b>
      <button className="pill glass mini" onClick={() => newFolder().then(o => o && change(o))}><Icon n="plus" />{dir ? 'Unterordner' : 'Ordner'}</button>
      {dir && <button className="pill glass mini" onClick={async () => { const n = await ask('Neuer Name', { value: path.at(-1)!.name, ok: 'Umbenennen' }); if (n) change(renameFolder(org, dir, n)) }}>Umbenennen</button>}
      {dir && <button className="pill glass mini danger" onClick={async () => { if (await ask(`Ordner „${path.at(-1)!.name}“ löschen? Inhalt rückt eine Ebene nach oben.`, { ok: 'Löschen', danger: true }) !== null) { change(deleteFolder(org, dir)); setDir(up) } }}>Löschen</button>}
    </li>}
    {subs.map(f => <li key={f.id}><CoverRow folder title={f.name} sub={count(inside(f.id), 'Playlist')} onClick={() => setDir(f.id)} /></li>)}
    {shown.map(p => {
      const pr = profiles.get(p.id), c = org.cat[p.id]
      const sub = [count(p.total, 'Song'), !p.ownedByMe && p.owner, c === 'source' && prog[p.id], filter !== 'all' && folderOf(p.id) && pathOf(org, folderOf(p.id)).map(f => f.name).join(' › '), excluded.has(p.id) && 'nicht vorschlagen', noLearn.has(p.id) && 'kein Vorbild', p.tracksBlocked ? 'Tracks gesperrt' : !p.tracksSnapshot && 'wird noch eingelesen'].filter(Boolean).join(' · ')
      return <li key={p.id}><CoverRow image={p.image} title={p.name} onClick={() => pick ? toggle(p.id) : onOpen(p.id)} accent={excluded.has(p.id) || noLearn.has(p.id)} selected={pick ? pick.has(p.id) : undefined}
        sub={<>{c && <span className={'tag ' + c}>{CATS[c]}</span>}{sub}</>}
        extra={pr && <small className="prof">{[pr.genres.slice(0, 2).join(', '), pr.era, pr.mood].filter(Boolean).join(' · ')}</small>} /></li>
    })}
    {!shown.length && !subs.length && <li className="cap">Hier ist nichts.</li>}
    {pick && createPortal(<section className="bulk panel glass" aria-label="Auswahl">
      <div className="head"><b role="status">{ids.length ? `${ids.length} ausgewählt` : done || 'Playlists oben antippen'}</b>
        <button className="pill glass mini" onClick={() => setPick(new Set(shown.map(p => p.id)))}>Alle hier</button></div>
      <Seg<Cat | 'none'> label="Kategorie setzen" value={undefined} disabled={!ids.length} options={[...(Object.keys(CATS) as Cat[]).map(c => [c, CATS[c]] as [Cat, string]), ['none', 'Ohne']]}
        onChange={c => { change(setCat(org, ids, c === 'none' ? undefined : c)); setDone(`${count(ids.length, 'Playlist')}: ${c === 'none' ? 'ohne Kategorie' : CATS[c]}`); setPick(new Set()) }} />
      <div className="actions line">
        <select className="field" aria-label="Ordner" value={target} onChange={async e => {
          if (e.target.value !== '+') return setTarget(e.target.value)
          const o = await newFolder(); if (o) { change(o); setTarget(o.folders.at(-1)!.id) }   // gleich als Ziel wählen
        }}>
          <option value="">Hauptebene</option>
          <option value="+">Neuer Ordner …</option>
          {flatFolders(org).map(({ f, depth }) => <option key={f.id} value={f.id}>{'— '.repeat(depth)}{f.name}</option>)}
        </select>
        <button className="pill glass hot" disabled={!ids.length} onClick={() => { change(moveTo(org, ids, target || undefined)); setDone(`${count(ids.length, 'Playlist')} ${target ? `in „${org.folders.find(f => f.id === target)?.name}“` : 'auf der Hauptebene'}`); setPick(new Set()) }}>Ablegen</button>
      </div>
    </section>, document.getElementById('dock-slot')!)}
  </ul>
}
