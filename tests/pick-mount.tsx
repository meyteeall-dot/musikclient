// Nur für tests/pick.e2e.cjs: hängt den Playlist-Wähler an die Seite
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { PickPlaylist } from '../src/ui/PickPlaylist'
export const mount = (onPick: (name: string) => void) => {
  const el = document.createElement('div'); el.id = 'pk'; document.body.append(el)
  createRoot(el).render(createElement(PickPlaylist, { title: 'T', onPick: pl => onPick(pl.name), onClose: () => {} }))
}
