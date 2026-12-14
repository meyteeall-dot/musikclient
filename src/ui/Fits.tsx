import { useState } from 'react'
import type { Playlist, Track } from '../data/db'
import { findFits, sortPlan, type Found, type Plan } from '../features/fit'
import { choose } from '../features/suggest'

/** „Passende Songs finden“ und „Sortiervorschläge“ einer Playlist: Knöpfe plus Ergebnislisten. */
export function Fits({ p, hasTracks, own, onError, onChanged }: { p: Playlist; hasTracks: boolean; own: boolean; onError: (m: string) => void; onChanged: () => void }) {
  const [fits, setFits] = useState<Found[] | 'busy' | null>(null)
  const [plan, setPlan] = useState<Plan[] | 'busy' | null>(null)
  const [prog, setProg] = useState('')
  const [done, setDone] = useState(new Set<string>())   // „Song→Playlist“, schon hinzugefügt
  const err = (e: unknown) => onError((e as Error).message)
  const add = (t: Track, to: Playlist) => choose(t, to, []).then(() => { setDone(d => new Set(d).add(t.id + '>' + to.id)); onChanged() }, err)
  return <>
    <div className="actions center">
      {own && <button className="pill glass" disabled={fits === 'busy'} onClick={() => { setFits('busy'); findFits(p).then(setFits, e => { setFits(null); err(e) }) }}>
        {fits === 'busy' ? 'Suche …' : 'Passende Songs finden'}</button>}
      {hasTracks && <button className="pill glass" disabled={plan === 'busy'}
        onClick={() => { setPlan('busy'); setProg(''); sortPlan(p, (n, all) => setProg(`${n} von ${all}`)).then(setPlan, e => { setPlan(null); err(e) }) }}>
        {plan === 'busy' ? `Prüfe ${prog} …` : 'Sortiervorschläge'}</button>}
    </div>
    {Array.isArray(fits) && <section className="panel glass">
      <h2>Passende Songs</h2>
      {!fits.length && <p className="cap left">Nichts Passendes in deinen anderen Playlists gefunden.</p>}
      {fits.map(f => <div key={f.track.id} className="outlier">
        <b>{f.track.artists[0]} – {f.track.name}</b><small>aus „{f.from}“ · {f.reason}</small>
        <button className="pill glass" disabled={done.has(f.track.id + '>' + p.id)} onClick={() => add(f.track, p)}>
          {done.has(f.track.id + '>' + p.id) ? 'Hinzugefügt ✓' : 'Hinzufügen'}</button>
      </div>)}
    </section>}
    {Array.isArray(plan) && <section className="panel glass">
      <h2>Sortiervorschläge</h2>
      {!plan.length && <p className="cap left">Alle geprüften Songs passen hier am besten hin.</p>}
      {plan.map(x => <div key={x.track.id} className="outlier">
        <b>{x.track.artists[0]} – {x.track.name}</b>
        {x.to.map(t => <div key={t.playlist.id}><small>{t.reason}</small>
          <button className="pill glass" disabled={done.has(x.track.id + '>' + t.playlist.id)} onClick={() => add(x.track, t.playlist)}>
            {done.has(x.track.id + '>' + t.playlist.id) ? `In „${t.playlist.name}“ ✓` : `→ ${t.playlist.name}`}</button></div>)}
      </div>)}
      {!!plan.length && <p className="cap left">Aus dieser Playlist entfernen geht weiterhin in Spotify.</p>}
    </section>}
  </>
}
