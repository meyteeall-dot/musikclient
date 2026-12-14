/* Sicherung: alle eingelesenen Daten als Datei, damit nach einem Datenverlust (Browser räumt auf, neues Gerät)
   nichts neu bei Spotify eingelesen und keine Profile neu erzeugt werden müssen. Ohne Anmeldedaten und KI-Schlüssel. */
import { db, kv } from './db'

const STORES = ['playlists', 'tracks', 'profiles', 'choices', 'sound'] as const
const KEYS = ['excluded', 'noLearn', 'organize', 'inboxDone', 'accuracy', 'lessons', 'styles', 'notes', 'weights', 'soundParams', 'bias', 'aiMargin', 'autoTune', 'theme', 'glass', 'clientId', 'geminiModel', 'groqModel', 'user']   // keine Tokens, keine Schlüssel

/** Browser bitten, die Daten nicht von selbst zu löschen. true = zugesagt. */
export const persist = async () => !!(await navigator.storage?.persist?.())
export const persisted = async () => !!(await navigator.storage?.persisted?.())

export type Backup = { app: 'musikclient'; version: 1; at: number; kv: Record<string, unknown> } & Record<string, any>

export async function buildBackup(): Promise<Backup> {
  const d = await db
  const data: Backup = { app: 'musikclient', version: 1, at: Date.now(), kv: {} }
  for (const s of STORES) data[s] = await d.getAll(s)
  for (const k of KEYS) data.kv[k] = await kv.get(k)
  return data
}

export async function exportData() {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(await buildBackup())], { type: 'application/json' }))
  a.download = `musikclient-sicherung-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  await kv.set('lastBackup', Date.now())
}

/** JSON-Text in die Zwischenablage (zum Weiterschicken per Chat oder Notiz). */
export async function copyData() {
  // shortcut: ganze Sicherung als ein Text – bei sehr großen Sammlungen (zig MB) lehnen manche Browser/Chats das ab, dann die Datei nehmen
  await navigator.clipboard.writeText(JSON.stringify(await buildBackup()))
  await kv.set('lastBackup', Date.now())
}

/** Prüft nur – schreibt nichts. Wirft eine verständliche Meldung. */
export function parseBackup(text: string): Backup {
  let data: any
  try { data = JSON.parse(text) } catch { throw new Error('Das ist kein gültiges JSON.') }
  if (data?.app !== 'musikclient') throw new Error('Das ist keine Musikclient-Sicherung.')
  if (data.version !== 1) throw new Error(`Unbekannte Version (${data.version}) – bitte die App aktualisieren oder neu exportieren.`)
  for (const s of STORES) if (data[s] !== undefined && !Array.isArray(data[s])) throw new Error(`Sicherung beschädigt: „${s}“ ist keine Liste.`)
  if (!Array.isArray(data.playlists)) throw new Error('Sicherung enthält keine Playlists.')
  return data
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Zusammenführen: Datensätze mit Zeitstempel `at` – der neuere gewinnt. */
// shortcut: Datensätze und Einstellungen ohne Zeitstempel (Playlists, Tracks, Profile, Notizen …) – dort gewinnt der lokale Stand,
// Listen werden vereinigt, Objekte feldweise ergänzt; echte „neuer gewinnt“-Logik bräuchte überall ein Änderungsdatum
async function merge(data: Backup) {
  const d = await db
  const tx = d.transaction([...STORES], 'readwrite')
  for (const s of STORES) {
    const st = tx.objectStore(s)
    if (s === 'choices') {
      const have = (await st.getAll()) as any[]
      for (const { id: _, ...c } of (data.choices ?? []) as any[]) if (!have.some(h => h.trackId === c.trackId && h.playlistId === c.playlistId && h.at === c.at)) await st.add(c)
      continue
    }
    for (const v of data[s] ?? []) {
      const cur: any = await st.get(v.id)
      if (!cur || (v.at ?? 0) > (cur.at ?? 0)) await st.put(v)
    }
  }
  await tx.done
  for (const k of KEYS) {
    const inc = data.kv?.[k], cur = await kv.get<any>(k)
    if (inc === undefined) continue
    const isObj = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x)
    if (cur === undefined) await kv.set(k, inc)
    else if (Array.isArray(cur) && Array.isArray(inc)) await kv.set(k, [...cur, ...inc.filter(x => !cur.some(c => same(c, x)))])
    else if (isObj(cur) && isObj(inc)) await kv.set(k, { ...inc, ...cur })
  }
}

/** Ersetzen: alles oder nichts – bricht etwas ab, bleibt der alte Stand. */
async function replace(data: Backup) {
  const d = await db
  const tx = d.transaction([...STORES], 'readwrite')
  for (const s of STORES) {
    if (!Array.isArray(data[s])) continue   // ältere Sicherung ohne diesen Teil: vorhandene Daten behalten
    await tx.objectStore(s).clear()
    for (const v of data[s]) await tx.objectStore(s).put(v)
  }
  await tx.done
  for (const k of KEYS) if (data.kv?.[k] !== undefined) await kv.set(k, data.kv[k])
}

export async function applyBackup(data: Backup, mode: 'replace' | 'merge') {
  await (mode === 'merge' ? merge : replace)(data)
  return data.playlists.length
}
