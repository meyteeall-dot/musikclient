import { useEffect, useState } from 'react'
import { choose, reject, suggest, type SuggestResult } from '../features/suggest'
import { searchTracks, type SearchHit } from '../spotify/api'
import { play } from '../spotify/player'
import { Cover, CoverRow } from './Cover'
import { Back, Icon } from './Kit'
import type { Playlist } from '../data/db'
import { PickPlaylist } from './PickPlaylist'
import { Preview } from './Preview'
import { showUndo } from './Undo'

/** Song suchen → 3 Playlist-Vorschläge mit Begründung → Hinzufügen. */
export function Search({ onError, onAdded }: { onError: (m: string) => void; onAdded: () => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [song, setSong] = useState<SearchHit | null>(null)

  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return }
    const id = setTimeout(() => searchTracks(q.trim()).then(setHits, e => onError(e.message)), 600)
    return () => clearTimeout(id)
  }, [q])

  if (song) return <SongSuggest song={song} back="Zurück zur Suche" onBack={() => setSong(null)} onError={onError} onAdded={onAdded} />

  return <div className="panels">
    <input className="field" type="search" enterKeyHint="search" placeholder="Song oder Künstler suchen"
      value={q} onChange={e => setQ(e.target.value)} autoCorrect="off" spellCheck={false} />
    <ul className="list">
      {hits.map(h => <li key={h.id}><CoverRow image={h.image} title={h.name} onClick={() => setSong(h)}
        sub={`${h.artists.join(', ')}${h.year ? ` · ${h.year}` : ''}`} /></li>)}
    </ul>
  </div>
}

function Sugg(p: { image?: string; name: string; reason: string; votes?: string; state?: 'busy' | 'done'; onAdd: () => void; onNever: () => void }) {
  return <section className="panel glass sugg">
    <div className="sugg-head"><Cover url={p.image} /><b>{p.name}</b>
      {!p.state && <button className="never" aria-label="Passt auf keinen Fall" title="Passt auf keinen Fall" onClick={p.onNever}><Icon n="x" /></button>}</div>
    <p>{p.reason}</p>
    {p.votes && <small className="votes">{p.votes}</small>}
    <button className={'pill glass' + (p.state ? '' : ' hot')} disabled={!!p.state} onClick={p.onAdd}>
      {!p.state && <Icon n="plus" />}{p.state === 'done' ? 'Hinzugefügt ✓' : p.state ? 'Füge hinzu …' : 'Hinzufügen'}
    </button>
  </section>
}

/** Ein Song → 3 Playlist-Vorschläge mit Begründung → Hinzufügen oder „auf keinen Fall“. Genutzt von Suche und Inbox. */
export function SongSuggest({ song, back, onBack, onError, onAdded }: { song: SearchHit; back: string; onBack: () => void; onError: (m: string) => void; onAdded: () => void }) {
  const [res, setRes] = useState<SuggestResult | null>(null)
  const [added, setAdded] = useState<Record<string, 'busy' | 'done'>>({})
  const [picking, setPicking] = useState(false)   // „Doch eine andere Playlist“
  const [own, setOwn] = useState<Playlist[]>([])     // selbst gewählte, schon hinzugefügte
  useEffect(() => { suggest(song).then(setRes, e => { onError((e as Error).message); onBack() }) }, [song.id])
  useEffect(() => { // eigene Ansicht im selben Scrollbereich: beim Öffnen und Schließen nach oben
    dispatchEvent(new Event('glass-scroll-top'))
    return () => { dispatchEvent(new Event('glass-scroll-top')) }
  }, [])

  const add = async (i: number) => {
    const s = res!.suggestions[i]
    setAdded(a => ({ ...a, [s.playlist.id]: 'busy' }))
    try {
      const undo = await choose(song, s.playlist, res!.suggestions.map(x => x.playlist.id))
      setAdded(a => ({ ...a, [s.playlist.id]: 'done' })); onAdded()
      showUndo(`„${song.name}“ → ${s.playlist.name}`, async () => { await undo(); setAdded(a => { const { [s.playlist.id]: _, ...r } = a; return r }); onAdded() })
    } catch (e) { setAdded(a => { const { [s.playlist.id]: _, ...r } = a; return r }); onError((e as Error).message) }
  }
  const addOwn = async (pl: Playlist) => {   // selbst gewählte Playlist: wie ein Vorschlag, aber ohne Begründung
    setPicking(false)
    try {
      const undo = await choose(song, pl, res?.suggestions.map(x => x.playlist.id) ?? [])
      setOwn(o => [...o, pl]); onAdded()
      showUndo(`„${song.name}“ → ${pl.name}`, async () => { await undo(); setOwn(o => o.filter(x => x.id !== pl.id)); onAdded() })
    } catch (e) { onError((e as Error).message) }
  }
  const no = async (i: number) => {   // „auf keinen Fall": merken und Karte entfernen
    const s = res!.suggestions[i]
    try { await reject(song, s.playlist); setRes(r => r && { ...r, suggestions: r.suggestions.filter(x => x !== s) }) }
    catch (e) { onError((e as Error).message) }
  }

  return <div className="panels">
    <Back label={back} onClick={onBack} />
    <CoverRow image={song.image} title={song.name} sub={`${song.artists.join(', ')}${song.year ? ` · ${song.year}` : ''}`} />
    <div className="actions center"><button className="pill glass" onClick={() => play({ uris: [song.uri] }).catch(e => onError(e.message))}><Icon n="play" />Abspielen</button> <Preview uri={song.uri} onError={onError} /></div>
    {!res && <p className="cap">Mehrere KIs stimmen ab … (höchstens 20 Sekunden)</p>}
    {res?.suggestions.map((s, i) => <Sugg key={s.playlist.id} image={s.playlist.image} name={s.playlist.name} reason={s.reason} votes={s.votes}
      state={added[s.playlist.id]} onAdd={() => add(i)} onNever={() => no(i)} />)}
    {own.map(pl => <p key={pl.id} className="cap">Zusätzlich hinzugefügt: {pl.name} ✓</p>)}
    {picking ? <PickPlaylist title="Eigene Playlist wählen" onPick={addOwn} onClose={() => setPicking(false)} />
      : <div className="actions center"><button className="pill glass" onClick={() => setPicking(true)}>Andere Playlist wählen</button></div>}
    {res && !res.suggestions.length && <p className="cap">Keine eigene Playlist gefunden, in die der Song noch passt.</p>}
    {res?.contains.length ? <p className="cap">Schon drin in: {res.contains.map(p => p.name).join(', ')}</p> : null}
    {res && <p className="cap">Vorschläge von: {res.provider}</p>}
  </div>

}
