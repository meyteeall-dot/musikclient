import { useEffect, useState } from 'react'
import type { Playlist, Track } from '../data/db'
import { findFits, progress, sortPlan, type Found, type Plan } from '../features/fit'
import { health } from '../features/health'
import { DAILY_GOAL, getDaily, getOrg } from '../features/organize'
import { choose } from '../features/suggest'
import { CoverRow } from './Cover'
import { Bar, Icon } from './Kit'
import { PickPlaylist } from './PickPlaylist'
import { endPreview, Preview } from './Preview'
import { showUndo } from './Undo'

type Health = Awaited<ReturnType<typeof health>>
const pct = (x: number) => `${Math.round(x * 100)} %`

/** „Passende Songs finden“, „Sortiervorschläge“ (mit Mehrfachauswahl, Verschieben aus Quell-Playlists, Rückgängig) und Playlist-Gesundheit. */
export function Fits({ p, hasTracks, own, onError, onChanged }: { p: Playlist; hasTracks: boolean; own: boolean; onError: (m: string) => void; onChanged: () => void }) {
  const [fits, setFits] = useState<Found[] | 'busy' | null>(null)
  const [plan, setPlan] = useState<Plan[] | 'busy' | null>(null)
  const [more, setMore] = useState(false)
  const [from, setFrom] = useState(0)
  const [prog, setProg] = useState('')
  const [done, setDone] = useState(new Set<string>())   // „Song>Playlist“, schon hinzugefügt
  const [sel, setSel] = useState(new Set<string>())      // angehakte Songs der Sortiervorschläge
  const [cat, setCat] = useState<string | undefined>()
  const [move, setMove] = useState(true)                 // aus der Quell-Playlist entfernen
  const [stat, setStat] = useState<{ sorted: number; total: number; today: number } | null>(null)
  const [hl, setHl] = useState<Health | null>(null)
  const [gone, setGone] = useState(new Set<string>())   // erledigte Songs erst ausblenden lassen, dann aus der Liste nehmen
  const [pickFor, setPickFor] = useState<Track | null>(null)   // Song, für den eine eigene Playlist gewählt wird
  const source = cat === 'source'
  const moving = source && own && move
  const refresh = () => { if (source) Promise.all([progress(p), getDaily()]).then(([a, today]) => setStat({ ...a, today })) }
  useEffect(() => { getOrg().then(o => setCat(o.cat[p.id])); health(p).then(setHl) }, [p.id])
  useEffect(refresh, [source, p.id])
  useEffect(() => { const t = setTimeout(() => setGone(new Set([...done].map(k => k.split('>')[0]))), 420); return () => clearTimeout(t) }, [done])
  const err = (e: unknown) => onError((e as Error).message)
  const key = (t: Track, to: Playlist) => t.id + '>' + to.id

  /** Hinzufügen (bei Quell-Playlists optional verschieben) und 10 s lang „Rückgängig“ anbieten. */
  const add = async (t: Track, to: Playlist, quiet = false) => {
    try {
      const undo = await choose(t, to, [], moving ? p : undefined)
      endPreview(t.uri)
      setDone(d => new Set(d).add(key(t, to))); onChanged(); refresh()
      if (!quiet) showUndo(`„${t.name}“ → ${to.name}`, async () => { await undo(); setDone(d => { const n = new Set(d); n.delete(key(t, to)); return n }); onChanged(); refresh() })
    } catch (e) { err(e) }
  }
  const addSelected = async () => {   // jeder angehakte Song in seine beste Playlist, nacheinander (Spotify-Limit)
    for (const x of plan as Plan[]) if (sel.has(x.track.id) && x.to[0] && !done.has(key(x.track, x.to[0].playlist))) await add(x.track, x.to[0].playlist, true)
    setSel(new Set())
  }
  const run = (f: number) => { setPlan('busy'); setProg(''); setFrom(f); setSel(new Set()); sortPlan(p, (n, all) => setProg(`${n} von ${all}`), f).then(r => { setPlan(r.plan); setMore(r.more) }, e => { setPlan(null); err(e) }) }
  const toggle = (id: string) => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })

  return <>
    {((hl && hl.n > 0) || stat) && <section className="panel glass state">
      {stat && <Bar label="Einsortiert" n={stat.sorted} of={stat.total} note={`noch ${stat.total - stat.sorted} offen`} />}
      {stat && <Bar label="Heute" n={stat.today} of={DAILY_GOAL} note={stat.today >= DAILY_GOAL ? 'Tagesziel erreicht' : undefined} />}
      {hl && hl.n > 0 && <Bar label="Songs mit Steckbrief" n={hl.tagged} of={hl.n}
        note={[hl.genre && `Hauptgenre „${hl.genre.name}“ ${pct(hl.genre.share)}`, hl.lang && `${pct(hl.lang.share)} ${hl.lang.name}`, hl.last && `zuletzt ergänzt ${new Date(hl.last).toLocaleDateString('de-DE')}`].filter(Boolean).join(' · ')} />}
    </section>}
    <div className="actions center">
      {own && !source && <button className="pill glass" disabled={fits === 'busy'} onClick={() => { setFits('busy'); findFits(p).then(setFits, e => { setFits(null); err(e) }) }}>
        {fits === 'busy' ? 'Suche …' : 'Passende Songs finden'}</button>}
      {hasTracks && <button className="pill glass hot" disabled={plan === 'busy'} onClick={() => run(0)}>
        {plan === 'busy' ? `Prüfe ${prog} …` : source ? `Heute ${DAILY_GOAL} einsortieren` : 'Sortiervorschläge'}</button>}
    </div>
    {source && own && <label className="check"><input type="checkbox" checked={move} onChange={e => setMove(e.target.checked)} /> Beim Hinzufügen aus dieser Playlist entfernen</label>}
    {Array.isArray(fits) && <section className="panel glass">
      <h2>Passende Songs</h2>
      {!fits.length && <p className="cap left">Nichts Passendes in deinen anderen Playlists gefunden.</p>}
      {fits.map(f => <div key={f.track.id} className="outlier">
        <b>{f.track.artists[0]} – {f.track.name}</b><small>aus „{f.from}“ · {f.reason}</small>
        <Preview uri={f.track.uri} onError={onError} />
        <button className="pill glass hot" disabled={done.has(key(f.track, p))} onClick={() => add(f.track, p)}>
          {done.has(key(f.track, p)) ? 'Hinzugefügt ✓' : 'Hinzufügen'}</button>
      </div>)}
    </section>}
    {pickFor && <PickPlaylist title={`„${pickFor.name}“ in welche Playlist?`} onPick={to => { add(pickFor, to); setPickFor(null) }} onClose={() => setPickFor(null)} />}
    {Array.isArray(plan) && (() => {
      const isDone = (id: string) => [...done].some(k => k.startsWith(id + '>'))
      const open = plan.filter(x => !isDone(x.track.id))   // erledigte verschwinden, „Rückgängig“ bringt sie zurück
      return <>
      <section className="panel glass">
        <h2>Sortiervorschläge</h2>
        {!open.length && <p className="cap left">{plan.length ? 'Dieser Durchgang ist erledigt.' : source ? 'Alles einsortiert – hier ist nichts mehr offen.' : 'Keine Songs zum Sortieren.'}</p>}
        {!!open.length && <p className="cap left">{source ? `Noch offene Songs dieser Quell-Playlist (${open.length} von ${plan.length})` : 'Die Songs, die hier am wenigsten passen'}, mit je bis zu 3 anderen Playlists.{source ? '' : ' Aus dieser Playlist entfernen geht weiterhin in Spotify.'}</p>}
        {!!open.length && <div className="actions grid">
          <button className="pill glass mini" onClick={() => setSel(sel.size ? new Set() : new Set(open.filter(x => x.to[0]).map(x => x.track.id)))}>{sel.size ? 'Auswahl aufheben' : 'Alle anhaken'}</button>
          <button className="pill glass mini hot" disabled={!sel.size} onClick={addSelected}>{sel.size ? `${sel.size} in beste Playlist` : 'In beste Playlist'}</button>
        </div>}
      </section>
      <div className="cards">{plan.filter(x => !(isDone(x.track.id) && gone.has(x.track.id))).map(x => { const out = isDone(x.track.id) || undefined
        return <div key={x.track.id} className={'slot' + (out ? ' out' : '')} inert={out}><section className="panel glass song" data-out={out}>
          <label className="check big"><input type="checkbox" checked={sel.has(x.track.id)} onChange={() => toggle(x.track.id)} /><span className="meta"><b>{x.track.name}</b><small>{x.track.artists.join(', ')}</small></span></label>
          <Preview uri={x.track.uri} onError={onError} />
          {x.to.map((t, i) => <CoverRow key={t.playlist.id} image={t.playlist.image} title={t.playlist.name} accent={!i} onClick={() => add(x.track, t.playlist)}
            sub={t.reason} extra={!i && <span className="tag best">Beste Wahl</span>} />)}
          <button className="pill glass mini" onClick={() => setPickFor(x.track)}>Andere Playlist …</button>
        </section></div> })}</div>
      {more && <div className="actions center"><button className="pill glass hot" onClick={() => run(open.length)}>Nächste 25<Icon n="next" /></button></div>}
    </>})()}
  </>
}
