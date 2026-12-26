import { useState } from 'react'
import { Icon } from './Kit'
import { keepPreview, preview, stopPreview } from '../spotify/player'

let now: { uri: string; reset: () => void } | null = null   // nur eine Hörprobe zugleich: die vorige Taste zurücksetzen
/** Song ist einsortiert: seine Hörprobe beenden, die vorherige Musik läuft weiter. Proben anderer Songs bleiben unberührt. */
export const endPreview = (uri: string) => { if (now?.uri === uri) { now.reset(); stopPreview() } }
const SPOTS = [.25, .55]   // zwei Proben: erstes Viertel (oft erster Refrain) und über die Mitte hinaus (Bridge/Finale)

/** Zwei Knöpfe „Hörprobe“: je 15 Sekunden aus dem Song, ohne die Spotify-App zu öffnen. */
export function Preview({ uri, onError }: { uri: string; onError: (m: string) => void }) {
  const [on, setOn] = useState<number | null>(null)
  const [kept, setKept] = useState(false)   // „Weiterlaufen“ gedrückt: läuft bis Stopp
  const reset = () => { setOn(null); setKept(false); if (now?.uri === uri) now = null }
  const click = async (i: number) => {
    try {
      if (on === i) { reset(); return await stopPreview() }
      now?.reset(); now = { uri, reset }; setOn(i); setKept(false)
      await preview(uri, reset, SPOTS[i])
    } catch (e) { reset(); onError((e as Error).message) }
  }
  return <span className="actions">{SPOTS.map((_, i) => <button key={i} className={'pill glass mini' + (on === i ? ' hot' : '')} aria-pressed={on === i} onClick={() => click(i)}>
    <Icon n={on === i ? 'stop' : 'play'} />{on === i ? (kept ? 'Stopp, zurück zur Musik' : 'Stopp') : `Probe ${i + 1}`}</button>)}
    {on !== null && !kept && <button className="pill glass mini" onClick={() => { keepPreview(reset); setKept(true) }}>Weiterlaufen</button>}</span>
}
