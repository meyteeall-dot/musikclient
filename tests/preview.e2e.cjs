// Start: npx vite --port 5173, dann: node tests/preview.e2e.cjs. Erwartet: ok=true (Probe mit position_ms, nach 15 s Fortsetzen von Playlist/Song/Stelle)
const { chromium } = require('playwright')
;(async () => {
  const b = await chromium.launch(), p = await b.newPage(), calls = []; let n = 0
  await p.route(/^https:\/\/api\.spotify\.com\/.*/, r => { calls.push(r.request().method() + ' ' + new URL(r.request().url()).pathname + ' ' + (r.request().postData() ?? '')); r.request().url().endsWith('/v1/me/player') && r.request().method() === 'GET' ? (n++ === 0 ? r.fulfill({ status: 200, contentType: 'application/json', body: '{"is_playing":true,"progress_ms":12345,"item":{"uri":"spotify:track:old"},"context":{"uri":"spotify:playlist:PL"}}' }) : r.fulfill({ status: 200, contentType: 'application/json', body: '{"is_playing":true,"progress_ms":0,"item":{"uri":"spotify:track:abc"}}' }))   /* Gerät startet bei 0:00 */ : r.request().url().includes('/tracks/') ? r.fulfill({ status: 200, contentType: 'application/json', body: '{"duration_ms":200000}' }) : r.fulfill({ status: 204 }) })
  await p.goto('http://localhost:5173/musikclient/')
  await p.evaluate(async () => {
    const { kv } = await import('/musikclient/src/data/db.ts'); await kv.set('tokens', { access: 'x', refresh: 'y', expires: Date.now() + 1e9 })
    const { preview } = await import('/musikclient/src/spotify/player.ts'); window.__ended = false
    await preview('spotify:track:abc', () => { window.__ended = true })
  })
  await p.waitForFunction(() => window.__ended, null, { timeout: 40000 })
  await p.waitForTimeout(500)
  console.log(calls.join('\n')); console.log('ok=' + (calls.some(c => c.startsWith('PUT /v1/me/player/play') && c.includes('"position_ms":70000')) && calls.some(c => c.startsWith('PUT /v1/me/player/seek')) && calls.some(c => c.includes('"context_uri":"spotify:playlist:PL"') && c.includes('"offset":{"uri":"spotify:track:old"}') && c.includes('"position_ms":12345'))))
  await b.close()
})()
