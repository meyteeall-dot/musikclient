import { useState } from 'react'
import { preview, stopPreview } from '../spotify/player'

let reset: (() => void) | null = null   // nur eine Hörprobe zugleich: die vorige Taste zurücksetzen
const SPOTS = [.25, .55]   // zwei Proben: erstes Viertel (oft erster Refrain) und über die Mitte hinaus (Bridge/Finale)

/** Zwei Knöpfe „Hörprobe“: je 15 Sekunden aus dem Song, ohne die Spotify-App zu öffnen. */
export function Preview({ uri, onError }: { uri: string; onError: (m: string) => void }) {
  const [on, setOn] = useState<number | null>(null)
  const click = async (i: number) => {
    try {
      if (on === i) { setOn(null); reset = null; return await stopPreview() }
      reset?.(); reset = () => setOn(null); setOn(i)
      await preview(uri, () => { setOn(null); reset = null }, SPOTS[i])
    } catch (e) { setOn(null); onError((e as Error).message) }
  }
  return <span className="actions">{SPOTS.map((_, i) => <button key={i} className={'pill glass mini' + (on === i ? ' hot' : '')} aria-pressed={on === i} onClick={() => click(i)}>
    {on === i ? '■ Stopp' : `▶ Probe ${i + 1}`}</button>)}</span>
}
