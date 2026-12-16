import { useEffect, useState } from 'react'
import { buzz } from './glass/engine'

type U = { text: string; fn: () => Promise<void> }
let show: (u: U | null) => void = () => {}
/** Blendet für 10 Sekunden „Rückgängig“ ein. */
export const showUndo = (text: string, fn: () => Promise<void>) => { buzz([14, 40, 14]); show({ text, fn }) }   // doppeltes Pochen: „angekommen“

export function UndoBar({ onError }: { onError: (m: string) => void }) {
  const [u, setU] = useState<U | null>(null)
  useEffect(() => { show = setU; return () => { show = () => {} } }, [])
  useEffect(() => { if (!u) return; const t = setTimeout(() => setU(null), 10_000); return () => clearTimeout(t) }, [u])
  if (!u) return null
  return <div className="undo glass" role="status"><span>{u.text}</span>
    <button className="pill glass mini hot" onClick={() => { setU(null); u.fn().catch(e => onError((e as Error).message)) }}>Rückgängig</button></div>
}
