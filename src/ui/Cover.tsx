/* Cover unter dem Glas: Mit WebGL zeichnet glass/engine.ts das Bild (data-src) ins Hintergrundbild,
   die Glaslinse bricht es; das <img> dient dann nur noch als Platzhalter (data-gl="1" blendet es aus).
   Ohne WebGL oder wenn das Bild nicht als Textur geladen werden darf, bleibt das <img> sichtbar. */

import { Icon } from './Kit'

export function Cover({ url }: { url?: string }) {
  return <span className="cover" data-src={url}>{url && <img src={url} alt="" loading="lazy" draggable={false} />}</span>
}

/** Glaszeile mit Cover, Titel und Unterzeilen; als Knopf, wenn onClick da ist. */
export function CoverRow(p: { image?: string; folder?: boolean; selected?: boolean; disabled?: boolean; title: string; sub?: React.ReactNode; extra?: React.ReactNode; accent?: boolean; onClick?: () => void }) {
  const Tag = p.onClick ? 'button' : 'div'
  return <Tag className={'row glass' + (p.accent ? ' accent' : '') + (p.selected ? ' sel' : '')} data-accent={p.accent || p.folder || p.selected || undefined} aria-pressed={p.selected} disabled={p.onClick && p.disabled} onClick={p.onClick}>
    {p.folder ? <span className="cover folder"><Icon n="folder" /></span> : <Cover url={p.image} />}
    <span className="meta"><b>{p.title}</b>{p.sub && <small>{p.sub}</small>}{p.extra}</span>
    {p.selected != null && <span className="pick">{p.selected && <Icon n="check" />}</span>}
  </Tag>
}
