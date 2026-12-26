/* Kleine gemeinsame Bausteine der Oberfläche. */
import { createPortal } from 'react-dom'

const ICONS = {
  play: <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />, stop: <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />,
  x: <path d="M7 7l10 10M17 7L7 17" />, check: <path d="M5 12.5l4.5 4.5L19 7.5" />, plus: <path d="M12 5v14M5 12h14" />,
  back: <path d="M15 5l-7 7 7 7" />, next: <path d="M9 5l7 7-7 7" />, out: <path d="M8 16L17 7M9 7h8v8" />,
  folder: <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />,
  loop: <path d="M12 12c-2-3-3.6-4-5.3-4a4 4 0 0 0 0 8c1.700 0 3.300-1 5.300-4s3.600-4 5.300-4a4 4 0 0 1 0 8c-1.700 0-3.300-1-5.300-4z" />,
}
export const Icon = ({ n }: { n: keyof typeof ICONS }) => <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">{ICONS[n]}</svg>

/** „1 Playlist“, „2 Playlists“ */
export const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** Umschaltleiste: genau eine Option aktiv, sie ist gefülltes Glas. */
export function Seg<T extends string | number | boolean>({ label, options, value, onChange, disabled }: { label: string; options: [T, React.ReactNode][]; value: T | undefined; onChange: (v: T) => void; disabled?: boolean }) {
  return <div className="seg glass" role="group" aria-label={label}>{options.map(([v, l]) =>
    <button key={String(v)} className={'seg-b' + (v === value ? ' glass hot' : '')} aria-pressed={v === value} disabled={disabled} onClick={() => onChange(v)}>{l}</button>)}</div>
}

/** Fortschrittsbalken mit Beschriftung */
export const Bar = ({ label, n, of, note }: { label: string; n: number; of: number; note?: string }) => <div className="bar">
  <div className="bar-head"><span>{label}</span><b>{n} / {of}</b></div>
  <div className="prog" role="progressbar" aria-label={label} aria-valuenow={n} aria-valuemin={0} aria-valuemax={of} style={{ '--v': of ? Math.min(1, n / of) : 0 } as React.CSSProperties}><span /></div>
  {note && <small>{note}</small>}
</div>

/** Erklärtext: ein Satz sichtbar, der Rest zum Aufklappen */
export const Info = ({ lead, children }: { lead: string; children: React.ReactNode }) => <details className="info">
  <summary>{lead} <span className="more">Mehr</span></summary><p>{children}</p></details>

/** Zurück-Knopf in der Kopfleiste: bleibt beim Scrollen erreichbar */
export const Back = ({ label, onClick }: { label: string; onClick: () => void }) => createPortal(
  <button className="pill glass mini" onClick={onClick}><Icon n="back" />{label}</button>, document.getElementById('back')!)

/** Glas-Dialog statt prompt()/confirm(). Mit `value` ein Textfeld. Ergebnis: Text (bzw. '') bei OK, null bei Abbruch. */
export function ask(text: string, o: { value?: string; ok?: string; danger?: boolean } = {}): Promise<string | null> {
  return new Promise(done => {
    const d = document.createElement('dialog'), form = document.createElement('form'), h = document.createElement('p'), row = document.createElement('div')
    d.className = 'panel glass dlg'; form.method = 'dialog'; h.textContent = text; h.id = 'dlg-t'; d.setAttribute('aria-labelledby', h.id); row.className = 'actions grid'
    const btn = (label: string, value: string, cls: string) => { const b = document.createElement('button'); b.className = 'pill glass ' + cls; b.textContent = label; b.value = value; return b }
    const input = o.value != null ? Object.assign(document.createElement('input'), { className: 'field', value: o.value }) : null
    input?.setAttribute('aria-labelledby', h.id)
    const no = btn('Abbrechen', '', ''); no.type = 'button'; no.onclick = () => d.close('')   // type=button: Enter im Feld löst OK aus
    row.append(no, btn(o.ok ?? 'OK', 'ok', o.danger ? 'danger' : 'hot'))
    form.append(h, ...(input ? [input] : []), row); d.append(form); document.body.append(d)
    d.onclose = () => { d.remove(); done(d.returnValue === 'ok' ? input?.value.trim() ?? '' : null) }
    d.showModal(); input?.select()
  })
}
