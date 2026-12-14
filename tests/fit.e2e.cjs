// Start: npx vite --port 5173, dann: node tests/fit.e2e.cjs (Playwright). Erwartet: ok=true
const { chromium } = require('playwright')
;(async () => {
  const b = await chromium.launch(), p = await b.newPage()
  p.on('pageerror', e => console.log('PAGEERR', e.message))
  await p.goto('http://localhost:5173/musikclient/')
  const r = await p.evaluate(async () => {
    const { db, kv } = await import('/musikclient/src/data/db.ts')
    const { findFits, sortPlan } = await import('/musikclient/src/features/fit.ts')
    const d = await db
    for (const s of ['playlists', 'tracks', 'profiles', 'choices', 'sound']) await d.clear(s)
    await kv.del('aiExtra'); await kv.del('geminiKey'); await kv.del('groqKey')
    const T = (id, a, y = 2000) => ({ id, uri: 'spotify:track:' + id, name: id, artists: [a], artistIds: [a], album: 'x', year: y })
    const pl = (id, name) => ({ id, name, description: '', snapshot_id: '', owner: 'me', ownedByMe: true, collaborative: false, total: 0 })
    const rock = [T('r1', 'A'), T('r2', 'A'), T('r3', 'B'), T('r4', 'B')], pop = [T('p1', 'C'), T('p2', 'C'), T('p3', 'D'), T('p4', 'A')]   // p4 gehört eigentlich zu Rock
    for (const [id, n, t] of [['R', 'Rock', rock], ['P', 'Pop', pop]]) { await d.put('playlists', pl(id, n)); await d.put('tracks', { id, tracks: t }) }
    const fits = await findFits(await d.get('playlists', 'R'))
    const plan = await sortPlan(await d.get('playlists', 'P'))
    return { fits: fits.map(f => f.track.id), plan: plan.map(x => [x.track.id, x.to.map(t => t.playlist.id)]) }
  })
  console.log(JSON.stringify(r)); console.log('ok=' + (r.fits[0] === 'p4' && r.plan.length === 1 && r.plan[0][0] === 'p4' && r.plan[0][1][0] === 'R'))
  await b.close()
})()
