/* Wiedergabe. PC: Spotify Web Playback SDK – der Browser wird selbst zum Spotify-Gerät „Musikclient".
   Handy/Tablet (dort läuft das SDK nicht): Fernsteuerung der offiziellen Spotify-App über Spotify Connect.
   Beide Wege teilen dieselben Befehle (/me/player/...); der Zustand kommt vom SDK oder per Abfrage. */
import { api, ApiError } from './api'
import { accessToken } from './auth'

export interface PlayerState {
  playing: boolean
  track: { name: string; artists: string[]; image?: string; uri: string; durationMs: number }
  progressMs: number
  at: number   // Zeitpunkt von progressMs, damit der Fortschritt lokal weiterlaufen kann
  device?: { id: string; name: string }
}
export interface Device { id: string; name: string; type: string; is_active: boolean }

let state: PlayerState | null = null
const subs = new Set<() => void>()
const set = (s: PlayerState | null) => { state = s; subs.forEach(f => f()) }
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const getState = () => state

// iPadOS meldet sich als „Macintosh": an den Touchpunkten erkennen
export const isMobile = /Android|iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

let webDevice: string | null = null   // Geräte-ID des Browser-Players, sobald bereit
let sdk: any = null
export const usesWebPlayer = () => !!webDevice && state?.device?.id === webDevice

/** Browser-Player starten (nur PC, Spotify Premium nötig). Fehler sind still: dann bleibt die Fernsteuerung. */
export function startWebPlayer() {
  if (isMobile || sdk || document.getElementById('spotify-sdk')) return
  ;(window as any).onSpotifyWebPlaybackSDKReady = () => {
    sdk = new (window as any).Spotify.Player({
      name: 'Musikclient', volume: .8,
      getOAuthToken: (cb: (t: string) => void) => { accessToken().then(t => t && cb(t)) },
    })
    sdk.addListener('ready', ({ device_id }: { device_id: string }) => { webDevice = device_id })
    sdk.addListener('not_ready', () => { webDevice = null })
    for (const ev of ['initialization_error', 'authentication_error', 'account_error'])
      sdk.addListener(ev, ({ message }: { message: string }) => console.warn('Web Playback SDK:', ev, message))
    sdk.addListener('player_state_changed', (s: any) => {   // kommt vom SDK selbst: keine API-Anfrage nötig
      const t = s?.track_window?.current_track
      if (!t) return
      set({
        playing: !s.paused, progressMs: s.position, at: Date.now(), device: { id: webDevice!, name: 'Musikclient (dieser Browser)' },
        track: { name: t.name, artists: t.artists.map((a: any) => a.name), image: t.album?.images?.[0]?.url, uri: t.uri, durationMs: s.duration },
      })
    })
    sdk.connect()
  }
  const el = document.createElement('script')
  el.id = 'spotify-sdk'; el.src = 'https://sdk.scdn.co/spotify-player.js'
  document.head.append(el)
}

/** Aktuellen Zustand bei Spotify abfragen (für die Fernsteuerung; kostet eine Anfrage). */
export async function refresh() {
  const j = await api('/me/player')   // 204 = gerade nichts aktiv
  const t = j?.item
  set(t ? {
    playing: j.is_playing, progressMs: j.progress_ms ?? 0, at: Date.now(), device: j.device && { id: j.device.id, name: j.device.name },
    track: { name: t.name, artists: (t.artists ?? []).map((a: any) => a.name), image: (t.album?.images?.[1] ?? t.album?.images?.[0])?.url, uri: t.uri, durationMs: t.duration_ms },
  } : null)
}

async function cmd(method: string, path: string, body?: unknown) {
  await api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) })
  if (!usesWebPlayer()) setTimeout(() => refresh().catch(() => {}), 700)   // Fernsteuerung: neuen Zustand holen
}

const friendly = (e: unknown) => {
  if (e instanceof ApiError && e.status === 404) return new Error('Kein aktives Spotify-Gerät. Öffne kurz die Spotify-App (Handy oder PC) und starte dort einen Song – danach lässt sie sich von hier steuern.')
  if (e instanceof ApiError && e.status === 403) return new Error('Spotify erlaubt die Steuerung nur mit Premium.')
  return e
}

/** Abspielen: einzelne Songs (uris) oder eine Playlist ab einem Song (context_uri + offset). */
export async function play(body: { uris?: string[]; context_uri?: string; offset?: { uri: string }; position_ms?: number }) {
  sdk?.activateElement?.()   // Browser erlauben Ton nur nach einer Berührung: diese Berührung gilt
  try { await cmd('PUT', '/me/player/play', body) }   // ohne device_id: das gerade aktive Gerät
  catch (e) {
    if (!(e instanceof ApiError && e.status === 404 && webDevice)) throw friendly(e)
    try { await cmd('PUT', `/me/player/play?device_id=${webDevice}`, body) } catch (e2) { throw friendly(e2) }   // keins aktiv: Browser-Player
  }
}

const safe = (p: Promise<unknown>) => p.catch(e => { throw friendly(e) })
// Läuft der Ton im Browser, steuert das SDK selbst: keine Anfrage an die Web API, zählt nicht ins Spotify-Limit
const local = (f: string, path: string, method = 'POST') => usesWebPlayer() ? sdk[f]() as Promise<void> : safe(cmd(method, path))
export const pause = () => local('pause', '/me/player/pause', 'PUT')
export const resume = () => local('resume', '/me/player/play', 'PUT')
export const next = () => local('nextTrack', '/me/player/next')
export const previous = () => local('previousTrack', '/me/player/previous')
export const devices = async () => (await api<{ devices: Device[] }>('/me/player/devices')).devices.filter(d => d.id)
export const transfer = (id: string) => safe(cmd('PUT', '/me/player', { device_ids: [id], play: true }))

const PREVIEW_MS = 15_000
// shortcut: Spotify gibt seine eigene Hörprobe-Stelle (preview_url, Audio-Analyse) neuen Apps nicht mehr heraus – Schätzung: ~35 % der Länge, meist der erste Refrain/Drop.
// Genauer ginge mit einer eigenen Analyse der lautesten Passage, bräuchte aber Audiodaten
const PREVIEW_AT = .35
let previewTimer: ReturnType<typeof setTimeout> | undefined
type Back = { body: Parameters<typeof play>[0]; fallback: Parameters<typeof play>[0] } | 'pause'
let back: Back | null = null   // shortcut: nur im Speicher – nach Neuladen der App während einer Probe ist die Stelle weg; bei Bedarf in kv ablegen
let lastBack: Back | null = null   // die echte Musik vor den Proben, auch wenn die Wiederherstellung gerade erst lief
let songEnd = 0                    // wann der Probe-Song zu Ende ist (0 = Länge unbekannt)
let keepEnd: (() => void) | null = null   // „Weiterlaufen“ gewünscht – auch wenn die Probe noch startet
let gen = 0                        // jede neue Probe zählt hoch; ältere, noch wartende Aufrufe geben dann auf
let curUri: string | undefined     // Song der laufenden Probe
const probed = new Set<string>()   // alle Songs, die als Probe liefen: nie als „vorherige Musik“ merken

/** Danach dort weiterspielen, wo die Musik vor der Probe war (Playlist, Song, Stelle); lief nichts, nur anhalten. */
async function finish() {
  const r = back; back = null; curUri = undefined
  if (!r) return   // Probe hatte noch nicht begonnen: laufende Musik in Ruhe lassen
  if (r === 'pause') return pause().catch(() => {})
  try { await play(r.body) } catch { await play(r.fallback).catch(() => {}) }   // Kontext (z. B. Künstlerseite) ohne Startsong: nur der Song
}
const jump = (ms: number) => (usesWebPlayer() ? sdk.seek(ms) as Promise<void> : safe(cmd('PUT', `/me/player/seek?position_ms=${ms}`))).catch(() => {})

/** Hörprobe: im aktiven Gerät oder Browser-Player, 15 s ab dem ersten Drittel des Songs. Die Spotify-App wird nicht geöffnet.
    Lief vorher Musik, merkt sich die App Playlist, Song und Stelle und setzt sie danach genau dort fort. */
export async function preview(uri: string, onEnd: () => void, at = PREVIEW_AT) {
  clearTimeout(previewTimer); keepEnd = null; songEnd = 0
  const me = ++gen, stale = () => me !== gen   // eine neuere Probe hat übernommen: nicht mehr eingreifen (sonst beendet der alte Timer die neue Probe)
  const dur = (await api(`/tracks/${uri.split(':').pop()}`).catch(() => null))?.duration_ms as number | undefined
  if (stale()) return
  const ms = Math.round(dur ? Math.max(0, Math.min(dur * at, dur - PREVIEW_MS - 5_000)) : 40_000)   // Länge unbekannt: ab 0:40
  const at0 = (pos: number) => { songEnd = dur ? Date.now() + dur - pos : 0 }   // Song steht jetzt an Stelle pos
  if (back && curUri === uri) {   // derselbe Song läuft schon als Probe: nur springen, nicht neu starten (kein zweiter „Abspielvorgang“ bei Spotify)
    await jump(ms)
    if (stale()) return
    at0(ms)
  } else {
    if (!back) {
      const j = await api('/me/player').catch(() => null)
      if (stale()) return
      if (j?.item?.uri && probed.has(j.item.uri) && lastBack) back = lastBack   // läuft gerade noch/wieder eine Probe: die echte vorherige Musik behalten
      else back = j?.is_playing && j.item?.uri ? {
        body: { ...(j.context?.uri ? { context_uri: j.context.uri, offset: { uri: j.item.uri } } : { uris: [j.item.uri] }), position_ms: j.progress_ms ?? 0 },
        fallback: { uris: [j.item.uri], position_ms: j.progress_ms ?? 0 },
      } : 'pause'
      lastBack = back
    }
    probed.add(uri)
    try { await play({ uris: [uri], position_ms: ms }) } catch (e) { if (!stale()) back = null; throw e }
    if (stale()) return
    curUri = uri; at0(ms)
    // Manche Geräte ignorieren position_ms und starten bei 0:00: nachsehen, wo der Song steht, und notfalls springen
    for (let i = 0; i < 4; i++) {
      await new Promise(r => setTimeout(r, 800))
      if (stale()) return
      const j = await api('/me/player').catch(() => null)
      if (stale()) return
      if (j?.item?.uri !== uri || typeof j.progress_ms !== 'number') continue   // läuft noch nicht
      if (Math.abs(j.progress_ms - ms) < 5_000) { at0(j.progress_ms); break }
      await jump(ms)
      if (stale()) return
      at0(ms)
    }
  }
  if (stale()) return
  if (keepEnd) return keepPreview(keepEnd)   // schon während des Starts „Weiterlaufen“ gedrückt: kein 15-s-Ende
  previewTimer = setTimeout(() => { finish(); onEnd() }, PREVIEW_MS)   // 15 s ab dem tatsächlichen Start
}
/** Probe weiterlaufen lassen (zum genaueren Hören): endet erst mit „Stopp“ oder wenn der Song durch ist – dann kommt die vorherige Musik zurück. */
// shortcut: Ende nach Rechnung (Länge minus Startstelle); pausiert man den Song zwischendurch, kommt die Musik zu früh zurück – bei Bedarf Zustand abfragen
export const keepPreview = (onEnd: () => void) => {
  clearTimeout(previewTimer); keepEnd = onEnd
  if (songEnd) previewTimer = setTimeout(() => { finish(); onEnd() }, Math.max(0, songEnd - Date.now()) + 800)
}
export const stopPreview = () => { gen++; clearTimeout(previewTimer); return finish() }
