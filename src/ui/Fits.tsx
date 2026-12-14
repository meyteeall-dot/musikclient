import { useEffect, useState } from 'react'
import type { Playlist, Track } from '../data/db'
import { getOrg } from '../features/organize'
import { findFits, sortPlan, type Found, type Plan } from '../features/fit'
import { Preview } from './Preview'
import { choose } from '../features/suggest'

/** „Passende Songs finden“ und „Sortiervorschläge“ einer Playlist: Knöpfe plus Ergebnislisten. */
export function Fits({ p, hasTracks, own, onError, onChanged }: { p: Playlist; hasTracks: boolean; own: boolean; onError: (m: string) => void; onChanged: () => void }) {
  const [fits, setFits] = useState<Found[] | 'busy' | null>(null)
  const [plan, setPlan] = useState<Plan[] | 'busy' | null>(null)
  const [more, setMore] = useState(false)
  const [from, setFrom] = useState(0)
  const [prog, setProg] = useState('')
  const [done, setDone] = useState(new Set<string>())   // „Song→Playlist“, schon hinzugefügt
  const [cat, setCat] = useState<string | undefined>()
  useEffect(() => { getOrg().then(o => setCat(o.cat[p.id])) }, [p.id])
  const err = (e: unknown) => onError((e as Error).message)
  const add = (t: Track, to: Playlist) => choose(t, to, []).then(() => { setDone(d => new Set(d).add(t.id + '>' + to.id)); onChanged() }, err)
  const run = (f: number) => { setPlan('busy'); setProg(''); setFrom(f); sortPlan(p, (n, all) => setProg(`${n} von ${all}`), f).then(r => { setPlan(r.plan); setMore(r.more) }, e => { setPlan(null); err(e) }) }
  return <>
    <div className="actions center">
      {own && cat !== 'source' && <button className="pill glass" disabled={fits === 'busy'} onClick={() => { setFits('busy'); findFits(p).then(setFits, e => { setFits(null); err(e) }) }}>
        {fits === 'busy' ? 'Suche …' : 'Passende Songs finden'}</button>}
      {hasTracks && <button className="pill glass" disabled={plan === 'busy'}
        onClick={() => run(0)}>
        {plan === 'busy' ? `Prüfe ${prog} …` : 'Sortiervorschläge'}</button>}
    </div>
    {Array.isArray(fits) && <section className="panel glass">
      <h2>Passende Songs</h2>
      {!fits.length && <p className="cap left">Nichts Passendes in deinen anderen Playlists gefunden.</p>}
      {fits.map(f => <div key={f.track.id} className="outlier">
        <b>{f.track.artists[0]} – {f.track.name}</b><small>aus „{f.from}“ · {f.reason}</small>
        <Preview uri={f.track.uri} onError={onError} />
        <button className="pill glass" disabled={done.has(f.track.id + '>' + p.id)} onClick={() => add(f.track, p)}>
          {done.has(f.track.id + '>' + p.id) ? 'Hinzugefügt ✓' : 'Hinzufügen'}</button>
      </div>)}
    </section>}
    {Array.isArray(plan) && <section className="panel glass">
      <h2>Sortiervorschläge</h2>
      {!plan.length && <p className="cap left">Keine Songs zum Sortieren.</p>}
      {!!plan.length && <p className="cap left">{from || more ? `Songs ${from + 1}–${from + plan.length} dieser Quell-Playlist` : 'Die Songs, die hier am wenigsten passen'}, mit je bis zu 3 anderen Playlists.</p>}
      {plan.map(x => <div key={x.track.id} className="outlier">
        <b>{x.track.artists[0]} – {x.track.name}</b>
        <Preview uri={x.track.uri} onError={onError} />
        {x.to.map(t => <div key={t.playlist.id}><small>{t.reason}</small>
          <button className="pill glass" disabled={done.has(x.track.id + '>' + t.playlist.id)} onClick={() => add(x.track, t.playlist)}>
            {done.has(x.track.id + '>' + t.playlist.id) ? `In „${t.playlist.name}“ ✓` : `→ ${t.playlist.name}`}</button></div>)}
      </div>)}
      {more && <button className="pill glass hot" onClick={() => run(from + 25)}>Nächste 25</button>}
      {!!plan.length && <p className="cap left">Aus dieser Playlist entfernen geht weiterhin in Spotify.</p>}
    </section>}
  </>
}
