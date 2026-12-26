// Start: npx vite --port 5173, dann: node tests/move.e2e.cjs. Erwartet: ok=true
const { chromium } = require('playwright')
;(async () => {
  const b = await chromium.launch(), p = await b.newPage(), calls = []
  p.on('pageerror', e => console.log('PAGEERR', e.message))
  await p.route(/^https:\/\/api\.spotify\.com\/.*/, r => { calls.push(r.request().method() + ' ' + new URL(r.request().url()).pathname); r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }) })
  await p.goto('http://localhost:5173/musikclient/')
  const r = await p.evaluate(async () => {
    const { db, kv } = await import('/musikclient/src/data/db.ts'); const d = await db
    await kv.set('tokens', { access: 'x', refresh: 'y', expires: Date.now() + 1e9 })
    for (const s of ['playlists', 'tracks', 'choices']) await d.clear(s)
    await kv.del('daily')
    const T = (id, n, a = 'A') => ({ id, uri: 'spotify:track:' + id, name: n, artists: [a], artistIds: [a], album: 'x', year: 2000 })
    const pl = (id, name) => ({ id, name, description: '', snapshot_id: '', owner: 'me', ownedByMe: true, collaborative: false, total: 0 })
    for (const [id, n, t] of [['Q', 'Quelle', [T('s1', 'Eins'), T('s2', 'Zwei'), T('s3', 'Drei')]], ['M', 'Main', [T('m1', 'Eins - Remastered 2011')]]]) { await d.put('playlists', pl(id, n)); await d.put('tracks', { id, tracks: t }) }
    const { choose } = await import('/musikclient/src/features/suggest.ts'), { progress } = await import('/musikclient/src/features/fit.ts'), o = await import('/musikclient/src/features/organize.ts')
    await o.saveOrg(o.setCat(await o.getOrg(), ['Q'], 'source'))
    const Q = await d.get('playlists', 'Q'), M = await d.get('playlists', 'M')
    const n = async id => (await d.get('tracks', id)).tracks.map(t => t.id).join()
    const out = { p0: await progress(Q) }
    const s2 = (await d.get('tracks', 'Q')).tracks[1]
    const undo = await choose(s2, M, [], Q)            // verschieben
    out.moved = [await n('Q'), await n('M'), await o.getDaily(), (await progress(Q)).sorted]
    await undo()                                       // rückgängig
    out.undone = [await n('Q'), await n('M'), await o.getDaily(), (await d.getAll('choices')).length]
    let dialogs = 0; const iv = setInterval(() => { const x = document.querySelector('dialog[open] button[type=button]'); if (x) { dialogs++; x.click() } }, 50)   // Glas-Dialog abbrechen
    try { await choose((await d.get('tracks', 'Q')).tracks[0], M, [], Q); out.dupe = 'kein Abbruch' } catch (e) { out.dupe = e.message }   // andere Version: Dialog → Abbruch
    clearInterval(iv); out.dialogs = dialogs
    out.afterDupe = await n('Q')
    return out
  })
  console.log(JSON.stringify(r), calls.join(' | ')); 
  const ok = r.p0.sorted === 0 && r.moved[0] === 's1,s3' && r.moved[1] === 'm1,s2' && r.moved[2] === 1 && r.moved[3] === 0 && r.undone[0] === 's1,s3,s2' && r.undone[1] === 'm1' && r.undone[2] === 0 && r.undone[3] === 0 && r.dupe === 'Nicht hinzugefügt.' && r.dialogs === 1 && r.afterDupe === 's1,s3,s2' && calls.includes('DELETE /v1/playlists/Q/items')
  console.log('ok=' + ok); await b.close()
})()
