// Start: npx vite --port 5173, dann: node tests/preview2.e2e.cjs (dauert ~2 min). Erwartet: ok=true
// 1) Probe 2 direkt nach Probe 1: danach kommt die echte Musik zurück, nicht der Probe-Song
// 2) „Weiterlaufen“: kein automatisches Ende; Stopp bringt die Musik zurück
const { chromium } = require('playwright')
const OLD = '{"is_playing":true,"progress_ms":12345,"item":{"uri":"spotify:track:old"},"context":{"uri":"spotify:playlist:PL"}}'
const PROBE = '{"is_playing":true,"progress_ms":70000,"item":{"uri":"spotify:track:abc"}}'
;(async () => {
  const b = await chromium.launch(), p = await b.newPage(), plays = [], times = []; let n = 0
  await p.route(/^https:\/\/api\.spotify\.com\/.*/, r => {
    const rq = r.request(), u = rq.url(), j = body => r.fulfill({ status: 200, contentType: 'application/json', body })
    if (rq.method() === 'PUT' && u.includes('/me/player/play')) { plays.push(rq.postData()); times.push(Date.now()) }
    if (u.endsWith('/v1/me/player') && rq.method() === 'GET') return j(n++ === 0 ? OLD : PROBE)   // danach sieht Spotify nur noch die Probe
    if (u.includes('/tracks/short')) return j('{"duration_ms":22000}')
    if (u.includes('/tracks/')) return j('{"duration_ms":200000}')
    r.fulfill({ status: 204 })
  })
  await p.goto('http://localhost:5173/musikclient/')
  await p.evaluate(async () => { const { kv } = await import('/musikclient/src/data/db.ts'); await kv.set('tokens', { access: 'x', refresh: 'y', expires: Date.now() + 1e9 }); window.P = await import('/musikclient/src/spotify/player.ts') })
  await p.evaluate(() => new Promise(res => window.P.preview('spotify:track:abc', res, .25)))        // Probe 1 bis Ende (15 s)
  await p.evaluate(() => new Promise(res => window.P.preview('spotify:track:abc', res, .55)))        // Probe 2 sofort danach
  await p.waitForTimeout(1000)
  const restores = plays.filter(x => x.includes('context_uri'))
  const lastOk = restores.length === 2 && restores.every(x => x.includes('spotify:track:old') && x.includes('12345'))
  const before = plays.length
  await p.evaluate(async () => { await window.P.preview('spotify:track:abc', () => { window.__end = true }, .25); window.P.keepPreview(() => {}) })
  await p.waitForTimeout(17000)
  const noAuto = plays.length === before + 1 && !(await p.evaluate(() => window.__end))
  await p.evaluate(() => window.P.stopPreview()); await p.waitForTimeout(500)
  const back = plays.at(-1).includes('spotify:track:old')
  // 3) Weiterlaufen bis der Song durch ist: dann kommt die Musik von selbst zurück
  const b2 = plays.length
  await p.evaluate(async () => { await window.P.preview('spotify:track:short', () => {}, .25); window.P.keepPreview(() => {}) })
  await p.waitForTimeout(21000)
  const atEnd = plays.length === b2 + 2 && plays.at(-1).includes('spotify:track:old')
  // 4) Zwei Proben fast gleichzeitig (Probe 2 während Probe 1 noch startet): die Musik darf nicht mitten in Probe 2 zurückkommen
  const b3 = plays.length
  await p.evaluate(async () => { window.P.preview('spotify:track:abc', () => {}, .25); await new Promise(r => setTimeout(r, 300)); await window.P.preview('spotify:track:abc', () => {}, .55) })
  const t2 = times.at(-1) ?? 0
  await p.waitForTimeout(17500)
  const restore = times.slice(b3).findIndex((t, i) => plays[b3 + i].includes('context_uri'))
  const race = restore >= 0 && times[b3 + restore] - t2 > 13000
  // 5) „Weiterlaufen“ noch während des Starts gedrückt: kein 15-s-Ende
  const b4 = plays.length
  await p.evaluate(async () => { const x = window.P.preview('spotify:track:abc', () => {}, .25); await new Promise(r => setTimeout(r, 300)); window.P.keepPreview(() => {}); await x })
  await p.waitForTimeout(16500)
  const early = plays.length === b4 + 1
  await p.evaluate(() => window.P.stopPreview())
  console.log(JSON.stringify({ early, lastOk, noAuto, back, atEnd, race, restores: restores.length })); console.log('ok=' + (lastOk && noAuto && back && atEnd && race && early)); await b.close()
})()
