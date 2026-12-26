/* Liquid Glass aus Druckpunkt, ohne Druckpunkt-Spielereien (Glasfäden, Klänge).
   1) Farbwelt-Hintergrund per Shader in eine Textur, 2) auf den Schirm, 3) jedes .glass/.ind als Linse,
   die den Hintergrund physikalisch bricht. Linsen werden jedes Bild neu im DOM gesucht, damit React frei rendern kann.
   Ohne WebGL2 bleibt das CSS-Glas (Blur) aus theme.css. */
import { GL_BG_FS, GL_COVER_FS, GL_FULL_VS, GL_LENS_FS, GL_LENS_VS, GL_SHADOW_FS } from './shaders'

export const THEMES = {
  color:     { name: 'Farbe',           bg: 0, glow: [1, .55, .22], sw: 'linear-gradient(135deg,#1a6bff,#9b46ff 55%,#ff8a3d)' },
  bw:        { name: 'Schwarz-Weiß',    bg: 1, glow: [1, 1, 1],     sw: 'linear-gradient(135deg,#f4f4f4 50%,#0d0d0d 50%)' },
  sunset:    { name: 'Sonnenuntergang', bg: 4, glow: [1, .7, .25],  sw: 'linear-gradient(180deg,#3d1473,#ee4d85 55%,#ffa33a)' },
  sea:       { name: 'Tiefsee',         bg: 3, glow: [.2, 1, .9],   sw: 'radial-gradient(circle at 40% 30%,#3ff0e0,#04404a 55%,#00141a)' },
  neon:      { name: 'Neon',            bg: 6, glow: [1, .25, .65], sw: 'conic-gradient(#ff3fa4,#1fe6ff,#ff3fa4)' },
  porcelain: { name: 'Porzellan',       bg: 2, glow: [.2, .5, 1],   sw: 'radial-gradient(circle,#1f6fe8 0 26%,#f7f6f1 30% 46%,#1f6fe8 50% 58%,#f7f6f1 62%)', light: 1 },
  aurora:    { name: 'Aurora',          bg: 5, glow: [.3, 1, .65],  sw: 'linear-gradient(180deg,#020510 10%,#9b5cff 45%,#3dffa0 75%,#020510)' },
  mono:      { name: 'Mono Rot',        bg: 1, glow: [1, .23, .28], sw: 'radial-gradient(circle,#ff3b47 0 30%,transparent 34%),linear-gradient(135deg,#f4f4f4 50%,#0d0d0d 50%)' },
} as const
export type ThemeId = keyof typeof THEMES

export const GLASS_SLIDERS = [
  { k: 'refr',  name: 'Lichtbrechung', def: 100, map: (v: number) => v / 50 },
  { k: 'frost', name: 'Milchglas',     def: 0,  map: (v: number) => v / 100 },
  { k: 'disp',  name: 'Regenbogen',    def: 100, map: (v: number) => v / 50 },
  { k: 'gloss', name: 'Glanz',         def: 100, map: (v: number) => v / 50 },
  { k: 'tint',  name: 'Färbung',       def: 0,  map: (v: number) => v / 100 },
] as const
export type GlassKey = typeof GLASS_SLIDERS[number]['k']
export type GlassValues = Record<GlassKey, number>
export const GLASS_DEFAULTS = Object.fromEntries(GLASS_SLIDERS.map(s => [s.k, s.def])) as GlassValues

const T = { bg: 0, glow: [...THEMES.color.glow] as number[], light: 0 }
const G = { refr: 1, frost: 0, disp: 1, gloss: 1, tint: 0 }

/** Nicht sichtbar: ausgeblendet oder in einem zugeklappten <details> (Browser legen dessen Inhalt trotzdem aus – sonst schimmerten die Tropfen durch). */
const hidden = (el: Element) => !!el.closest('[data-hide]') || (!!el.closest('details:not([open])') && !el.closest('details:not([open]) > summary'))

export function applyTheme(id: ThemeId) {
  const t = THEMES[id] ?? THEMES.color
  document.body.dataset.theme = id
  Object.assign(T, { bg: t.bg, glow: [...t.glow], light: 'light' in t ? t.light : 0 })
}
export function applyGlass(v: GlassValues) {
  for (const s of GLASS_SLIDERS) G[s.k] = s.map(v[s.k] ?? s.def)
}

/* Ein gemeinsamer Bild-Takt: Hooks (z. B. Scrollen) laufen vor dem Glas-Zeichnen im selben Frame,
   damit Text und Glas nie gegeneinander verrutschen. */
const hooks = new Set<(dt: number) => void>()
export const onFrame = (f: (dt: number) => void) => { hooks.add(f); return () => { hooks.delete(f) } }
let render: ((now: number) => void) | null = null, lastT = 0
function tick(now: number) {
  const dt = Math.min(.05, (now - lastT) / 1000 || .016); lastT = now
  if (!RM) {   // sanft gedämpft: einmal weich nachschwingen, kein Zittern
    const goal = Math.max(-14, Math.min(14, flow.v * .011)), d = Math.min(.033, Math.max(.001, dt))
    sag.v += (150 * (goal - sag.y) - 13 * sag.v) * d; sag.y += sag.v * d
  }
  flow.shift = Math.abs(sag.y) < .1 ? 0 : sag.y * .8
  hooks.forEach(f => f(dt)); render?.(now)
  requestAnimationFrame(tick)
}

/** Scrollgeschwindigkeit (px/s, positiv = Inhalt wandert nach oben): das Glas hängt dem Inhalt hinterher und schwappt nach (scroll.ts setzt sie).
    y = Scrollstand. shift = Versatz des ganzen Inhalts beim Schwappen: einmal am Scrollbereich statt an jeder Zeile, sonst malt der Browser alle Texte neu. */
export const flow = { v: 0, y: 0, shift: 0 }
// Eine gemeinsame Feder für alle Gläser im Scrollbereich: sie schwappen im selben Takt, statt jedes für sich
const sag = { y: 0, v: 0 }

/** Haptik: kurzes Vibrieren (Android). // shortcut: iPad/iPhone-Safari kennt keine Vibration – dort bleibt es bei der sichtbaren Rückmeldung; kein Ein/Aus-Schalter */
export const buzz = (ms: number | number[]) => { if (!RM) navigator.vibrate?.(ms) }

const radii = new WeakMap<Element, number>()   // getComputedStyle pro Bild und Cover wäre am iPad spürbar
const radiusOf = (el: Element) => { let r = radii.get(el); if (r == null) radii.set(el, r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0); return r }

const RM = matchMedia('(prefers-reduced-motion: reduce)').matches
const FIXED = '[data-fixed], .gs-track, .seg'   // verformbar, aber wandert nicht mit dem Finger
const BAR = '.top, .dock > *'             // Leisten über dem Inhalt: brechen, was darunter durchgleitet
const SQ = 1.95                           // Superellipsen-Ecke braucht mehr Radius, um gleich rund zu wirken
const BIG = '[data-big]'                  // große Flächen: Spur hinter dem Finger statt Dehnen

interface Lens {
  el: HTMLElement; r: [number, boolean] | null; fixed: boolean; big: boolean; follow: boolean; a: number
  dx: number; dy: number; vx: number; vy: number; s: number; sv: number; ax: number; ay: number
  grab: number | null; pend: { id: number; at: number } | null; p0x: number; p0y: number; px: number; py: number; pt: number; fvx: number; fvy: number
  cdx: number; cdy: number; g: number; seen: number
  par: HTMLElement | null; lv: number; thick: number   // umgebendes Glas, Ebene (0 = direkt auf dem Hintergrund), Glasstärke
  sag: number   // Anteil am gemeinsamen Schwappen (px)
  tap: number; out: number; from: DOMRect | null; t0: number; pcx: number; v: number   // Welle seit, Ausblenden, Herausfließen aus der angetippten Zeile, Tempo der Tab-Linse
}
const lenses = new WeakMap<HTMLElement, Lens>()
function lensOf(el: HTMLElement): Lens {
  let L = lenses.get(el)
  if (!L) {
    const par = el.parentElement?.closest<HTMLElement>('.glass') ?? null
    lenses.set(el, L = {
    par, lv: par ? lensOf(par).lv + 1 : el.matches('dialog') ? 5 : el.matches(BAR) ? 3 : 0,
    thick: el.matches('.pill, .iconbtn, .seg-b, .ind') ? .75 : el.matches('.row, .seg, .gs-track') ? 1 : 1.35,
    sag: 0, tap: 0, out: 0, from: null, t0: 0, pcx: 0, v: 0,
    el, r: null, fixed: el.matches(FIXED), big: el.matches(BIG), follow: !el.matches(`${BIG}, .ind, .gs-track`), a: 0,
    dx: 0, dy: 0, vx: 0, vy: 0, s: 0, sv: 0, ax: 0, ay: 0, grab: null, p0x: 0, p0y: 0, px: 0, py: 0, pt: 0, fvx: 0, fvy: 0,
    cdx: 0, cdy: 0, g: 0, seen: -1, pend: null,
    })
  }
  return L
}

/** Lichtreflex folgt dem Finger, Hintergrund wandert leicht mit (auch für das CSS-Glas ohne WebGL). */
const PX = { x: 0, y: 0 }
let lit: Element | null = null
function light(e: PointerEvent) {
  const g = (e.target as Element).closest?.('.glass') as HTMLElement | null
  if (g !== lit) { lit?.classList.remove('lit'); lit = g; g?.classList.add('lit') }
  if (g) { const r = g.getBoundingClientRect(); g.style.setProperty('--mx', e.clientX - r.left + 'px'); g.style.setProperty('--my', e.clientY - r.top + 'px') }
  if (!RM) {
    PX.x = e.clientX / innerWidth * 2 - 1; PX.y = e.clientY / innerHeight * 2 - 1
    const st = document.documentElement.style; st.setProperty('--gx', PX.x.toFixed(2)); st.setProperty('--gy', PX.y.toFixed(2))
  }
}
function unlight(e: PointerEvent) { if (e.pointerType !== 'mouse') { lit?.classList.remove('lit'); lit = null } }

export function initGlass(cv: HTMLCanvasElement) {
  requestAnimationFrame(tick)
  document.addEventListener('pointermove', light); document.addEventListener('pointerdown', light)
  document.addEventListener('pointerup', unlight); document.addEventListener('pointercancel', unlight)
  if (document.documentElement.classList.contains('gl')) return
  const gl = cv.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' })
  if (!gl) return
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s)
    if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s
    console.warn(gl.getShaderInfoLog(s)); return null
  }
  const prog = (vs: string, fs: string, names: string[]) => {
    const a = sh(gl.VERTEX_SHADER, vs), b = sh(gl.FRAGMENT_SHADER, fs)
    if (!a || !b) return null
    const p = gl.createProgram()!; gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(p)); return null }
    return { p, u: Object.fromEntries(names.map(n => [n, gl.getUniformLocation(p, n)])) }
  }
  const pBg = prog(GL_FULL_VS, GL_BG_FS, ['uRes', 'uPar', 'uT', 'uHot', 'uTA', 'uTB', 'uTF', 'uGlow'])
  const pLens = prog(GL_LENS_VS, GL_LENS_FS, ['uRes', 'uR', 'uP', 'uDpr', 'uBg', 'uW', 'uM', 'uNR[0]', 'uNJ[0]', 'uNQ[0]', 'uNG[0]', 'uSag[0]', 'uNN', 'uK', 'uSelf', 'uNB', 'uGlowC', 'uLight', 'uClip', 'uGlass', 'uTint', 'uCov', 'uCovR', 'uLp', 'uMat', 'uTC'])
  const pCov = prog(GL_LENS_VS, GL_COVER_FS, ['uRes', 'uR', 'uM', 'uRad', 'uClip', 'uDpr', 'uImg', 'uScale', 'uA'])
  const pSh = prog(GL_LENS_VS, GL_SHADOW_FS, ['uRes', 'uR', 'uM', 'uRad', 'uDpr', 'uBlur', 'uA', 'uOff', 'uClip', 'uBg'])
  if (!pBg || !pLens || !pCov || !pSh) return
  const U = pLens.u, UB = pBg.u, UC = pCov.u, US = pSh.u

  // Cover-Texturen je Bild-URL. Klappt das Laden nicht (CORS), bleibt das normale <img> sichtbar.
  // Zeilen bekommen eine kleine Textur (192 px), nur das große Player-Cover die volle; die am längsten ungenutzten fliegen raus.
  const covers = new Map<string, { t: WebGLTexture | null; w: number; h: number; ok: boolean | null; used: number }>()
  function coverTex(url: string, big: boolean) {
    const key = (big ? 'L' : 'S') + url
    let e = covers.get(key)
    if (!e) {
      if (covers.size >= 80) {
        const [k, old] = [...covers].reduce((a, b) => b[1].used < a[1].used ? b : a)
        if (old.used < frame - 1) { gl!.deleteTexture(old.t); covers.delete(k); old.ok = false }
      }
      const c = e = { t: null as WebGLTexture | null, w: 1, h: 1, ok: null as boolean | null, used: frame }
      covers.set(key, c)
      const im = new Image(); im.crossOrigin = 'anonymous'
      im.onload = async () => {
        try {
          await im.decode()   // Entpacken neben dem Bild-Takt statt mittendrin
          if (covers.get(key) !== c) return   // inzwischen aussortiert
          let img: TexImageSource = im
          if (!big) {
            const cv = document.createElement('canvas'), f = Math.min(1, 192 / Math.min(im.naturalWidth, im.naturalHeight))
            cv.width = Math.round(im.naturalWidth * f); cv.height = Math.round(im.naturalHeight * f)
            cv.getContext('2d')!.drawImage(im, 0, 0, cv.width, cv.height); img = cv
          }
          const t = gl!.createTexture()!
          gl!.bindTexture(gl!.TEXTURE_2D, t)
          gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, img)
          gl!.generateMipmap(gl!.TEXTURE_2D)   // großes Bild klein gezeichnet: ohne Mipmaps flimmert es
          gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR_MIPMAP_LINEAR)
          gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE)
          gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE)
          Object.assign(c, { t, w: im.naturalWidth, h: im.naturalHeight, ok: true })
        } catch { c.ok = false }
      }
      im.onerror = () => { c.ok = false }
      im.src = url
    }
    e.used = frame
    return e
  }

  /* Lage eines Elements, oder null, wenn es sicher weit weg ist. Weit entfernte messen wir erst wieder, wenn genug
     gescrollt wurde – spätestens alle 8 Bilder, falls sich das Layout geändert hat. So kosten lange Listen kaum mehr als kurze. */
  const far = new WeakMap<Element, { y: number; d: number; f: number }>()
  function near(el: Element) {
    const m = far.get(el)
    if (m && frame < m.f && Math.abs(flow.y - m.y) < m.d) return null
    const r = el.getBoundingClientRect(), d = Math.max(-r.bottom, r.top - h) - h
    if (d > 0) far.set(el, { y: flow.y, d, f: frame + 8 }); else if (m) far.delete(el)
    return d > 0 ? null : r
  }

  // Zwei Bilder im Wechsel: jede Glas-Ebene bricht das Bild mit allen Ebenen darunter (Knopf auf Karte, Leiste über Liste)
  const buf = [0, 1].map(() => {
    const tex = gl.createTexture(), fb = gl.createFramebuffer()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return { tex, fb }
  })
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)

  const grabs = new Map<number, Lens>()
  let tapped: { r: DOMRect; at: number } | null = null   // zuletzt berührte Zeile: neue Karten fließen aus ihr heraus
  document.addEventListener('pointerdown', e => {
    if ((e.target as Element).closest?.('button, a, select, label, [role=tab]')) buzz(7)   // Tippen auf Bedienelemente fühlt sich an wie ein Klick
    const el = (e.target as Element).closest?.('.glass') as HTMLElement | null
    if (!el) return
    const L = lensOf(el), r = el.getBoundingClientRect()
    if (el.matches('.row')) tapped = { r, at: performance.now() }
    L.ax = e.clientX - (r.left + r.width / 2); L.ay = e.clientY - (r.top + r.height / 2)
    L.p0x = L.px = e.clientX; L.p0y = L.py = e.clientY; L.pt = e.timeStamp; L.fvx = L.fvy = 0
    // Noch nicht festhalten: erst wenn der Finger kurz ruht. Wer sofort wischt, scrollt nur – das Glas bleibt ruhig
    L.pend = { id: e.pointerId, at: performance.now() }; grabs.set(e.pointerId, L)
  }, true)
  document.addEventListener('pointermove', e => {
    const L = grabs.get(e.pointerId)
    if (!L) return
    const dt = Math.max(1, e.timeStamp - L.pt)
    L.fvx = L.fvx * .7 + (e.clientX - L.px) / dt * .3; L.fvy = L.fvy * .7 + (e.clientY - L.py) / dt * .3
    L.px = e.clientX; L.py = e.clientY; L.pt = e.timeStamp
    // Wischen scrollt (überall auf dem Bildschirm): Finger bewegt den Inhalt, nicht das Glas
    const far = Math.hypot(L.px - L.p0x, L.py - L.p0y)
    if ((L.pend && far > 6) || (far > 10 && !L.fixed)) { L.pend = null; L.grab = null; grabs.delete(e.pointerId) }
  }, true)
  const release = (e: PointerEvent) => {
    const L = grabs.get(e.pointerId)
    if (!L) return
    grabs.delete(e.pointerId)
    if (L.pend && e.type === 'pointerup') { L.tap = performance.now(); if (tapped) tapped.at = L.tap }
    if (L.pend && e.type === 'pointerup' && !RM) L.sv += L.fixed || L.big ? 7 : 14   // kurzer Tipp: deutliches Nachwabbeln, feste Flächen weniger
    L.pend = null; L.grab = null
  }
  document.addEventListener('pointerup', release, true); document.addEventListener('pointercancel', release, true)

  let w = 0, h = 0, dpr = 1, gx = 0, gy = 0, last = 0, frame = 0
  let tB = T.bg, tA = tB, tF = 1, lightV = T.light; const glow = T.glow.slice()
  const NR = new Float32Array(32), NJ = new Float32Array(32), NQ = new Float32Array(32), NG = new Float32Array(32), NS = new Float32Array(8)

  let cap = 1.5, slow = 0   // 1,5 sieht im Glas aus wie 2 und spart 44 % der Pixel (Schrift ist DOM und bleibt scharf); zu langsames Gerät: Auflösung des Glases stufenweise senken statt ruckeln
  function size() {
    const nd = Math.min(devicePixelRatio || 1, cap)
    const cw = cv.clientWidth, ch = cv.clientHeight
    if (cw === w && ch === h && nd === dpr) return
    w = cw; h = ch; dpr = nd; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr)
    for (const x of buf) {
      gl!.bindTexture(gl!.TEXTURE_2D, x.tex)
      gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, cv.width, cv.height, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, null)
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, x.fb)
      gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, x.tex, 0)
    }
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null)
  }
  function radius(L: Lens, bw2: number, bh2: number) {
    if (!L.r) { const v = getComputedStyle(L.el).borderTopLeftRadius; L.r = [parseFloat(v) || 0, v.endsWith('%')] }
    return Math.min(L.r[1] ? L.r[0] / 100 * Math.min(bw2, bh2) : L.r[0], Math.min(bw2, bh2) / 2)
  }
  const sigOf = (L: Lens, hw: number, hh: number) => L.big ? 60 : Math.min(hw, hh) * .6 + 8
  // Feder pro Linse: festgehalten straff und gedämpft, losgelassen weich und nachschwingend (Wackelpudding)
  function physics(L: Lens, hw: number, hh: number, cx: number, cy: number, dt: number) {
    const held = L.grab !== null, R = Math.min(hw, hh)
    let tx = 0, ty = 0
    if (held && L.fixed) {
      tx = (L.px - L.p0x) * .3; ty = (L.py - L.p0y) * .3
      const m = Math.hypot(tx, ty); if (m > 10) { tx *= 10 / m; ty *= 10 / m }
    } else if (held && L.big) {
      L.ax = L.px - cx; L.ay = L.py - cy
      L.fvx *= .9; L.fvy *= .9
      tx = L.fvx * 40; ty = L.fvy * 40
      const m = Math.hypot(tx, ty); if (m > 38) { tx *= 38 / m; ty *= 38 / m }
    } else if (held) {
      const ex = L.px - L.p0x, ey = L.py - L.p0y, f = .7 / (1 + Math.hypot(ex, ey) / R)   // Gummiband
      tx = ex * f; ty = ey * f
    }
    const k = held ? 520 : 170, c = held ? 40 : 5.2   // losgelassen: weicher und länger nachschwingend
    L.vx += (k * (tx - L.dx) - c * L.vx) * dt; L.dx += L.vx * dt
    L.vy += (k * (ty - L.dy) - c * L.vy) * dt; L.dy += L.vy * dt
    L.sv += (300 * ((held && (!L.big || L.fixed) ? 1 : 0) - L.s) - 6.5 * L.sv) * dt; L.s += L.sv * dt
    if (L.follow) {   // Inhalt schwimmt ein Stück mit
      const fx = L.dx * .45, fy = L.dy * .45
      if (Math.abs(fx - L.cdx) > .1 || Math.abs(fy - L.cdy) > .1) {
        L.cdx = Math.abs(fx) < .1 ? 0 : fx; L.cdy = Math.abs(fy) < .1 ? 0 : fy
        L.el.style.setProperty('--dx', L.cdx.toFixed(1) + 'px'); L.el.style.setProperty('--dy', L.cdy.toFixed(1) + 'px')
      }
    }
  }

  const RED = [1, .3, .27]
  type Item = { el: HTMLElement; L: Lens; hw: number; hh: number; cx: number; cy: number; rad: number; bev: number; S: number; ext: number; a: number; clip: DOMRect | null; thin: boolean }
  const NONE = [-1e5, -1e5, 1e5, 1e5]
  const clipOf = (c: DOMRect | null) => c ? [c.left * dpr, c.top * dpr, c.right * dpr, c.bottom * dpr] : NONE

  function draw(now: number) {
    const ms = now - last
    if (ms < 200) slow = slow * .97 + ms * .03
    if (slow > 18.5 && cap > 1 && frame > 120) { cap = cap > 1.25 ? 1.25 : 1; slow = 16 }   // 60 Bilder/s = 16,7 ms
    size(); frame++
    const dt = RM ? 1 : Math.min(.033, Math.max(.001, (now - last) / 1000 || .016)); last = now
    gx += (PX.x - gx) * .05; gy += (PX.y - gy) * .05
    if (T.bg !== tB) { tA = tB; tB = T.bg; tF = 0 }   // neue Farbwelt: weich überblenden
    tF = RM ? 1 : Math.min(1, tF + dt * 1.4)
    for (let i = 0; i < 3; i++) glow[i] += (T.glow[i] - glow[i]) * (RM ? 1 : .08)
    lightV += (T.light - lightV) * (RM ? 1 : .08)

    gl!.disable(gl!.BLEND)
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, buf[0].fb); gl!.viewport(0, 0, cv.width, cv.height)
    gl!.useProgram(pBg!.p)
    gl!.uniform2f(UB.uRes, cv.width, cv.height); gl!.uniform2f(UB.uPar, gx, gy)
    gl!.uniform1f(UB.uT, RM ? 0 : now / 1000); gl!.uniform1f(UB.uHot, 0); gl!.uniform1i(UB.uTA, tA); gl!.uniform1i(UB.uTB, tB)
    gl!.uniform1f(UB.uTF, tF * tF * (3 - 2 * tF)); gl!.uniform3f(UB.uGlow, glow[0], glow[1], glow[2])
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)

    const clips = new Map<Element, DOMRect>()
    const clipFor = (el: Element) => {   // Scrollbereich: außerhalb kein Glas, am Rand weicher Verlauf
      const sc = el.parentElement?.closest('.scroll'); if (!sc) return null
      let c = clips.get(sc); if (!c) { c = sc.getBoundingClientRect(); clips.set(sc, c) }
      return c
    }
    const dlg = document.querySelector('dialog[open]')

    // 1) alle sichtbaren Gläser einsammeln und ihre Federn rechnen, nach Ebenen sortiert
    const levels: Item[][] = []
    for (const el of document.querySelectorAll<HTMLElement>('.glass, .ind')) {
      let r = near(el)
      if (!r || r.width < 2 || r.height < 2 || r.bottom < -40 || r.top > h + 40 || r.right < -40 || r.left > w + 40 || hidden(el)) continue
      const L = lensOf(el), pl = L.par && lensOf(L.par), clip = clipFor(el)
      if (L.seen !== frame - 1) {   // neu sichtbar: weich einblenden
        L.a = 0; L.out = 0; L.pcx = r.left + r.width / 2; L.v = 0
        L.from = !RM && !L.lv && clip && tapped && performance.now() - tapped.at < 450 ? tapped.r : null; L.t0 = now
      }
      L.seen = frame
      L.a = RM ? 1 : Math.min(1, L.a + dt / .38)
      L.out = el.dataset.out != null ? Math.min(1, L.out + dt / .28) : 0
      if (L.from) {   // Karte fließt aus der angetippten Zeile an ihren Platz
        const t = Math.min(1, (now - L.t0) / 420), e = 1 - Math.pow(1 - t, 3), f = L.from, m = (a: number, b: number) => a + (b - a) * e
        r = new DOMRect(m(f.left, r.left), m(f.top, r.top), m(f.width, r.width), m(f.height, r.height))
        if (t >= 1) L.from = null
      }
      let hw = r.width / 2, hh = r.height / 2; const cx = r.left + hw, cy = r.top + hh - (clip && !L.lv ? flow.shift : 0)   // die Linse schwappt selbst (sag), der Versatz gilt nur dem Inhalt
      if (el.className === 'ind') {   // Tab-Linse zieht sich beim Wechseln wie ein Tropfen in die Länge
        L.v += ((cx - L.pcx) / dt - L.v) * .4; L.pcx = cx
        const st = RM ? 0 : Math.min(26, Math.abs(L.v) * .03); hw += st; hh -= st * .22
      }
      if (L.pend && performance.now() - L.pend.at > 110) { L.grab = L.pend.id; L.pend = null }   // Finger ruht: jetzt festhalten
      L.sag = clip && !L.lv ? sag.y * (hh > 90 ? .5 : 1) : 0   // Knöpfe auf einer Karte wandern mit dem Inhalt
      if (!RM) physics(L, hw, hh, cx, cy, dt)
      const S = 1 + (L.fixed ? .03 : .09) * L.s, rad = Math.min(radius(L, r.width, r.height) * SQ, hw, hh)
      const bev = Math.max(7, Math.min(17, Math.min(hw, hh) * .5, rad * .6) * L.thick)   // schmaler als die Eckenrundung, sonst entstehen Gehrungen wie am Bilderrahmen
      const off = (el as HTMLButtonElement).disabled || el.dataset.dim
      const a = L.a * L.a * (3 - 2 * L.a) * (1 - Math.max(L.out, pl ? pl.out : 0)) * (off ? .4 : 1) * (dlg && !dlg.contains(el) ? .45 : 1)
      ;(levels[L.lv] ??= []).push({ el, L, hw, hh, cx, cy, rad, bev, S, ext: Math.hypot(L.dx, L.dy) + Math.abs(L.sag) + Math.max(hw, hh) * Math.abs(S - 1), a, clip, thin: el.matches('.pill, .iconbtn') })
    }

    // 2) Cover nach der Ebene ihres Glases: sie liegen direkt unter ihm und werden von ihm gebrochen
    const covs: HTMLElement[][] = []
    for (const el of document.querySelectorAll<HTMLElement>('.cover[data-src]')) {
      const r = near(el)
      if (!r || r.width < 2 || r.bottom < -h || r.top > 2 * h) continue   // erst laden, wenn das Cover höchstens einen Bildschirm entfernt ist
      const e = coverTex(el.dataset.src!, r.width > 120)
      if (e.ok === false) { el.dataset.gl = '0'; continue }
      if (!e.t) { delete el.dataset.gl; continue }
      if (r.bottom < 0 || r.top > h || hidden(el)) continue
      const g = el.closest<HTMLElement>('.glass'); (covs[g ? lensOf(g).lv : 0] ??= []).push(el)
    }
    const drawCovers = (list: HTMLElement[]) => {
      gl!.useProgram(pCov!.p)
      gl!.uniform2f(UC.uRes, cv.width, cv.height); gl!.uniform1f(UC.uM, 0); gl!.uniform1f(UC.uDpr, dpr); gl!.uniform1i(UC.uImg, 0)
      for (const el of list) {
        const r = el.getBoundingClientRect(), e = coverTex(el.dataset.src!, r.width > 120)
        const box = r.width / r.height, img = e.w / e.h
        const glass = el.closest<HTMLElement>('.glass'), gL = glass && lensOf(glass), gp = gL?.par && lensOf(gL.par)
        const a = gL ? gL.a * (1 - Math.max(gL.out, gp ? gp.out : 0)) : 1   // blendet mit seinem Glas ein und aus
        gl!.bindTexture(gl!.TEXTURE_2D, e.t)
        gl!.uniform4f(UC.uR, (r.left + r.width / 2) * dpr, (r.top + r.height / 2) * dpr, r.width / 2 * dpr, r.height / 2 * dpr)
        gl!.uniform1f(UC.uRad, Math.min(radiusOf(el) * SQ, r.width / 2) * dpr)
        gl!.uniform2f(UC.uScale, img > box ? box / img : 1, img > box ? 1 : img / box)
        gl!.uniform4fv(UC.uClip, clipOf(clipFor(el)))
        gl!.uniform1f(UC.uA, a * a * (3 - 2 * a) * (dlg && !dlg.contains(el) ? .45 : 1))
        gl!.drawArrays(gl!.TRIANGLES, 0, 6)
        if (el.dataset.gl !== '1') el.dataset.gl = '1'
      }
    }

    // Eine Lichtquelle für alle: wandert langsam über den oberen Rand und folgt ein wenig dem Finger
    const lt = RM ? 0 : now / 1000, lx = w * (.3 + .28 * Math.sin(lt * .11) + gx * .15), ly = h * (-.12 + .06 * Math.sin(lt * .07))
    gl!.useProgram(pLens!.p)
    gl!.uniform2f(U.uRes, cv.width, cv.height); gl!.uniform1f(U.uDpr, dpr); gl!.uniform1i(U.uBg, 0)
    gl!.uniform3f(U.uGlowC, glow[0], glow[1], glow[2]); gl!.uniform1f(U.uLight, lightV); gl!.uniform3f(U.uLp, lx * dpr, ly * dpr, lt * .012 % 1)
    gl!.uniform1f(U.uK, 14 * dpr); gl!.uniform1i(U.uSelf, 0); gl!.uniform1i(U.uNB, 0)

    const copy = (from: WebGLFramebuffer | null, to: WebGLFramebuffer | null) => {
      gl!.bindFramebuffer(gl!.READ_FRAMEBUFFER, from); gl!.bindFramebuffer(gl!.DRAW_FRAMEBUFFER, to)
      gl!.blitFramebuffer(0, 0, cv.width, cv.height, 0, 0, cv.width, cv.height, gl!.COLOR_BUFFER_BIT, gl!.NEAREST)
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, to)
    }
    const moving = (x: Item) => Math.abs(x.L.dx) + Math.abs(x.L.dy) + Math.abs(x.L.s) * 10 > .6
    const shadow = (x: Item) => {
      const blur = (x.thin ? 9 : x.L.thick > 1 ? 24 : 17), vx = x.cx - lx, vy = x.cy - ly, n = Math.hypot(vx, vy) || 1, o = blur * .55
      gl!.uniform4f(US.uR, x.cx * dpr, (x.cy + x.L.sag * .6) * dpr, x.hw * dpr, x.hh * dpr); gl!.uniform1f(US.uM, (blur * 2) * dpr)
      gl!.uniform1f(US.uRad, x.rad * .6 * dpr); gl!.uniform1f(US.uBlur, blur * dpr); gl!.uniform1f(US.uA, x.a * (.5 - .3 * lightV))
      gl!.uniform2f(US.uOff, vx / n * o * dpr, vy / n * o * dpr); gl!.uniform4fv(US.uClip, clipOf(x.clip))
      gl!.drawArrays(gl!.TRIANGLES, 0, 6)
    }
    const lens = (x: Item, all: Item[]) => {
      const { el, L, hw, hh, cx, cy } = x, off = (el as HTMLButtonElement).disabled
      L.g = el.classList.contains('down') ? 1 : L.g * .94
      // Verschmelzen: nur Knöpfe in Bewegung mit direkten Nachbarn (in Ruhe kostet es nichts)
      const near = x.thin && !RM ? all.filter(y => y !== x && y.thin && Math.abs(y.cx - cx) - y.hw - hw < 16 && Math.abs(y.cy - cy) - y.hh - hh < 16 && (moving(x) || moving(y))).slice(0, 7) : []
      ;[x, ...near].forEach((y, i) => {
        NR.set([y.cx * dpr, y.cy * dpr, y.hw * dpr, y.hh * dpr], i * 4); NJ.set([y.L.ax * dpr, y.L.ay * dpr, y.L.dx * dpr, y.L.dy * dpr], i * 4)
        NQ.set([y.rad * dpr, y.S, sigOf(y.L, y.hw, y.hh) * dpr, y.bev * dpr], i * 4); NG.set([y.cx * dpr, y.cy * dpr, y.L.g, 0], i * 4); NS[i] = y.L.sag * dpr
      })
      gl!.uniform1i(U.uNN, 1 + near.length)
      gl!.uniform4fv(U['uNR[0]'], NR); gl!.uniform4fv(U['uNJ[0]'], NJ); gl!.uniform4fv(U['uNQ[0]'], NQ); gl!.uniform4fv(U['uNG[0]'], NG); gl!.uniform1fv(U['uSag[0]'], NS)
      const cov = el.querySelector<HTMLElement>('.cover[data-gl="1"]')   // Cover direkt unter diesem Glas: dort kaum Brechung
      if (cov && cov.closest('.glass') === el) {
        const q = cov.getBoundingClientRect()
        gl!.uniform4f(U.uCov, (q.left + q.width / 2) * dpr, (q.top + q.height / 2) * dpr, q.width / 2 * dpr, q.height / 2 * dpr)
        gl!.uniform1f(U.uCovR, radiusOf(cov) * dpr)
      } else gl!.uniform4f(U.uCov, 0, 0, 0, 0)
      const c = el.classList, red = c.contains('danger'), full = c.contains('hot') || el.className === 'ind'
      const age = (performance.now() - L.tap) / 1000, wave = L.tap && age < 1.1 && !RM ? .42 * Math.exp(-age * 3.4) : 0   // Welle läuft vom Finger aus
      const press = Math.max(0, Math.min(1, L.s)) * (L.grab !== null ? 1 : 0)
      gl!.uniform4f(U.uW, L.ax * dpr, L.ay * dpr, age * 380 * dpr, wave)
      gl!.uniform4f(U.uGlass, G.refr * (1 + .5 * press), Math.min(1, G.frost * (L.lv === 3 || el === dlg ? 2 : 1)), G.disp, G.gloss)
      gl!.uniform1f(U.uTint, G.tint)
      gl!.uniform4f(U.uMat, off ? 0 : full ? .15 : red ? .15 : el.hasAttribute('data-accent') ? .05 : 0, press, x.thin && !full ? .8 : 1, x.thin ? 1 : L.lv === 3 ? .6 : el === dlg ? .4 : .8)
      if (red) gl!.uniform3f(U.uTC, RED[0], RED[1], RED[2]); else gl!.uniform3f(U.uTC, glow[0], glow[1], glow[2])
      gl!.uniform4f(U.uR, cx * dpr, cy * dpr, hw * dpr, hh * dpr)
      gl!.uniform3f(U.uP, x.rad * dpr, x.bev * dpr, x.a)
      gl!.uniform4fv(U.uClip, clipOf(x.clip))
      gl!.uniform1f(U.uM, (x.ext + (near.length ? 14 : 4)) * dpr)
      gl!.drawArrays(gl!.TRIANGLES, 0, 6)
    }

    // 3) Ebene für Ebene zeichnen: jede bricht das Bild aller Ebenen darunter
    gl!.activeTexture(gl!.TEXTURE0)
    let src = 0
    for (let k = 0; k < Math.max(levels.length, covs.length); k++) {
      if (covs[k]) { gl!.enable(gl!.BLEND); gl!.bindFramebuffer(gl!.FRAMEBUFFER, buf[src].fb); drawCovers(covs[k]) }
      const list = levels[k]
      if (!list) continue
      copy(buf[src].fb, buf[1 - src].fb)
      gl!.bindTexture(gl!.TEXTURE_2D, buf[src].tex); gl!.enable(gl!.BLEND)
      gl!.useProgram(pSh!.p); gl!.blendFunc(gl!.ONE, gl!.ONE_MINUS_SRC_ALPHA)
      gl!.uniform2f(US.uRes, cv.width, cv.height); gl!.uniform1f(US.uDpr, dpr); gl!.uniform1i(US.uBg, 0)
      list.forEach(shadow)
      gl!.blendFunc(gl!.SRC_ALPHA, gl!.ONE_MINUS_SRC_ALPHA); gl!.useProgram(pLens!.p)
      list.forEach(x => lens(x, list))
      src = 1 - src
    }
    gl!.disable(gl!.BLEND)
    copy(buf[src].fb, null)
  }
  document.documentElement.classList.add('gl')
  render = draw
}
