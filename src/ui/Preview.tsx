import { useState } from 'react'
import { preview, stopPreview } from '../spotify/player'

let reset: (() => void) | null = null   // nur eine Hörprobe zugleich: die vorige Taste zurücksetzen

/** Knopf „Hörprobe“: spielt 15 Sekunden aus dem Song, ohne die Spotify-App zu öffnen. */
export function Preview({ uri, onError }: { uri: string; onError: (m: string) => void }) {
  const [on, setOn] = useState(false)
  const click = async () => {
    try {
      if (on) { setOn(false); reset = null; return await stopPreview() }
      reset?.(); reset = () => setOn(false); setOn(true)
      await preview(uri, () => { setOn(false); reset = null })
    } catch (e) { setOn(false); onError((e as Error).message) }
  }
  return <button className={'pill glass mini' + (on ? ' hot' : '')} aria-pressed={on} onClick={click}>{on ? '■ Stopp' : '▶ Hörprobe'}</button>
}
