// Start: npx vite --port 5173, dann: node tests/backup.e2e.cjs (Playwright). Erwartet: same=true, s1=200, nCh=1, vier Fehlermeldungen.
const { chromium } = require('playwright')
;(async () => {
  const b = await chromium.launch(), p = await b.newPage()
  p.on('pageerror', e => console.log('PAGEERR', e.message))
  await p.goto('http://localhost:5173/musikclient/')
  const r = await p.evaluate(async () => {
    const { db, kv } = await import('/musikclient/src/data/db.ts')
    const { buildBackup, parseBackup, applyBackup } = await import('/musikclient/src/data/backup.ts')
    const d = await db
    for (const s of ['playlists','tracks','profiles','choices','sound']) await d.clear(s)
    await d.put('playlists', { id: 'p1', name: 'A' }); await d.put('sound', { id: 's1', at: 5, tempo: 100 })
    await d.add('choices', { trackId: 't', artistIds: [], playlistId: 'p1', suggested: [], at: 1 })
    await kv.set('notes', { p1: 'regel' }); await kv.set('excluded', ['x'])
    const strip = o => { const c = JSON.parse(JSON.stringify(o)); delete c.at; return JSON.stringify(c) }
    const text = JSON.stringify(await buildBackup()), a = strip(parseBackup(text))
    // Ersetzen auf verändertem Stand → identisch
    await d.put('playlists', { id: 'p2', name: 'B' }); await kv.set('notes', {})
    await applyBackup(parseBackup(text), 'replace')
    const same = strip(await buildBackup()) === a
    // Zusammenführen: neuerer Sound gewinnt, lokal ältere nicht, choices ohne Duplikate
    await d.put('sound', { id: 's1', at: 9, tempo: 200 })
    await applyBackup(parseBackup(text), 'merge')
    const s1 = await d.get('sound', 's1'), nCh = (await d.getAll('choices')).length
    // kaputt
    const errs = []
    for (const bad of ['{kaputt', '{"app":"x"}', '{"app":"musikclient","version":9,"playlists":[]}', '{"app":"musikclient","version":1,"playlists":{}}']) { try { parseBackup(bad); errs.push('OK?!') } catch (e) { errs.push(e.message) } }
    return { same, s1: s1.tempo, nCh, errs, kvNotes: await kv.get('notes') }
  })
  console.log(JSON.stringify(r, null, 1)); await b.close()
})()
