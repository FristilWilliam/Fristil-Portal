import React, { useEffect, useState, useCallback } from 'react'
import { supabase } from './supabase.js'
import { MONTHS, todayISO, toD, fmt, diff, rel, kr, daysSince, expired, songStatus, CL, Chip, AnsChip, chatOpen, useAutoRefresh, iso, dueDates, short, toast, run } from './util.jsx'
import { PushBox, Chat } from './Common.jsx'

/* ---------- artist ---------- */
export function Artist({ me, myName }) {
  const [d, setD] = useState(null)
  const [openId, setOpenId] = useState(null)
  const load = useCallback(async () => {
    const [s, r, t] = await Promise.all([
      supabase.from('songs').select('*'),
      supabase.from('requests').select('*').eq('artist_id', me),
      supabase.from('tasks').select('*').eq('artist_id', me),
    ])
    const err = s.error || r.error || t.error
    if (err) { toast('Feil: ' + err.message); return }
    const others = {}
    await Promise.all(s.data.map(async (song) => {
      const { data } = await supabase.rpc('song_artist_names', { p_song: song.id })
      others[song.id] = data || []
    }))
    setD({ songs: s.data, reqs: r.data, tasks: t.data, others })
  }, [me])
  useEffect(() => { load() }, [load])
  useAutoRefresh(load)
  // Antall ting som venter på artisten: nye forespørsler, oppgaver som haster, ting klare for faktura
  const badge = d ? d.reqs.filter((r) => r.answer === 'venter' && r.sent_at && !expired(r)).length
    + d.tasks.filter((t) => !t.done_at && diff(t.due, todayISO()) <= 7).length
    + d.reqs.filter((r) => r.klar_for_faktura_at && !r.fakturert_belop).length : 0
  useEffect(() => {
    document.title = (badge ? '(' + badge + ') ' : '') + 'Fristil'
    try { if (badge) navigator.setAppBadge?.(badge); else navigator.clearAppBadge?.() } catch { /* ikke støttet */ }
  }, [badge])
  if (!d) return <main><p className="muted">Laster …</p></main>
  const mine = (id) => d.reqs.find((r) => r.song_id === id)
  const status = (s) => {
    const oth = d.others[s.id] || []
    const pseudo = oth.map((o) => ({ answer: o.answer }))
    const my = d.tasks.filter((t) => t.song_id === s.id)
    return songStatus(s, pseudo, my)
  }
  const songs = d.songs.filter((s) => mine(s.id))
  const song = songs.find((s) => s.id === openId)
  if (song) return <ArtistSong {...{ song, d, req: mine(song.id), st: status(song), me, myName, load, back: () => setOpenId(null) }} />

  const nye = songs.filter((s) => mine(s.id).answer === 'venter' && !expired(mine(s.id)))
  const aktiv = songs.filter((s) => mine(s.id).answer === 'ja' && chatOpen(status(s)))
  const venter = songs.filter((s) => mine(s.id).answer === 'ja' && !chatOpen(status(s)))
  const tasks = d.tasks.filter((t) => !t.done_at && aktiv.some((s) => s.id === t.song_id)).sort((a, b) => a.due.localeCompare(b.due))
  const bucket = (lo, hi) => tasks.filter((t) => { const n = diff(t.due, todayISO()); return n >= lo && n <= hi })
  const haster = bucket(-9999, 7), neste = bucket(8, 30), senere = bucket(31, 99999)
  let klar = 0, fakt = 0, ut = 0
  d.reqs.forEach((r) => { if (r.klar_for_faktura_at && !r.fakturert_belop) klar += r.fee; if (r.fakturert_belop) { fakt += r.fakturert_belop; if (!r.betalt_at) ut += r.fakturert_belop } })
  const sOf = (id) => d.songs.find((s) => s.id === id)
  const Sec = ({ cls, title, list }) => list.length === 0 ? null : (
    <div className={'card ' + cls}><h2>{title} · {list.length}</h2>
      {list.map((t) => <div className="row" key={t.id}><div>
        <button className="btn link" onClick={() => setOpenId(t.song_id)}><span className="mono">Track {t.song_id}</span> · {sOf(t.song_id)?.kunde_navn}</button>
        <div className="muted">{t.type} · frist {fmt(t.due)} ({rel(t.due)})</div></div>
        <button className="btn" onClick={async () => { if (await run(supabase.rpc('complete_task', { p_task: t.id }), 'Merket som levert')) load() }}>Marker levert</button></div>)}
    </div>
  )
  return (
    <main>
      <h1>Hei, {myName}</h1><p className="sub">Dette skal du gjøre, sortert etter hva som haster.</p>
      <PushBox me={me} />
      <div className="tiles">
        <div className="tile"><b>{kr(klar)}</b><span>klar for faktura</span></div>
        <div className="tile"><b>{kr(fakt)}</b><span>fakturert i år</span></div>
        <div className="tile"><b>{kr(ut)}</b><span>utestående</span></div>
      </div>
      {nye.length > 0 && <div className="card" style={{ borderColor: 'var(--accent)' }}><h2>Nye forespørsler · {nye.length}</h2>
        {nye.map((s) => { const r = mine(s.id); const left = 7 - daysSince(r.sent_at); const oth = (d.others[s.id] || []).filter((o) => o.artist_id !== me)
          return (
            <div className="row" key={s.id}><div>
              <b>{s.kunde_navn}</b> <span className="mono muted">Track {s.id}</span>{s.type !== 'Låt' && <span className="chip c-n" style={{ marginLeft: 6 }}>{s.type}</span>}
              <div className="muted">Sammen med {oth.map((o) => o.name).join(', ') || 'ingen andre'} · levering {fmt(s.levering)}</div>
              {s.notat && <div className="muted">{s.notat}</div>}
              <div>Ditt honorar: <b>{kr(r.fee)}</b></div>
              <div className="muted">Svar innen {left > 0 ? left + ' dager' : 'i dag'}</div></div>
              <div>
                <button className="btn ja" onClick={async () => { if (await run(supabase.rpc('answer_request', { p_request: r.id, p_answer: 'ja' }), 'Du har sagt ja')) load() }}>Ja</button>{' '}
                <button className="btn nei" onClick={async () => { if (confirm('Er du sikker på at du vil si nei?') && await run(supabase.rpc('answer_request', { p_request: r.id, p_answer: 'nei' }), 'Du har sagt nei. Fristil får beskjed.')) load() }}>Nei</button>
              </div></div>) })}
      </div>}
      <Sec cls="sec-h" title="Haster" list={haster} /><Sec cls="sec-n" title="Neste" list={neste} /><Sec cls="sec-s" title="Senere" list={senere} />
      {venter.length > 0 && <div className="card"><h2>Venter · {venter.length}</h2>
        {venter.map((s) => <div className="row" key={s.id}><div><b>{s.kunde_navn}</b> <span className="mono muted">Track {s.id}</span>
          <div className="muted">{status(s) === 'Avslått' ? 'En annen artist har sagt nei. Fristil finner en erstatter.' : 'Du har sagt ja. Venter på de andre artistene.'}</div></div><Chip s={status(s)} /></div>)}</div>}
      {aktiv.length > 0 && <div className="card"><h2>Alle aktive låter</h2>
        {aktiv.map((s) => <div className="row" key={s.id}><button className="btn link" onClick={() => setOpenId(s.id)}><span className="mono">Track {s.id}</span> · {s.kunde_navn}</button><Chip s={status(s)} /></div>)}</div>}
      {!nye.length && !aktiv.length && !venter.length && <p className="empty">Ingen aktive låter akkurat nå.</p>}
    </main>
  )
}

function ArtistSong({ song, d, req, st, me, myName, load, back }) {
  const mineT = d.tasks.filter((t) => t.song_id === song.id)
  const names = (d.others[song.id] || []).map((o) => o.name).join(', ')
  const due = dueDates(song.levering)
  return (
    <main>
      <button className="btn back" onClick={back}>← Mine oppgaver</button>
      <h1>{song.kunde_navn} <span className="mono muted">Track {song.id}</span></h1>
      <p className="sub"><Chip s={st} /> &nbsp;Levering {fmt(song.levering)}{song.notat ? ' · ' + song.notat : ''}</p>
      <div className="grid2">
        <div className="card"><h2>Detaljer</h2>
          <div className="row"><span>Artister</span><b>{names}</b></div>
          <div className="row"><span>Ditt honorar</span><b>{kr(req.fee)}</b></div>
          <div className="row"><span>Frist for låt</span><b>{fmt(due.song)}</b></div>
          {song.type === 'Låt' && song.produsent_id && <div className="row"><span>Frist for produsent</span><b>{fmt(due.prod)}</b></div>}
          {song.onskeskjema_url ? <div className="row"><span>Ønskeskjema</span><a href={song.onskeskjema_url} target="_blank" rel="noopener noreferrer">Åpne skjemaet</a></div>
            : song.type === 'Låt' && <div className="row"><span>Ønskeskjema</span><span className="muted">Kommer når gruppa har fylt det ut</span></div>}
          {song.messenger_url && <div className="row"><span>Messenger-gruppe</span><a href={song.messenger_url} target="_blank" rel="noopener noreferrer">Åpne gruppen</a></div>}
        </div>
        <div className="card"><h2>Dine oppgaver</h2>
          {mineT.length === 0 && <p className="muted">Oppgavene dukker opp når alle har sagt ja.</p>}
          {mineT.map((t) => <div className="row" key={t.id}><div>{t.type}<div className="muted">frist {fmt(t.due)} · {t.done_at ? 'levert' : rel(t.due)}</div></div>
            {t.done_at ? <span className="chip c-g">Levert</span> : <button className="btn" onClick={async () => { if (await run(supabase.rpc('complete_task', { p_task: t.id }), 'Merket som levert')) load() }}>Marker levert</button>}</div>)}
          {req.klar_for_faktura_at && !req.fakturert_belop && <div className="fa"><b>Du kan fakturere {kr(req.fee)}</b>
            <div className="muted">Skriv «Track {song.id} {myName}» i kommentaren på fakturaen.</div>
            <p style={{ margin: '8px 0 0' }}><button className="btn pri" onClick={async () => { if (await run(supabase.rpc('mark_invoiced', { p_request: req.id }), 'Merket som fakturert')) load() }}>Marker som fakturert</button></p></div>}
          {req.fakturert_belop && <div className="fa"><b>Fakturert {kr(req.fakturert_belop)}</b><div className="muted">{req.betalt_at ? 'Betalt' : 'Venter på betaling'}</div></div>}
        </div>
      </div>
      <div className="card"><h2>Gruppechat</h2>
        {chatOpen(st) ? <Chat songId={song.id} me={me} myName={myName} /> : <p className="muted">Gruppechatten åpnes når alle artistene har sagt ja.</p>}
      </div>
    </main>
  )
}
