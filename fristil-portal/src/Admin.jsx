import React, { useEffect, useState, useCallback } from 'react'
import { supabase } from './supabase.js'
import { MONTHS, todayISO, toD, fmt, diff, rel, kr, daysSince, expired, songStatus, Chip, AnsChip, chatOpen, useAutoRefresh, short, toast, run } from './util.jsx'
import { PushBox, Chat } from './Common.jsx'
import ArtistsTab from './Artists.jsx'
import FakturaTab from './Faktura.jsx'

/* ---------- admin ---------- */
function useAdminData() {
  const [d, setD] = useState(null)
  const load = useCallback(async () => {
    const [s, r, t, p, sa] = await Promise.all([
      supabase.from('songs').select('*').order('id', { ascending: false }),
      supabase.from('requests').select('*').order('id'),
      supabase.from('tasks').select('*').order('due').order('id'),
      supabase.from('profiles').select('id,name,role'),
      supabase.from('song_admin').select('*'),
    ])
    const err = s.error || r.error || t.error || p.error || sa.error
    if (err) { toast('Feil: ' + err.message); return }
    const ekstra = {}; sa.data.forEach((x) => (ekstra[x.song_id] = x.ekstra_tjeneste || ''))
    setD({ songs: s.data, reqs: r.data, tasks: t.data, profiles: p.data, ekstra })
  }, [])
  useEffect(() => { load() }, [load])
  useAutoRefresh(load)
  return [d, load]
}

const DEAL = ['Godkjent', 'Pågår', 'Levert']

export function Admin({ me, myName }) {
  const [d, load] = useAdminData()
  const [tab, setTab] = useState('pipeline')
  const [view, setView] = useState('aktive')
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState(null)
  const [modal, setModal] = useState(false)
  const [sel, setSel] = useState({})
  if (!d) return <main><p className="muted">Laster …</p></main>
  const name = (id) => d.profiles.find((p) => p.id === id)?.name || 'Ukjent'
  const rq = (id) => d.reqs.filter((r) => r.song_id === id)
  const tk = (id) => d.tasks.filter((t) => t.song_id === id)
  const st = (s) => songStatus(s, rq(s.id), tk(s.id))
  const song = d.songs.find((s) => s.id === openId)
  if (song) return <AdminSong {...{ song, d, name, rq, tk, st, me, myName, load, back: () => setOpenId(null) }} />

  const info = (s) => {
    const reqs = rq(s.id), tasks = tk(s.id), x = st(s)
    const open = tasks.filter((t) => !t.done_at).sort((a, b) => a.due.localeCompare(b.due))
    const over = open.filter((t) => diff(t.due, todayISO()) < 0)
    const hot = DEAL.includes(x) && x !== 'Levert' && open.length > 0 && diff(open[0].due, todayISO()) <= 14
    let next = 'Venter', warn = false
    if (over.length) { next = name(over[0].artist_id) + ': ' + over[0].type.toLowerCase() + ' er ' + rel(over[0].due); warn = true }
    else if (x === 'Levert') next = reqs.length && reqs.every((r) => r.fakturert_belop) ? 'Fakturert' : reqs.some((r) => r.klar_for_faktura_at) ? 'Klar for faktura' : 'Sett klar for faktura'
    else if (!s.messenger_url) { next = 'Mangler chat'; warn = true }
    else if (s.type === 'Låt' && !s.onskeskjema_url) { next = 'Mangler ønskeskjema'; warn = true }
    else if (open[0]) next = open[0].type + ' · ' + name(open[0].artist_id)
    const steps = [true, !!s.onskeskjema_url, !!s.messenger_url, tasks.some((t) => t.done_at), tasks.length > 0 && tasks.every((t) => t.done_at), reqs.length > 0 && reqs.every((r) => r.fakturert_belop)]
    return { s, x, reqs, tasks, open, hot: hot || over.length > 0, warn, next, steps, due: open[0]?.due || null, names: reqs.map((r) => name(r.artist_id)).join(', ') }
  }
  const all = d.songs.map(info)
  const match = (i) => { const t = q.trim().toLowerCase(); return !t || (i.s.kunde_navn + ' ' + i.s.id + ' k' + i.s.kunde_id + ' ' + i.names).toLowerCase().includes(t) }
  const deals = all.filter((i) => DEAL.includes(i.x))
  const pipe = all.filter((i) => !DEAL.includes(i.x))
  const isOver = (i) => i.x === 'Forespurt' && i.reqs.some(expired)
  const klare = pipe.filter((i) => i.x === 'Ny')
  const venter = pipe.filter((i) => i.x === 'Forespurt' && !isOver(i))
  const trenger = pipe.filter((i) => i.x === 'Avslått' || isOver(i))
  const recent = deals.filter((i) => { const t = Math.max(0, ...i.reqs.map((r) => (r.answered_at ? new Date(r.answered_at).getTime() : 0))); return t && Date.now() - t < 7 * 864e5 })
  const nSel = klare.filter((i) => sel[i.s.id]).length

  async function sendSel() {
    const ids = klare.filter((i) => sel[i.s.id]).map((i) => i.s.id)
    if (!ids.length) return
    const t = new Date().toISOString()
    for (const id of ids) {
      if (!(await run(supabase.from('songs').update({ sent_at: t }).eq('id', id)))) return
      if (!(await run(supabase.from('requests').update({ sent_at: t }).eq('song_id', id).eq('answer', 'venter')))) return
    }
    toast('Forespørsler sendt'); setSel({}); load()
  }

  const Prog = ({ steps }) => <span className="prog" aria-label="Fremdrift">{steps.map((on, i) => <i key={i} className={on ? 'on' : ''} />)}</span>
  const AnsPills = ({ i }) => <span className="pills">{i.reqs.map((r) => <span key={r.id} className={'chip ' + (r.answer === 'ja' ? 'c-g' : r.answer === 'nei' ? 'c-c' : 'c-w')}>{name(r.artist_id)} · {r.answer === 'ja' ? 'ja' : r.answer === 'nei' ? 'nei' : expired(r) ? 'utløpt' : 'venter ' + daysSince(r.sent_at) + ' d'}</span>)}</span>

  const views = [
    { k: 'aktive', n: 'Alle aktive', f: (i) => i.x !== 'Levert' },
    { k: 'handling', n: 'Krever handling', f: (i) => i.x !== 'Levert' && (i.hot || i.warn) },
    { k: 'snart', n: 'Leveres snart', f: (i) => i.x !== 'Levert' && diff(i.s.levering, todayISO()) <= 45 },
    { k: 'ferdige', n: 'Ferdige', f: (i) => i.x === 'Levert' },
  ]
  const cur = views.find((v) => v.k === view)
  const rows = deals.filter(cur.f).filter(match)
  const byDue = (a, b) => (a.due || a.s.levering).localeCompare(b.due || b.s.levering)
  const groups = []
  if (view === 'ferdige') groups.push({ n: 'Ferdig', dot: 'grey', rows: rows.slice().sort(byDue) })
  else {
    const hot = rows.filter((i) => i.hot).sort(byDue)
    if (hot.length) groups.push({ n: 'Haster, innen 14 dager', dot: 'acid', rows: hot })
    const rest = rows.filter((i) => !i.hot).sort(byDue), m = {}
    rest.forEach((i) => { const dd = toD(i.due || i.s.levering); const k = dd.getUTCFullYear() * 100 + dd.getUTCMonth(); (m[k] = m[k] || { n: 'Frist ' + MONTHS[dd.getUTCMonth()] + ' ' + dd.getUTCFullYear(), dot: 'blue', rows: [] }).rows.push(i) })
    Object.keys(m).sort().forEach((k) => groups.push(m[k]))
  }

  return (
    <main className="wide">
      <nav className="tabs" aria-label="Hovedmeny">
        <button className={'tab ' + (tab === 'pipeline' ? 'on' : '')} onClick={() => setTab('pipeline')}>Pipeline{pipe.length > 0 && <span className="cnt acid">{pipe.length}</span>}</button>
        <button className={'tab ' + (tab === 'deals' ? 'on' : '')} onClick={() => setTab('deals')}>Deals<span className="cnt">{deals.filter((i) => i.x !== 'Levert').length}</span></button>
        <button className={'tab ' + (tab === 'faktura' ? 'on' : '')} onClick={() => setTab('faktura')}>Faktura</button>
        <button className={'tab ' + (tab === 'artister' ? 'on' : '')} onClick={() => setTab('artister')}>Artister<span className="cnt">{d.profiles.filter((p) => p.role === 'artist').length}</span></button>
      </nav>
      <PushBox me={me} />

      {tab === 'pipeline' && <>
        <div className="head"><div><h1>Pipeline</h1><p className="sub">Legg inn nye deals, send forespørsler og følg svarene. Når alle har sagt ja, flyttes dealen til Deals.</p></div>
          <button className="btn acid" onClick={() => setModal(true)}>+ Ny deal</button></div>
        <div className="tiles">
          <div className="tile"><b>{klare.length}</b><span>klare til å sendes</span></div>
          <div className="tile"><b>{venter.length}</b><span>venter på svar</span></div>
          <div className={'tile ' + (trenger.length ? 'hot' : '')}><b>{trenger.length}</b><span>trenger deg</span></div>
          <div className="tile ok"><b>{recent.length}</b><span>godkjent siste 7 dager</span></div>
        </div>

        <div className="sect"><span className="dot grey" /><h2>Klare til å sendes</h2>
          <button className="btn pri" disabled={!nSel} onClick={sendSel}>Send forespørsler til valgte ({nSel})</button></div>
        <div className="list">
          {klare.length === 0 && <p className="empty">Ingen deals venter på å bli sendt.</p>}
          {klare.map((i) => (
            <div className="li" key={i.s.id}>
              <input type="checkbox" aria-label={'Velg ' + i.s.kunde_navn} checked={!!sel[i.s.id]} onChange={(e) => setSel({ ...sel, [i.s.id]: e.target.checked })} />
              <button className="li-main" onClick={() => setOpenId(i.s.id)}><b>{i.s.kunde_navn}</b> <span className="mono muted">T{i.s.id} · k{i.s.kunde_id}{i.s.type !== 'Låt' ? ' · ' + i.s.type : ''}</span>
                <div className="muted">{i.reqs.map((r) => name(r.artist_id) + ' ' + kr(r.fee)).join(' · ') || 'Ingen artister lagt til'}</div></button>
              <span className="muted">Levering {short(i.s.levering)}</span><Chip s="Ny" />
            </div>
          ))}
        </div>

        <div className="sect"><span className="dot acid" /><h2>Venter på svar</h2><span className="muted">svarfrist 7 dager</span></div>
        <div className="list">
          {venter.length === 0 && <p className="empty">Ingen forespørsler venter på svar.</p>}
          {venter.map((i) => (
            <div className="li" key={i.s.id}>
              <button className="li-main" onClick={() => setOpenId(i.s.id)}><b>{i.s.kunde_navn}</b> <span className="mono muted">T{i.s.id} · k{i.s.kunde_id}</span>
                <div className="muted">Sendt {fmt(i.s.sent_at)}</div></button>
              <AnsPills i={i} />
            </div>
          ))}
        </div>

        <div className="sect"><span className="dot red" /><h2>Trenger deg</h2></div>
        <div className={'list ' + (trenger.length ? 'redb' : '')}>
          {trenger.length === 0 && <p className="empty">Ingenting trenger oppfølging.</p>}
          {trenger.map((i) => (
            <div className="li" key={i.s.id}>
              <button className="li-main" onClick={() => setOpenId(i.s.id)}><b>{i.s.kunde_navn}</b> <span className="mono muted">T{i.s.id} · k{i.s.kunde_id}</span>
                <div className="muted">{i.x === 'Avslått' ? 'Noen har sagt nei. Erstatt artisten eller juster honoraret.' : 'Forespørselen er utløpt. Send på nytt eller erstatt.'}</div></button>
              <AnsPills i={i} /><button className="btn" onClick={() => setOpenId(i.s.id)}>Åpne</button>
            </div>
          ))}
        </div>
        {recent.length > 0 && <div className="okbar">{recent.map((i) => i.s.kunde_navn).join(', ')} ble nylig godkjent og ligger nå i <button className="btn link" onClick={() => setTab('deals')}>Deals →</button></div>}
      </>}

      {tab === 'deals' && <>
        <div className="head"><div><h1>{cur.n}</h1><p className="sub">{rows.length} deals · godkjent av alle artistene</p></div>
          <input type="search" className="search" aria-label="Søk" placeholder="Søk kunde, artist, Track ID eller k-nummer" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="pillrow">{views.map((v) => <button key={v.k} className={'pill ' + (v.k === view ? 'on' : '')} onClick={() => setView(v.k)}>{v.n} <span>{deals.filter(v.f).length}</span></button>)}</div>
        {groups.length === 0 && <p className="empty">Ingen deals her.</p>}
        {groups.map((g) => (
          <div key={g.n}>
            <div className="sect"><span className={'dot ' + g.dot} /><h2>{g.n}</h2><span className="muted">{g.rows.length}</span></div>
            <div className="list">
              {g.rows.map((i) => (
                <button className="li dl" key={i.s.id} onClick={() => setOpenId(i.s.id)}>
                  <span className="li-main"><b>{i.s.kunde_navn}</b> <span className="mono muted">T{i.s.id} · k{i.s.kunde_id}{i.s.type !== 'Låt' ? ' · ' + i.s.type : ''}</span>
                    <span className="muted block">{i.names}</span></span>
                  <Chip s={i.x} /><Prog steps={i.steps} />
                  <span className={'next ' + (i.warn || i.hot ? 'warn' : 'muted')}>{i.next}</span>
                  <span className="due">{i.due ? short(i.due) : ''}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </>}

      {tab === 'faktura' && <FakturaTab d={d} st={st} reload={load} openSong={setOpenId} />}

      {tab === 'artister' && <ArtistsTab d={d} h={{ kr, fmt, rel, diff, todayISO, expired, Chip, st, openSong: setOpenId }} />}

      {modal && <DealModal known={d.songs} artists={d.profiles.filter((p) => p.role === 'artist')} close={() => setModal(false)} done={(id) => { setModal(false); setTab('pipeline'); load().then(() => setOpenId(id)) }} />}
    </main>
  )
}

function DealModal({ known, artists, close, done }) {
  const [f, setF] = useState({ kunde_navn: '', kunde_id: '', levering: '', type: 'Låt', has_intro: false, has_outro: false, produsent_id: '', notat: '', ekstra: '' })
  const [rows, setRows] = useState([{ artist: '', fee: '' }, { artist: '', fee: '' }, { artist: '', fee: '' }])
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  async function create() {
    const rs = rows.filter((r) => r.artist && Number(r.fee) >= 0 && r.fee !== '')
    if (!f.kunde_navn.trim() || !f.kunde_id.trim() || !f.levering || !rs.length) { toast('Fyll ut kunde, ID, dato og minst én artist med honorar'); return }
    const { data, error } = await supabase.from('songs').insert({
      kunde_navn: f.kunde_navn.trim(), kunde_id: f.kunde_id.trim().replace(/^k/i, ''), levering: f.levering, type: f.type,
      has_intro: f.type === 'Låt' && f.has_intro, has_outro: f.type === 'Låt' && f.has_outro,
      produsent_id: f.produsent_id || null, notat: f.notat.trim() || null,
    }).select().single()
    if (error) { toast('Feil: ' + error.message); return }
    if (!(await run(supabase.from('requests').insert(rs.map((r) => ({ song_id: data.id, artist_id: r.artist, fee: Number(r.fee) })))))) return
    if (f.ekstra.trim()) await supabase.from('song_admin').insert({ song_id: data.id, ekstra_tjeneste: f.ekstra.trim() })
    toast('Deal opprettet. Send forespørslene når du er klar.')
    done(data.id)
  }
  const opts = <><option value="">Velg artist</option>{artists.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</>
  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal" role="dialog" aria-label="Ny deal">
        <h1 style={{ fontSize: 18, marginBottom: 12 }}>Ny deal</h1>
        <div className="f"><label htmlFor="d-k">Kunde</label><input id="d-k" value={f.kunde_navn} onChange={(e) => set('kunde_navn', e.target.value)} /></div>
        <div className="f"><label htmlFor="d-id">Kunde-ID (for eksempel 746)</label><input id="d-id" value={f.kunde_id} onChange={(e) => { const v = e.target.value; const m = known.find((s) => s.kunde_id === v.trim().replace(/^k/i, '')); setF((x) => ({ ...x, kunde_id: v, kunde_navn: !x.kunde_navn.trim() && m ? m.kunde_navn : x.kunde_navn })) }} /></div>
        <div className="f"><label htmlFor="d-l">Leveringsdato</label><input id="d-l" type="date" value={f.levering} onChange={(e) => set('levering', e.target.value)} /></div>
        <div className="f"><label>Artister og honorar (kroner)</label>
          {rows.map((r, i) => (
            <div className="pair" key={i}>
              <select aria-label={'Artist ' + (i + 1)} value={r.artist} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, artist: e.target.value } : x)))}>{opts}</select>
              <input type="number" min="0" placeholder="Honorar" aria-label={'Honorar ' + (i + 1)} value={r.fee} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, fee: e.target.value } : x)))} />
            </div>
          ))}
        </div>
        <div className="f"><label htmlFor="d-t">Type</label><select id="d-t" value={f.type} onChange={(e) => set('type', e.target.value)}><option>Låt</option><option>Intro</option><option>Outro</option></select></div>
        {f.type === 'Låt' && <div className="f">
          <label><input type="checkbox" checked={f.has_intro} onChange={(e) => set('has_intro', e.target.checked)} /> Intro er med i låta</label>
          <label><input type="checkbox" checked={f.has_outro} onChange={(e) => set('has_outro', e.target.checked)} /> Outro er med i låta</label></div>}
        {f.type === 'Låt' && <div className="f"><label htmlFor="d-p">Produsent</label><select id="d-p" value={f.produsent_id} onChange={(e) => set('produsent_id', e.target.value)}>{opts}</select></div>}
        <div className="f"><label htmlFor="d-n">Notat (for eksempel felles honorar, halv vokal)</label><input id="d-n" value={f.notat} onChange={(e) => set('notat', e.target.value)} /></div>
        <div className="f"><label htmlFor="d-e">Ekstra tjeneste (bare synlig for admin, for eksempel cover, canvas, lineup)</label><input id="d-e" value={f.ekstra} onChange={(e) => set('ekstra', e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn" onClick={close}>Avbryt</button><button className="btn pri" onClick={create}>Opprett deal</button>
        </div>
      </div>
    </div>
  )
}

function AdminSong({ song, d, name, rq, tk, st, me, myName, load, back }) {
  const x = st(song), reqs = rq(song.id), tasks = tk(song.id)
  const [links, setLinks] = useState({ onskeskjema_url: song.onskeskjema_url || '', messenger_url: song.messenger_url || '' })
  const free = d.profiles.filter((p) => p.role === 'artist' && !reqs.some((r) => r.artist_id === p.id))
  const [rep, setRep] = useState({})
  const [ekstra, setEkstra] = useState(d.ekstra[song.id] || '')
  const act = async (p, msg) => { if (await run(p, msg)) load() }
  const sendAll = () => act((async () => {
    const t = new Date().toISOString()
    const a = await supabase.from('songs').update({ sent_at: t }).eq('id', song.id)
    if (a.error) return a
    return supabase.from('requests').update({ sent_at: t }).eq('song_id', song.id).eq('answer', 'venter')
  })(), 'Forespørsler sendt')
  return (
    <main>
      <button className="btn back" onClick={back}>← Tilbake</button>
      <h1>{song.kunde_navn} <span className="mono muted">Track {song.id} · k{song.kunde_id}</span></h1>
      <p className="sub"><Chip s={x} /> <span className="chip c-n">{song.type}</span> &nbsp;Levering {fmt(song.levering)}
        {song.notat ? ' · ' + song.notat : ''}{song.has_intro || song.has_outro ? ' · inkl. ' + [song.has_intro && 'intro', song.has_outro && 'outro'].filter(Boolean).join(' og ') : ''}</p>
      <div className="grid2">
        <div className="card"><h2>Artister og honorar</h2>
          <table><thead><tr><th>Artist</th><th className="num">Honorar</th><th>Svar</th><th></th></tr></thead><tbody>
            {reqs.map((r) => (
              <tr key={r.id}><td>{name(r.artist_id)}{song.produsent_id === r.artist_id && <span className="muted"> (produsent)</span>}</td>
                <td className="num">{kr(r.fee)}</td><td>{song.sent_at ? <AnsChip r={r} /> : <span className="muted">ikke sendt</span>}</td>
                <td>
                  {song.sent_at && expired(r) && <button className="btn" onClick={() => act(supabase.from('requests').update({ sent_at: new Date().toISOString() }).eq('id', r.id), 'Sendt på nytt')}>Send på nytt</button>}
                  {(r.answer === 'nei' || expired(r)) && free.length > 0 && <>
                    <select aria-label="Ny artist" value={rep[r.id] || ''} onChange={(e) => setRep({ ...rep, [r.id]: e.target.value })}><option value="">Erstatt med …</option>{free.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>{' '}
                    <button className="btn" disabled={!rep[r.id]} onClick={() => act(supabase.from('requests').update({ artist_id: rep[r.id], answer: 'venter', answered_at: null, sent_at: new Date().toISOString() }).eq('id', r.id), 'Ny forespørsel sendt')}>Erstatt</button></>}
                </td></tr>
            ))}
          </tbody></table>
          {!song.sent_at && <p><button className="btn pri" onClick={sendAll}>Send forespørsler</button></p>}
        </div>
        <div className="card"><h2>Lenker</h2>
          <div className="f"><label htmlFor="l1">Ønskeskjema</label><input id="l1" value={links.onskeskjema_url} onChange={(e) => setLinks({ ...links, onskeskjema_url: e.target.value })} placeholder="https://…" /></div>
          <div className="f"><label htmlFor="l2">Messenger-gruppe</label><input id="l2" value={links.messenger_url} onChange={(e) => setLinks({ ...links, messenger_url: e.target.value })} placeholder="https://www.messenger.com/t/…" /></div>
          <button className="btn" onClick={() => act(supabase.from('songs').update({ onskeskjema_url: links.onskeskjema_url || null, messenger_url: links.messenger_url || null }).eq('id', song.id), 'Lagret')}>Lagre lenker</button>
        </div>
      </div>
      <div className="card"><h2>Ekstra tjeneste <span className="muted">(bare admin ser dette)</span></h2>
        <div className="send"><input value={ekstra} onChange={(e) => setEkstra(e.target.value)} placeholder="For eksempel cover, canvas, lineup" aria-label="Ekstra tjeneste" />
          <button className="btn" onClick={() => act(supabase.from('song_admin').upsert({ song_id: song.id, ekstra_tjeneste: ekstra.trim() || null }), 'Lagret')}>Lagre</button></div></div>
      {tasks.length > 0 && <div className="card"><h2>Oppgaver</h2>
        {tasks.map((t) => <div className="row" key={t.id}><span>{name(t.artist_id)} · {t.type}</span><span className="muted">{fmt(t.due)} · {t.done_at ? 'levert' : rel(t.due)}</span></div>)}</div>}
      {chatOpen(x) && <div className="card"><h2>Fakturering</h2>
        {reqs.map((r) => (
          <div className="row" key={r.id}><div>{name(r.artist_id)} · {kr(r.fee)}
            <div className="muted">{r.fakturert_belop ? 'Fakturert ' + kr(r.fakturert_belop) + (r.betalt_at ? ' · betalt' : '') : r.klar_for_faktura_at ? 'Klar for faktura' : 'Ikke klar'}</div></div>
            <div>
              <button className={'btn ' + (r.klar_for_faktura_at ? '' : 'pri')} onClick={() => act(supabase.from('requests').update({ klar_for_faktura_at: r.klar_for_faktura_at ? null : new Date().toISOString() }).eq('id', r.id))}>{r.klar_for_faktura_at ? 'Fjern klar' : 'Sett klar for faktura'}</button>{' '}
              {r.fakturert_belop && !r.betalt_at && <button className="btn" onClick={() => act(supabase.from('requests').update({ betalt_at: new Date().toISOString() }).eq('id', r.id))}>Marker betalt</button>}
            </div></div>
        ))}</div>}
      <div className="card"><h2>Gruppechat</h2>
        <Chat songId={song.id} me={me} myName={myName} note={chatOpen(x) ? null : 'Artistene ser chatten først når alle har sagt ja. Du som admin er med i alle chatter.'} />
      </div>
    </main>
  )
}
