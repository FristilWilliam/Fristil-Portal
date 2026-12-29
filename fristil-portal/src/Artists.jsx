import React, { useState } from 'react'
import { supabase } from './supabase.js'
import { toast } from './util.jsx'

function Invite({ close }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  async function send() {
    if (name.trim().length < 2 || !email.includes('@')) { toast('Fyll ut navn og e-post'); return }
    setBusy(true)
    const { data, error } = await supabase.functions.invoke('invite-artist', { body: { name: name.trim(), email: email.trim() } })
    let msg = data?.error
    if (!msg && error) {
      try { const b = await error.context.json(); msg = b?.error || b?.message } catch { msg = error.message }
    }
    setBusy(false)
    if (msg) {
      const m = String(msg).toLowerCase()
      if (m.includes('already') || m.includes('registered')) toast('Denne e-posten har allerede en konto. Be personen bruke «Glemt passord» på innloggingen.')
      else if (m.includes('rate') || m.includes('limit')) toast('For mange e-poster akkurat nå. Vent litt og prøv igjen.')
      else toast('Feil: ' + msg)
      return
    }
    toast('Invitasjon sendt til ' + email.trim()); close()
  }
  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal" role="dialog" aria-label="Inviter artist">
        <h1 style={{ fontSize: 18, marginBottom: 12 }}>Inviter artist</h1>
        <p className="muted">Artisten får en e-post med lenke for å velge passord. Etterpå logger hun eller han inn her.</p>
        <div className="f"><label htmlFor="i-n">Artistnavn</label><input id="i-n" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="f"><label htmlFor="i-e">E-post</label><input id="i-e" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn" onClick={close}>Avbryt</button><button className="btn pri" disabled={busy} onClick={send}>{busy ? 'Sender …' : 'Send invitasjon'}</button>
        </div>
      </div>
    </div>
  )
}

/* Artister-fane for admin. Mottar hjelpere fra App via props. */
export default function ArtistsTab({ d, h }) {
  const { kr, fmt, rel, diff, todayISO, expired, Chip, st, openSong } = h
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState(null)
  const [inv, setInv] = useState(false)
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
        <div style={{ display: 'flex', gap: 8 }}><input type="search" className="search" aria-label="Søk" placeholder="Søk artist" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn acid" onClick={() => setInv(true)}>+ Inviter artist</button></div></div>
      {inv && <Invite close={() => setInv(false)} />}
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
