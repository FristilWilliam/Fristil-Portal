import React, { useState } from 'react'

/* Artister-fane for admin. Mottar hjelpere fra Admin via props. */
export default function ArtistsTab({ d, h }) {
  const { kr, fmt, rel, diff, todayISO, expired, Chip, st, openSong } = h
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState(null)
  const artists = d.profiles.filter((p) => p.role === 'artist')
  const statsOf = (a) => {
    const reqs = d.reqs.filter((r) => r.artist_id === a.id)
    const songOf = (r) => d.songs.find((s) => s.id === r.song_id)
    const status = (r) => { const s = songOf(r); return s ? st(s) : null }
    const pending = reqs.filter((r) => r.answer === 'venter' && r.sent_at && !expired(r))
    const active = reqs.filter((r) => r.answer === 'ja' && ['Godkjent', 'Pågår'].includes(status(r)))
    const done = reqs.filter((r) => r.answer === 'ja' && status(r) === 'Levert')
    const tasks = d.tasks.filter((t) => t.artist_id === a.id && !t.done_at)
    const late = tasks.filter((t) => diff(t.due, todayISO()) < 0)
    const klar = reqs.filter((r) => r.klar_for_faktura_at && !r.fakturert_belop).reduce((n, r) => n + r.fee, 0)
    const ut = reqs.filter((r) => r.fakturert_belop && !r.betalt_at).reduce((n, r) => n + r.fakturert_belop, 0)
    const total = reqs.filter((r) => r.answer === 'ja').reduce((n, r) => n + r.fee, 0)
    return { a, reqs, pending, active, done, tasks, late, klar, ut, total, songOf, status }
  }
  const all = artists.map(statsOf).filter((x) => !q.trim() || x.a.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((x, y) => y.late.length - x.late.length || y.active.length - x.active.length || x.a.name.localeCompare(y.a.name))

  const cur = openId && statsOf(artists.find((a) => a.id === openId) || { id: openId, name: '?' })
  if (cur) return (
    <>
      <button className="btn back" onClick={() => setOpenId(null)}>← Artister</button>
      <div className="head"><div><h1>{cur.a.name}</h1><p className="sub">{cur.active.length} aktive · {cur.pending.length} venter på svar · {cur.done.length} levert</p></div></div>
      <div className="tiles">
        <div className="tile"><b>{kr(cur.total)}</b><span>avtalt totalt</span></div>
        <div className="tile"><b>{kr(cur.klar)}</b><span>klar for faktura</span></div>
        <div className="tile"><b>{kr(cur.ut)}</b><span>utestående</span></div>
        <div className={'tile ' + (cur.late.length ? 'hot' : '')}><b>{cur.late.length}</b><span>forsinkede oppgaver</span></div>
      </div>
      <div className="sect"><span className="dot blue" /><h2>Låter</h2></div>
      <div className="list">
        {cur.reqs.length === 0 && <p className="empty">Ingen låter ennå.</p>}
        {cur.reqs.map((r) => { const s = cur.songOf(r); if (!s) return null
          return (
            <button className="li dl" key={r.id} onClick={() => openSong(s.id)}>
              <span className="li-main"><b>{s.kunde_navn}</b> <span className="mono muted">T{s.id} · k{s.kunde_id}</span><span className="muted block">Levering {fmt(s.levering)}</span></span>
              <Chip s={cur.status(r)} /><span className="muted">{kr(r.fee)}</span>
              <span className="muted">{r.answer === 'ja' ? 'ja' : r.answer === 'nei' ? 'nei' : expired(r) ? 'utløpt' : 'venter'}</span>
            </button>) })}
      </div>
      {cur.tasks.length > 0 && <>
        <div className="sect"><span className="dot acid" /><h2>Åpne oppgaver</h2></div>
        <div className="list">{cur.tasks.sort((x, y) => x.due.localeCompare(y.due)).map((t) => (
          <div className="li" key={t.id}><span className="li-main"><b>{t.type}</b> <span className="mono muted">T{t.song_id}</span></span><span className={diff(t.due, todayISO()) < 0 ? 'next warn' : 'muted'}>{fmt(t.due)} · {rel(t.due)}</span></div>))}</div>
      </>}
    </>
  )
  return (
    <>
      <div className="head"><div><h1>Artister</h1><p className="sub">{artists.length} artister · sortert etter det som haster</p></div>
        <input type="search" className="search" aria-label="Søk" placeholder="Søk artist" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="list">
        {all.length === 0 && <p className="empty">Ingen artister funnet.</p>}
        {all.map((x) => (
          <button className="li dl" key={x.a.id} onClick={() => setOpenId(x.a.id)}>
            <span className="li-main"><b>{x.a.name}</b></span>
            <span className="muted">{x.active.length} aktive</span>
            <span className="muted">{x.pending.length} venter</span>
            <span className={x.late.length ? 'next warn' : 'muted'}>{x.late.length ? x.late.length + ' forsinket' : 'i rute'}</span>
            <span className="muted">{x.klar ? kr(x.klar) + ' klar' : x.ut ? kr(x.ut) + ' ute' : ''}</span>
          </button>))}
      </div>
    </>
  )
}
