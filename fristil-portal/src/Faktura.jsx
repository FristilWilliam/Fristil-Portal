import React, { useState } from 'react'
import { supabase } from './supabase.js'
import { fmt, kr, daysSince, run } from './util.jsx'

/* Faktura-fane: en rad per låt og artist, fire kolonner. Summeres aldri på tvers av låter i utbetaling. */
export default function FakturaTab({ d, st, reload, openSong }) {
  const [q, setQ] = useState('')
  const name = (id) => d.profiles.find((p) => p.id === id)?.name || 'Ukjent'
  const items = d.reqs.filter((r) => r.answer === 'ja').map((r) => ({ r, s: d.songs.find((s) => s.id === r.song_id) })).filter((x) => x.s && ['Godkjent', 'Pågår', 'Levert'].includes(st(x.s)))
    .filter((x) => { const t = q.trim().toLowerCase(); return !t || (x.s.kunde_navn + ' ' + x.s.id + ' ' + name(x.r.artist_id)).toLowerCase().includes(t) })
  const cols = [
    { k: 'ikke', n: 'Ikke klar', f: (r) => !r.klar_for_faktura_at && !r.fakturert_belop },
    { k: 'klar', n: 'Klar for faktura', f: (r) => r.klar_for_faktura_at && !r.fakturert_belop },
    { k: 'fakt', n: 'Fakturert', f: (r) => r.fakturert_belop && !r.betalt_at },
    { k: 'betalt', n: 'Betalt', f: (r) => !!r.betalt_at },
  ]
  const amt = (r) => r.fakturert_belop || r.fee
  const act = async (p, msg) => { if (await run(p, msg)) reload() }
  const set = (id, patch, msg) => act(supabase.from('requests').update(patch).eq('id', id), msg)
  return (
    <>
      <div className="head"><div><h1>Faktura</h1><p className="sub">En rad per låt og artist. Artisten fakturerer Fristil med «Track ID + artistnavn» i kommentaren.</p></div>
        <input type="search" className="search" aria-label="Søk" placeholder="Søk kunde, artist eller Track ID" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))', gap: 14, alignItems: 'start' }}>
        {cols.map((c) => {
          const rows = items.filter((x) => c.f(x.r)).sort((a, b) => (a.s.levering || '').localeCompare(b.s.levering || ''))
          const sum = rows.reduce((n, x) => n + amt(x.r), 0)
          return (
            <div key={c.k}>
              <div className="sect"><h2>{c.n}</h2><span className="muted">{rows.length} · {kr(sum)}</span></div>
              {rows.length === 0 && <p className="empty">Ingen.</p>}
              {rows.map(({ r, s }) => {
                const age = c.k === 'fakt' && r.fakturert_dato ? daysSince(r.fakturert_dato) : c.k === 'klar' ? daysSince(r.klar_for_faktura_at) : 0
                return (
                  <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }} key={r.id}>
                    <button className="btn link" onClick={() => openSong(s.id)}><b>{name(r.artist_id)}</b></button>
                    <div className="muted"><span className="mono">T{s.id}</span> · {s.kunde_navn}</div>
                    <div><b>{kr(amt(r))}</b>{age >= 14 && <span className="chip c-c" style={{ marginLeft: 6 }}>{age} dager</span>}</div>
                    {c.k === 'fakt' && r.fakturert_dato && <div className="muted">Fakturert {fmt(r.fakturert_dato)}</div>}
                    {c.k === 'betalt' && <div className="muted">Betalt {fmt(r.betalt_at)}</div>}
                    {c.k === 'ikke' && <button className="btn pri" onClick={() => set(r.id, { klar_for_faktura_at: new Date().toISOString() }, 'Satt klar for faktura')}>Sett klar</button>}
                    {c.k === 'klar' && <button className="btn" onClick={() => set(r.id, { klar_for_faktura_at: null })}>Fjern klar</button>}
                    {c.k === 'fakt' && <button className="btn pri" onClick={() => set(r.id, { betalt_at: new Date().toISOString() }, 'Markert som betalt')}>Marker betalt</button>}
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </>
  )
}
