import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { db, kv, type Playlist, type Profile } from '../data/db'
import { syncPlaylists, syncTracks } from '../data/sync'
import { AI_DEFAULTS, AI_PRESETS, hasAi, refreshModels, testAi, type ExtraAi } from '../ai'
import { buildProfiles } from '../features/profiles'
import { getExcluded, getNoLearn, setExcluded, setNoLearn } from '../features/suggest'
import { clearPause, NotLoggedIn, RateLimited } from '../spotify/api'
import { startWebPlayer } from '../spotify/player'
import { accessToken, handleRedirect, login, logout, redirectUri } from '../spotify/auth'
import { glassScroll } from './glass/scroll'
import { claudeFile, forClaude } from '../features/forClaude'
import { applyBackup, copyData, exportData, parseBackup, persisted, type Backup } from '../data/backup'
import { estimateSound, findAlternates, soundStats, syncSound } from '../features/sound'
import { styleStats, syncStyles } from '../features/style'
import { autoTune, lastAutoTune } from '../features/weights'
import { CoverRow } from './Cover'
import { Player } from './Player'
import { PlaylistView } from './PlaylistView'
import { Playlists } from './Organize'
import { UndoBar } from './Undo'
import { Back, count, Icon, Info } from './Kit'
import { Search } from './Search'
import { Tools } from './Tools'
import { applyGlass, applyTheme, GLASS_DEFAULTS, GLASS_SLIDERS, THEMES, type GlassValues, type ThemeId } from './glass/engine'

type Tab = 'search' | 'playlists' | 'tools' | 'player' | 'settings'
const TABS: Tab[] = ['search', 'playlists', 'tools', 'player', 'settings']
const SYNC_EVERY = 15 * 60 * 1000

export function App() {
  const [tab, setTab] = useState<Tab>('search')
  const [openId, setOpenId] = useState<string | null>(null)
  const [fresh, setFresh] = useState(0)   // erhöhen = aktuelle Ansicht neu aufbauen (Tipp auf den aktiven Tab)
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null)
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [profiles, setProfiles] = useState(new Map<string, Profile>())
  const [excluded, setExcludedIds] = useState(new Set<string>())
  const [noLearn, setNoLearnIds] = useState(new Set<string>())
  const [manage, setManage] = useState(false)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = async () => {
    const d = await db
    setPlaylists((await d.getAll('playlists')).sort((a, b) => a.name.localeCompare(b.name)))
    setProfiles(new Map((await d.getAll('profiles')).map(p => [p.id, p])))
    setExcludedIds(await getExcluded())
    setNoLearnIds(await getNoLearn())
  }

  const running = useRef(false), styling = useRef(false)
  const sync = useCallback(async () => {
    if (running.current) return   // Knopf, Timer und Start nicht doppelt laufen lassen
    running.current = true
    setBusy(true)
    try {
      const r = await syncPlaylists()
      setStatus([r.added && `${r.added} neu`, r.changed && `${r.changed} geändert`, r.removed && `${r.removed} weg`, r.held && `${r.held} fehlen (gehalten)`].filter(Boolean).join(' · ') || 'aktuell')
      await load()
      const t = await syncTracks((n, all) => all && setStatus(`Tracks ${n}/${all}`))
      if (t.done) {
        setStatus(`${t.done} eingelesen` + (t.blocked ? ` · ${t.blocked} gesperrt` : ''))
        await load()
      }
      try {   // Klangdaten: Fehler hier bremsen den Rest des Abgleichs nicht
        const n = await syncSound((i, all) => all && setStatus(`Klang ${i}/${all}`))
        if (n) setStatus('Klang eingelesen')
      } catch (e) { console.warn('Klangdaten:', e) }
      if (await hasAi()) {
        try {
          const n = await buildProfiles((i, all) => all && setStatus(`Profile ${i}/${all}`))
          if (n) { setStatus('Profile aktuell'); await load() }
        } catch (e) { await load(); setStatus('Profile unvollständig'); setError((e as Error).message) }   // fertige Stapel bleiben gespeichert, Rest beim nächsten Abgleich
        try { if (await estimateSound((i, all) => all && setStatus(`Klang schätzen ${i}/${all}`))) setStatus('Klang aktuell') }
        catch (e) { console.warn('Klang-Schätzung:', e) }
      }
      // Einmal am Tag selbst nachjustieren (ohne KI, nur übernommen, wenn es messbar besser trifft)
      if (Date.now() - ((await lastAutoTune())?.at ?? 0) > 86_400_000) autoTune().catch(e => console.warn('Selbst-Abstimmung:', e))
      findAlternates().catch(e => console.warn('Andere Versionen:', e))   // im Hintergrund, gedeckelt
    } catch (e) {
      if (e instanceof NotLoggedIn) setLoggedIn(false)
      else if (e instanceof RateLimited) setStatus('Spotify-Limit · pausiert')
      else setError(String((e as Error).message))
    }
    setBusy(false)
    running.current = false
    // Steckbriefe im Hintergrund bis alle fertig sind oder alle KIs am Limit: blockiert den Abgleich-Knopf nicht; fertige Stapel bleiben gespeichert
    if (!styling.current && await hasAi()) {
      styling.current = true
      let base = 'Steckbriefe'
      const onAi = (e: Event) => setStatus(`${base} · ${(e as CustomEvent).detail.text}`)   // zeigen, welches Modell gerade arbeitet
      addEventListener('ai-status', onAi)
      syncStyles((i, all) => { base = `Steckbriefe ${i}/${all} Songs`; setStatus(base) })
        .then(n => { if (n) setStatus('Steckbriefe: Stapel fertig, Rest beim nächsten Abgleich') }, e => { setStatus('Steckbriefe pausiert (KI-Limit)'); console.warn('Steckbriefe:', e) })
        .finally(() => { removeEventListener('ai-status', onAi); styling.current = false })
    }
  }, [])

  useEffect(() => {
    (async () => {
      let fresh = false
      try { fresh = await handleRedirect() } catch (e) { setError((e as Error).message) }
      await load()
      const ok = !!(await accessToken())
      setLoggedIn(ok)
      if (ok) startWebPlayer()   // PC: Browser wird zum Spotify-Gerät
      // Neuladen allein kostet keine Spotify-Anfragen: nur abgleichen, wenn der letzte Abgleich alt ist
      if (ok && (fresh || Date.now() - ((await kv.get<number>('lastSync')) ?? 0) > SYNC_EVERY)) sync()
      else setTab('settings')
    })()
  }, [sync])

  // Hintergrund-Abgleich: alle 15 Min. und beim Zurückkehren in die App
  useEffect(() => {
    if (!loggedIn) return
    const tick = async () => {
      if (document.visibilityState !== 'visible') return
      const last = (await kv.get<number>('lastSync')) ?? 0
      if (Date.now() - last > SYNC_EVERY) sync()
    }
    const id = setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick) }
  }, [loggedIn, sync])

  const app = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {   // Inhalt gleitet unter Kopf- und Fußleiste durch: ihre Höhe bestimmt Abstand und Verlauf
    const a = app.current!, top = a.querySelector('.top')!, dock = a.querySelector('.dock')!
    const ro = new ResizeObserver(() => {
      a.style.setProperty('--head', `${top.getBoundingClientRect().bottom}px`); a.style.setProperty('--dock', `${innerHeight - dock.getBoundingClientRect().top}px`)
    })
    ro.observe(top); ro.observe(dock); ro.observe(a); return () => ro.disconnect()
  }, [])
  const open = openId ? playlists.find(p => p.id === openId) : undefined

  return (
    <div className="app" ref={app}>
      <header className="top glass" data-fixed>
        <span id="back" />
        <div className="brand"><span className="dot" /><span className="word">Musik<i>·</i>client</span></div>
        <div className="stat" aria-live="polite"><b>{busy ? 'Abgleich …' : count(playlists.length, 'Playlist')}</b><small>{loggedIn ? status : 'nicht verbunden'}</small></div>
        <div className="tools">
          {loggedIn && <button className={'iconbtn glass' + (busy ? ' spin' : '')} aria-label="Jetzt abgleichen" onClick={async () => { if (!busy) { await clearPause(); sync() } }}>
            <svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" /></svg>
          </button>}
        </div>
      </header>

      <Scroll key={`${tab}${openId ?? ''}${manage}${fresh}`}>
        {tab === 'search' && (loggedIn
          ? <Search onError={setError} onAdded={load} />
          : <div className="panel glass center"><p className="cap">Noch nicht mit Spotify verbunden.</p>
              <button className="pill glass hot" onClick={() => setTab('settings')}>Zu den Einstellungen</button></div>)}
        {tab === 'playlists' && (loggedIn
          ? (open ? <PlaylistView p={open} profile={profiles.get(open.id)} onBack={() => setOpenId(null)} onError={setError} onChanged={load} />
            : manage ? <Manage items={playlists} excluded={excluded} noLearn={noLearn} onChanged={load} onBack={() => setManage(false)} />
            : <Playlists items={playlists} profiles={profiles} excluded={excluded} noLearn={noLearn} onOpen={setOpenId} onManage={() => setManage(true)} />)
          : <div className="panel glass center"><p className="cap">Noch nicht mit Spotify verbunden.</p>
              <button className="pill glass hot" onClick={() => setTab('settings')}>Zu den Einstellungen</button></div>)}
        {tab === 'tools' && <Tools onError={setError} onAdded={load} />}
        {tab === 'player' && <Player onError={setError} />}
        {tab === 'settings' && <Settings loggedIn={!!loggedIn} onError={setError} onAiSaved={sync}
          onLogout={async () => { await logout(); setLoggedIn(false) }} />}
      </Scroll>

      <div className="dock">
        {error && <button className="toast glass danger" role="alert" onClick={() => setError('')}><span>{error}</span><Icon n="x" /></button>}
        <UndoBar onError={setError} />
        <div id="dock-slot" />
        <Tabs tab={tab} onPick={t => { setTab(t); setOpenId(null); setManage(false); setFresh(f => f + 1) }} />
      </div>
    </div>
  )
}

function Scroll({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => glassScroll(ref.current!), [])
  return <main className="scroll" ref={ref}><div className="sc">{children}</div></main>
}

const TAB_UI: Record<Tab, [string, React.ReactNode]> = {
  search: ['Suche', <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>],
  playlists: ['Playlists', <path d="M4 6h12M4 12h12M4 18h8M18 16v-9l3-1" />],
  tools: ['Werkzeuge', <path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3l-2.5 2.5-2.5-2.5z" />],
  player: ['Player', <><circle cx="12" cy="12" r="8.5" /><path d="M10 8.5v7l5.5-3.5z" /></>],
  settings: ['Optionen', <><path d="M4 8h9M17 8h3M4 16h3M11 16h9" /><circle cx="15" cy="8" r="2" /><circle cx="9" cy="16" r="2" /></>],
}

/** Tableiste mit gleitender Glaslinse (aus Druckpunkt). Wechseln nur, indem man die Linse greift und zieht;
    ein Tipp auf einen anderen Tab tut nichts (Tastatur geht weiter). Die Linse passt sich der Breite des Tab-Namens an. */
function Tabs({ tab, onPick }: { tab: Tab; onPick: (t: Tab) => void }) {
  const nav = useRef<HTMLElement>(null), ind = useRef<HTMLSpanElement>(null)
  const geo = useRef<{ c: number; w: number }[]>([])   // je Tab: Mitte und Linsenbreite, relativ zur Leiste
  const swp = useRef<{ id: number; x0: number; x: number; t: number; v: number; off: number; on: boolean; near: number } | null>(null)
  const cur = useRef(TABS.indexOf(tab)); cur.current = TABS.indexOf(tab)
  const [near, setNear] = useState(-1)

  // pos darf zwischen zwei Tabs liegen (beim Ziehen): Breite und Lage werden dazwischen gemischt
  const place = (pos: number) => {
    const g = geo.current
    if (!g.length || !ind.current) return
    const i = Math.floor(pos), a = g[i], b = g[Math.min(g.length - 1, i + 1)], f = pos - i
    const w = a.w + (b.w - a.w) * f, c = a.c + (b.c - a.c) * f
    ind.current.style.width = `${w}px`; ind.current.style.translate = `${c - w / 2}px 0`
  }
  const posAt = (x: number) => {   // Fingerposition → Tab-Position (mit Bruchteil)
    const g = geo.current
    if (x <= g[0].c) return 0
    for (let k = 0; k < g.length - 1; k++) if (x <= g[k + 1].c) return k + (x - g[k].c) / (g[k + 1].c - g[k].c)
    return g.length - 1
  }
  useLayoutEffect(() => {
    const measure = () => {
      const nr = nav.current!.getBoundingClientRect()
      geo.current = [...nav.current!.querySelectorAll<HTMLElement>('.tab')].map(t => {
        const r = t.getBoundingClientRect(), lw = t.querySelector('.lbl')!.getBoundingClientRect().width
        return { c: r.left + r.width / 2 - nr.left, w: Math.min(r.width + 14, Math.max(54, lw + 26)) }
      })
      if (!swp.current?.on) place(cur.current)
    }
    measure()
    document.fonts?.ready.then(measure)   // Schrift lädt nach: Breiten neu messen
    const ro = new ResizeObserver(measure); ro.observe(nav.current!)
    return () => ro.disconnect()
  }, [])
  useLayoutEffect(() => { if (!swp.current?.on) place(cur.current) }, [tab])

  const down = (e: React.PointerEvent) => {
    const ir = ind.current!.getBoundingClientRect()
    if (e.clientX < ir.left - 6 || e.clientX > ir.right + 6) return   // nur die Linse selbst lässt sich greifen
    swp.current = { id: e.pointerId, x0: e.clientX, x: e.clientX, t: e.timeStamp, v: 0, off: e.clientX - (ir.left + ir.width / 2), on: false, near: cur.current }
  }
  const move = (e: React.PointerEvent) => {
    const s = swp.current, el = nav.current!
    if (!s || e.pointerId !== s.id) return
    if (!s.on) {
      if (Math.abs(e.clientX - s.x0) < 6) return
      s.on = true; el.setPointerCapture(e.pointerId); el.classList.add('drag')
    }
    const pos = posAt(e.clientX - s.off - el.getBoundingClientRect().left)
    const dt = Math.max(1, e.timeStamp - s.t)
    s.v = s.v * .6 + (e.clientX - s.x) / dt * .4; s.x = e.clientX; s.t = e.timeStamp
    const st = Math.min(.3, Math.abs(s.v) * .15)   // schnell gezogen: Linse dehnt sich in Zugrichtung
    place(pos)
    ind.current!.style.scale = `${1.06 + st} ${1.06 - st * .5}`
    if (Math.round(pos) !== s.near) { s.near = Math.round(pos); setNear(s.near); navigator.vibrate?.(4) }
  }
  const end = (e: React.PointerEvent) => {
    const s = swp.current
    if (!s || e.pointerId !== s.id) return
    swp.current = null
    if (!s.on) return
    nav.current!.classList.remove('drag'); ind.current!.style.scale = ''
    place(s.near); setNear(-1)
    if (s.near !== cur.current) onPick(TABS[s.near])
  }

  return <nav ref={nav} className="tabs glass" role="tablist" style={{ '--n': TABS.length } as React.CSSProperties}
    onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
    <span className="ind" ref={ind} />
    {TABS.map((t, i) => <button key={t} className={'tab' + (i === near ? ' near' : '')} role="tab" aria-selected={t === tab}
      onClick={e => { if (e.detail === 0 || t === tab) onPick(t) }}>{/* Tipp nur auf den aktiven Tab = neu laden; wechseln per Ziehen (oder Tastatur) */}
      <svg viewBox="0 0 24 24">{TAB_UI[t][1]}</svg><span className="lbl">{TAB_UI[t][0]}</span></button>)}
  </nav>
}

function Settings(p: { loggedIn: boolean; onLogout: () => void; onError: (m: string) => void; onAiSaved: () => void }) {
  const [clientId, setClientId] = useState('')
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => { kv.get<string>('clientId').then(v => setClientId(v ?? '')) }, [])

  const save = async () => { await kv.set('clientId', clientId.trim()); setSaved(true); setTimeout(() => setSaved(false), 1500) }
  const copy = async () => { await navigator.clipboard.writeText(redirectUri()); setCopied(true); setTimeout(() => setCopied(false), 1500) }

  return <div className="panels cols"><div className="panels">
    <h3 className="grp">Konto</h3>
    <section className="panel glass">
      <h2>Spotify</h2>
      <label className="k">Redirect-URI (ins Dashboard eintragen)</label>
      <button className="field mono" onClick={copy}>{copied ? 'Kopiert ✓' : redirectUri()}</button>
      <label className="k" htmlFor="cid">Client ID</label>
      <input id="cid" className="field mono" value={clientId} onChange={e => setClientId(e.target.value)}
        placeholder="aus dem Spotify Dashboard einfügen" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
      <div className="actions">
        <button className={'pill glass' + (p.loggedIn ? ' hot' : '')} onClick={save}>{saved ? 'Gespeichert ✓' : 'Speichern'}</button>
        {p.loggedIn
          ? <button className="pill glass danger" onClick={p.onLogout}>Abmelden</button>
          : <button className="pill glass hot" onClick={async () => { await save(); login().catch(e => p.onError(e.message)) }}>Mit Spotify anmelden</button>}
      </div>
    </section>
    <h3 className="grp">KI</h3>
    <AiKeys onSaved={p.onAiSaved} />
    </div><div className="panels">
    <h3 className="grp">Daten</h3>
    <Backup onError={p.onError} />
    <SoundStatus />
    <h3 className="grp">Aussehen</h3>
    <Look />
    <p className="cap">Alle Daten und Schlüssel bleiben nur auf diesem Gerät gespeichert.</p>
    <p className="cap">Version vom {new Date(__BUILD__).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</p>
  </div></div>
}

/** Farbwelt und Glas-Regler aus Druckpunkt; lokal gespeichert. */
function Look() {
  const [theme, setTheme] = useState<ThemeId>((document.body.dataset.theme as ThemeId) || 'color')
  const [glass, setGlass] = useState<GlassValues>(GLASS_DEFAULTS)
  useEffect(() => { kv.get<GlassValues>('glass').then(v => v && setGlass({ ...GLASS_DEFAULTS, ...v })) }, [])
  const pickTheme = (t: ThemeId) => { setTheme(t); applyTheme(t); kv.set('theme', t) }
  const change = (g: GlassValues) => { setGlass(g); applyGlass(g); kv.set('glass', g) }

  return <section className="panel glass">
    <h2>Farbwelt und Glas</h2>
    <span className="k">Farbwelt · {THEMES[theme].name}</span>
    <div className="swatches" role="radiogroup" aria-label="Farbwelt">
      {(Object.keys(THEMES) as ThemeId[]).map(id => <button key={id} className="swatch" role="radio" aria-checked={id === theme}
        aria-label={THEMES[id].name} style={{ background: THEMES[id].sw }} onClick={() => pickTheme(id)} />)}
    </div>
    {GLASS_SLIDERS.map(s => <div className="gs" key={s.k}>
      <div className="gs-head"><span>{s.name}</span><b>{glass[s.k]} %</b></div>
      <div className="gs-track glass" style={{ '--v': glass[s.k] / 100 } as React.CSSProperties}>
        <span className="gs-fill" /><span className="gs-thumb" />
        <input type="range" min={0} max={100} value={glass[s.k]} aria-label={s.name}
          onChange={e => change({ ...glass, [s.k]: +e.target.value })} />
      </div>
    </div>)}
    <div className="actions"><button className="pill glass" onClick={() => change(GLASS_DEFAULTS)}>Glas zurücksetzen</button></div>
  </section>
}

/** KI-Anbieter: Gemini und Groq (je mehrere Modelle möglich, jedes mit eigenem Kontingent) plus weitere OpenAI-kompatible.
    Reihenfolge = Gemini-Modelle, Groq-Modelle, dann die weiteren; bei Fehler oder Limit übernimmt der nächste. */
function AiKeys({ onSaved }: { onSaved: () => void }) {
  const fields = [
    ['geminiKey', 'Gemini-Schlüssel', 'password'], ['geminiModel', 'Gemini-Modelle (Komma-getrennt, der Reihe nach)', 'text'],
    ['groqKey', 'Groq-Schlüssel', 'password'], ['groqModel', 'Groq-Modelle (Komma-getrennt)', 'text'],
  ] as const
  const [v, setV] = useState<Record<string, string>>({})
  const [extra, setExtra] = useState<ExtraAi[]>([])
  const [test, setTest] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState('')
  const load = () => {
    Promise.all(fields.map(async ([k]) => [k, (await kv.get<string>(k)) ?? AI_DEFAULTS[k as keyof typeof AI_DEFAULTS] ?? ''] as const))
      .then(e => setV(Object.fromEntries(e)))
    kv.get<ExtraAi[]>('aiExtra').then(x => setExtra(x ?? []))
  }
  useEffect(load, [])
  const save = async () => {
    for (const [k] of fields) await kv.set(k, (v[k] ?? '').trim())
    await kv.set('aiExtra', extra.map(x => ({ ...x, url: x.url.trim(), key: x.key.trim(), model: x.model.trim() })))
    setSaved('Modelle werden eingetragen …')
    await refreshModels()   // alle Modelle, die die Schlüssel nutzen können
    load()
    setSaved('Gespeichert ✓'); setTimeout(() => setSaved(''), 1500)
    onSaved()
  }
  const upd = (id: string, patch: Partial<ExtraAi>) => setExtra(xs => xs.map(x => x.id === id ? { ...x, ...patch } : x))
  const runTest = async (x: ExtraAi) => {
    setTest(t => ({ ...t, [x.id]: 'teste …' }))
    try { const ms = await testAi(x); setTest(t => ({ ...t, [x.id]: `✓ funktioniert (${(ms / 1000).toFixed(1)} s)` })) }
    catch (e) { setTest(t => ({ ...t, [x.id]: `✕ ${(e as Error).message.slice(0, 160)}` })) }
  }
  const input = (id: string, label: string, value: string, on: (v: string) => void, type = 'text') => <div className="kfield">
    <label className="k" htmlFor={id}>{label}</label>
    <input id={id} type={type} className="field mono" value={value} onChange={e => on(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="off" />
  </div>
  return <section className="panel glass">
    <h2>KI</h2>
    <Info lead="Die App fragt die Anbieter der Reihe nach; ist einer am Limit, übernimmt der nächste.">Meist hat jedes Modell sein eigenes Kontingent. Beim Speichern (und einmal täglich) trägt die App alle Modelle ein, die deine Schlüssel nutzen können; nicht freigegebene überspringt sie von selbst.</Info>
    {fields.map(([k, label, type]) => <div key={k}>{input(k, label, v[k] ?? '', x => setV({ ...v, [k]: x }), type)}</div>)}
    {extra.map(x => <div key={x.id} className="extra-ai">
      <b>{x.name}</b>
      {(!AI_PRESETS.some(p => p.name === x.name && p.url) || !x.url) && input(`${x.id}-u`, 'Adresse (…/chat/completions)', x.url, u => upd(x.id, { url: u }))}
      {input(`${x.id}-k`, 'Schlüssel', x.key, k => upd(x.id, { key: k }), 'password')}
      {input(`${x.id}-m`, x.name === 'OpenRouter' ? 'Modelle (Gratis-Modelle enden auf :free, Komma-getrennt)' : 'Modelle (Komma-getrennt)', x.model, m => upd(x.id, { model: m }))}
      {test[x.id] && <p className={'cap left' + (test[x.id].startsWith('✕') ? ' err' : '')}>{test[x.id]}</p>}
      <div className="actions">
        <button className="pill glass mini" onClick={() => runTest(x)}>Testen</button>
        <button className="pill glass mini danger" onClick={() => setExtra(xs => xs.filter(y => y.id !== x.id))}>Entfernen</button>
      </div>
    </div>)}
    <span className="k">Weiteren Anbieter hinzufügen</span>
    <div className="actions">{AI_PRESETS.map(p => <button key={p.name} className="pill glass mini"
      onClick={() => setExtra(xs => [...xs, { ...p, id: crypto.randomUUID(), key: '' }])}><Icon n="plus" />{p.name}</button>)}</div>
    <div className="actions"><button className="pill glass hot" onClick={save}>{saved || 'Speichern'}</button></div>
  </section>
}

/** Sicherung der eingelesenen Daten als Datei + Hinweis, ob der Browser sie dauerhaft behält. */
function Backup({ onError }: { onError: (m: string) => void }) {
  const [safe, setSafe] = useState<boolean | null>(null)
  const [last, setLast] = useState<number | undefined>()
  const [msg, setMsg] = useState('')
  useEffect(() => { persisted().then(setSafe); kv.get<number>('lastBackup').then(setLast) }, [])
  const [pending, setPending] = useState<Backup | null>(null)   // geprüfte Sicherung, wartet auf „Ersetzen“ / „Zusammenführen“
  const [paste, setPaste] = useState('')
  const check = (text: string) => { try { setPending(parseBackup(text)); setMsg('') } catch (e) { setPending(null); onError((e as Error).message) } }
  const load = async (f?: File) => { if (f) check(await f.text()) }
  const apply = async (mode: 'replace' | 'merge') => {
    try { setMsg(`${await applyBackup(pending!, mode)} Playlists übernommen – bitte App neu laden.`); setPending(null); setPaste('') } catch (e) { onError((e as Error).message) }
  }
  return <section className="panel glass">
    <h2>Daten sichern &amp; übertragen</h2>
    <Info lead={safe ? 'Der Browser hat zugesagt, die Daten dauerhaft zu behalten.' : 'Der Browser darf die Daten bei Platzmangel oder nach längerer Nichtnutzung löschen.'}>Am sichersten: Musikclient über „Teilen → Zum Home-Bildschirm“ als App installieren und ab und zu eine Sicherung speichern.</Info>
    <p className="cap left">Letzte Sicherung: {last ? new Date(last).toLocaleDateString('de-DE') : 'noch keine'}</p>
    <div className="actions grid">
      <button className="pill glass hot" onClick={() => exportData().then(() => setLast(Date.now()), e => onError(e.message))}>Daten exportieren</button>
      <button className="pill glass" onClick={() => copyData().then(() => setMsg('JSON kopiert.'), () => onError('Kopieren nicht möglich – bitte die Datei nehmen.'))}>In Zwischenablage kopieren</button>
      <button className="pill glass" onClick={() => forClaude().then(async t => { await navigator.clipboard.writeText(t); setMsg(`Für Claude kopiert: ${(t.length / 1000).toFixed(0)} k Zeichen, etwa ${Math.round(t.length / 3.5 / 1000)} k Token. Jetzt in den Chat einfügen.`) }, () => onError('Kopieren nicht möglich.'))}>Für Claude kopieren</button>
      <button className="pill glass" onClick={() => claudeFile().catch(e => onError(e.message))}>Für Claude als JSON speichern</button>
      <label className="pill glass">Daten importieren (Datei)<input type="file" accept="application/json,.json" hidden onChange={e => load(e.target.files?.[0])} /></label>
    </div>
    <textarea className="field" rows={2} aria-label="JSON-Text" placeholder="… oder JSON-Text hier einfügen" value={paste} onChange={e => setPaste(e.target.value)} />
    {paste && !pending && <div className="actions"><button className="pill glass" onClick={() => check(paste)}>Text prüfen</button></div>}
    {pending && <>
      <p className="cap left">Gültige Sicherung vom {new Date(pending.at).toLocaleString('de-DE')} ({pending.playlists.length} Playlists). Was soll passieren?</p>
      <div className="actions">
        <button className="pill glass danger" onClick={() => apply('replace')}>Ersetzen</button>
        <button className="pill glass hot" onClick={() => apply('merge')}>Zusammenführen</button>
        <button className="pill glass" onClick={() => setPending(null)}>Abbrechen</button>
      </div>
    </>}
    {msg && <p className="cap left">{msg}</p>}
  </section>
}

/** Klangdaten-Abdeckung der Sammlung: echt (ReccoBeats), von der KI geschätzt, noch offen. */
function SoundStatus() {
  const [st, setSt] = useState<{ echt: number; schätzung: number; fehlt: number } | null>(null)
  const [sty, setSty] = useState<{ done: number; all: number } | null>(null)
  useEffect(() => { soundStats().then(setSt); styleStats().then(setSty) }, [])
  const all = st ? st.echt + st.schätzung + st.fehlt : 0
  return <section className="panel glass">
    <h2>Klangdaten</h2>
    <Info lead="Tempo, Energie, Tanzbarkeit und Stimmung – so vergleicht die App Songs nach echtem Klang.">Quelle: ReccoBeats (kostenlos). Fehlende schätzt die KI; beim Abgleich sucht die App nach und nach andere Versionen mit echten Daten.</Info>
    {st && <p className="cap left">{all ? `${st.echt} echt · ${st.schätzung} geschätzt · ${st.fehlt} offen (von ${all} Songs)` : 'Noch keine – kommt beim nächsten Abgleich.'}</p>}
    <p className="cap left"><b>Steckbriefe</b> (Genre, Sprache, Stimmung und Unterton je Song, einmalig von der KI, danach rechnen die Punkte ohne KI): {sty ? `${sty.done} von ${sty.all} Songs` : '…'}{sty && sty.done < sty.all ? ' – der Rest kommt bei den nächsten Abgleichen.' : ''}</p>
  </section>
}

/** Alle Playlists auf einen Blick: „Vorschlagen“ (Songs dürfen hierher) und „Lernen“ (Songs dienen als Vorbild). */
function Manage({ items, excluded: ex0, noLearn: nl0, onChanged, onBack }: { items: Playlist[]; excluded: Set<string>; noLearn: Set<string>; onChanged: () => void; onBack: () => void }) {
  // Schalter sofort umlegen; gespeichert wird im Hintergrund, die Liste lädt danach nach
  const [excluded, setEx] = useState(ex0), [noLearn, setNl] = useState(nl0)
  const flip = async (which: 'ex' | 'nl', id: string, on: boolean) => {
    const set = (s: Set<string>) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n }
    if (which === 'ex') { setEx(set); await setExcluded(id, on) } else { setNl(set); await setNoLearn(id, on) }
    onChanged()
  }
  return <div className="panels">
    <Back label="Playlists" onClick={onBack} />
    <section className="panel glass">
      <h2>Playlists verwalten</h2>
      <p className="cap left"><b>Vorschlagen</b>: die App darf Songs in diese Playlist vorschlagen. <b>Lernen</b>: die Songs dieser Playlist dienen als Vorbild (Klang, Künstler, Trefferquote, Feinabstimmung). Sammel-Playlists am besten bei beidem abwählen, Zweck-Playlists mit gutem Inhalt nur bei „Vorschlagen“.</p>
      <p className="cap left">Danach Trefferquote und Feinabstimmung neu laufen lassen.</p>
    </section>
    <ul className="list">
      {[...items].sort((a, b) => a.name.localeCompare(b.name)).map(p => {
        const own = p.ownedByMe || p.collaborative, sug = own && !excluded.has(p.id), learn = !noLearn.has(p.id)
        return <li key={p.id}><CoverRow image={p.image} title={p.name} accent={!sug || !learn}
          sub={count(p.total, 'Song') + (p.ownedByMe ? '' : ` · ${p.owner}`)}
          extra={<span className="toggles">
            {own ? <button className={'pill glass mini' + (sug ? ' hot' : '')} aria-pressed={sug} onClick={() => flip('ex', p.id, sug)}>{sug && <Icon n="check" />}Vorschlagen</button>
              : <span className="cap">fremd – nur Lernen</span>}
            <button className={'pill glass mini' + (learn ? ' hot' : '')} aria-pressed={learn} onClick={() => flip('nl', p.id, learn)}>{learn && <Icon n="check" />}Lernen</button>
          </span>} /></li>
      })}
    </ul>
  </div>
}
