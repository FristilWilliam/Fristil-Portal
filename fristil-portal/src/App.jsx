import React, { useEffect, useState, useCallback } from 'react'
import { supabase } from './supabase.js'

/* ---------- hjelpere ---------- */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'des']
const todayISO = () => new Date().toISOString().slice(0, 10)
const toD = (s) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)) }
const fmt = (s) => { if (!s) return ''; const d = toD(s); return d.getUTCDate() + '. ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear() }
const diff = (a, b) => Math.round((toD(a) - toD(b)) / 864e5)
const rel = (d) => { const n = diff(d, todayISO()); return n < 0 ? -n + ' dager forsinket' : n === 0 ? 'i dag' : 'om ' + n + ' dager' }
const kr = (n) => new Intl.NumberFormat('nb-NO').format(n || 0) + ' kr'
const daysSince = (ts) => Math.floor((Date.now() - new Date(ts).getTime()) / 864e5)
const expired = (r) => r.answer === 'venter' && r.sent_at && daysSince(r.sent_at) >= 7

function songStatus(song, reqs, tasks) {
  if (!song.sent_at) return 'Ny'
  if (reqs.some((r) => r.answer === 'nei')) return 'Avslått'
  if (reqs.some((r) => r.answer !== 'ja')) return 'Forespurt'
  if (tasks.length && tasks.every((t) => t.done_at)) return 'Levert'
  if (tasks.some((t) => t.done_at)) return 'Pågår'
  return 'Godkjent'
}
const CL = { Ny: 'c-n', Forespurt: 'c-w', Godkjent: 'c-a', Pågår: 'c-a', Levert: 'c-g', Avslått: 'c-c' }
const Chip = ({ s }) => <span className={'chip ' + CL[s]}>{s}</span>
const AnsChip = ({ r }) => {
  const a = expired(r) ? 'utløpt' : r.answer
  const c = a === 'ja' ? 'c-g' : a === 'nei' ? 'c-c' : 'c-w'
  return <span className={'chip ' + c}>{a === 'ja' ? 'Ja' : a === 'nei' ? 'Nei' : a === 'utløpt' ? 'Utløpt' : 'Venter'}</span>
}
const chatOpen = (st) => ['Godkjent', 'Pågår', 'Levert'].includes(st)

/* ---------- toast ---------- */
let toastTimer
function toast(msg) {
  const el = document.getElementById('toast')
  el.textContent = msg; el.classList.add('on')
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 2800)
}
async function run(p, okMsg) {
  const res = await p
  if (res.error) { toast('Feil: ' + res.error.message); return false }
  if (okMsg) toast(okMsg)
  return true
}

/* ---------- innlogging ---------- */
function Login() {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState('login')
  async function submit(e) {
    e.preventDefault(); setErr(''); setBusy(true)
    if (mode === 'reset') {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
      setBusy(false)
      if (error) setErr(error.message); else toast('Sjekk e-posten din for en lenke')
      return
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password: pw })
    setBusy(false)
    if (error) setErr('Feil e-post eller passord')
  }
  return (
    <div className="login">
      <h1>Fristil artistportal</h1>
      <p className="sub">Logg inn for å se forespørsler og frister.</p>
      <form className="card" onSubmit={submit}>
        <div className="f"><label htmlFor="em">E-post</label><input id="em" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        {mode === 'login' && <div className="f"><label htmlFor="pw">Passord</label><input id="pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></div>}
        {err && <div className="err">{err}</div>}
        <button className="btn pri" disabled={busy}>{mode === 'login' ? 'Logg inn' : 'Send lenke'}</button>
        <p className="muted"><button type="button" className="btn link" onClick={() => setMode(mode === 'login' ? 'reset' : 'login')}>{mode === 'login' ? 'Glemt passord?' : 'Tilbake til innlogging'}</button></p>
      </form>
    </div>
  )
}

/* ---------- chat ---------- */
function Chat({ songId, me, myName, canWrite = true, note }) {
  const [msgs, setMsgs] = useState([])
  const [names, setNames] = useState({})
  const [text, setText] = useState('')
  const load = useCallback(async () => {
    const { data } = await supabase.from('messages').select('*').eq('song_id', songId).order('created_at')
    setMsgs(data || [])
    const { data: ps } = await supabase.rpc('chat_names', { p_song: songId })
    const map = {}; (ps || []).forEach((p) => (map[p.id] = p.name)); map[me] = myName
    setNames(map)
  }, [songId, me, myName])
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t) }, [load])
  useEffect(() => { const el = document.getElementById('chat'); if (el) el.scrollTop = el.scrollHeight }, [msgs.length])
  async function send() {
    const body = text.trim(); if (!body) return
    if (await run(supabase.from('messages').insert({ song_id: songId, author_id: me, body }))) { setText(''); load() }
  }
  const link = (t) => t.split(/(https?:\/\/\S+)/g).map((p, i) => /^https?:\/\//.test(p) ? <a key={i} href={p} target="_blank" rel="noopener noreferrer">{p}</a> : p)
  return (
    <div>
      {note && <p className="muted">{note}</p>}
      <div className="chat" id="chat">
        {msgs.length === 0 && <div className="empty">Ingen meldinger ennå.</div>}
        {msgs.map((m) => (
          <div key={m.id} className={'msg ' + (m.author_id === me ? 'me' : '')}>
            <small>{names[m.author_id] || '…'} · {fmt(m.created_at)}</small>{link(m.body)}
          </div>
        ))}
      </div>
      {canWrite && (
        <div className="send">
          <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="Skriv en melding eller lim inn en lenke" aria-label="Melding" />
          <button className="btn pri" onClick={send}>Send</button>
        </div>
      )}
    </div>
  )
}

/* ---------- admin ---------- */
function useAdminData() {
  const [d, setD] = useState(null)
  const load = useCallback(async () => {
    const [s, r, t, p] = await Promise.all([
      supabase.from('songs').select('*').order('id', { ascending: false }),
      supabase.from('requests').select('*'),
      supabase.from('tasks').select('*'),
      supabase.from('profiles').select('id,name,role'),
    ])
    const err = s.error || r.error || t.error || p.error
    if (err) { toast('Feil: ' + err.message); return }
    setD({ songs: s.data, reqs: r.data, tasks: t.data, profiles: p.data })
  }, [])
  useEffect(() => { load() }, [load])
  return [d, load]
}

function Admin({ me, myName }) {
  const [d, load] = useAdminData()
  const [openId, setOpenId] = useState(null)
  const [modal, setModal] = useState(false)
  if (!d) return <main><p className="muted">Laster …</p></main>
  const name = (id) => d.profiles.find((p) => p.id === id)?.name || 'Ukjent'
  const rq = (id) => d.reqs.filter((r) => r.song_id === id)
  const tk = (id) => d.tasks.filter((t) => t.song_id === id)
  const st = (s) => songStatus(s, rq(s.id), tk(s.id))
  const song = d.songs.find((s) => s.id === openId)
  if (song) return <AdminSong {...{ song, d, name, rq, tk, st, me, myName, load, back: () => setOpenId(null) }} />

  const group = (s) => { const x = st(s); return x === 'Pågår' ? 'Godkjent' : x }
  const cols = ['Ny', 'Forespurt', 'Godkjent', 'Levert', 'Avslått']
  const att = []
  d.songs.forEach((s) => {
    const x = st(s)
    if (x === 'Ny') att.push({ s, t: 'Ikke sendt til artistene ennå' })
    if (x === 'Avslått') att.push({ s, t: 'Minst én artist har sagt nei. Finn en erstatter eller juster honoraret.' })
    if (x === 'Forespurt') rq(s.id).filter((r) => r.answer === 'venter').forEach((r) =>
      att.push({ s, t: name(r.artist_id) + (expired(r) ? ': forespørselen er utløpt' : ' har ikke svart på ' + daysSince(r.sent_at) + ' dager') }))
    tk(s.id).filter((t) => !t.done_at && diff(t.due, todayISO()) < 0).forEach((t) =>
      att.push({ s, t: name(t.artist_id) + ': ' + t.type.toLowerCase() + ' er ' + rel(t.due) }))
  })
  const count = (c) => d.songs.filter((s) => group(s) === c).length
  return (
    <main>
      <h1>Oversikt</h1>
      <p className="sub">Alle låter og hva som krever handling i dag, {fmt(todayISO())}.</p>
      <div className="tiles">
        <div className="tile"><b>{att.length}</b><span>krever handling</span></div>
        <div className="tile"><b>{count('Forespurt')}</b><span>venter på svar</span></div>
        <div className="tile"><b>{count('Godkjent')}</b><span>godkjent / pågår</span></div>
        <div className="tile"><b>{count('Levert')}</b><span>levert</span></div>
      </div>
      <div className="card"><h2>Krever handling</h2>
        {att.length === 0 && <p className="empty">Ingenting venter i dag.</p>}
        {att.map((a, i) => (
          <div className="row" key={i}><div>
            <button className="btn link" onClick={() => setOpenId(a.s.id)}><span className="mono">Track {a.s.id}</span> · {a.s.kunde_navn}</button>
            <div className="muted">{a.t}</div></div></div>
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>Pipeline</h2><button className="btn pri" onClick={() => setModal(true)}>Ny deal</button>
      </div>
      <div className="board">
        {cols.map((c) => (
          <div className="col" key={c}><h3>{c} · {count(c)}</h3>
            {d.songs.filter((s) => group(s) === c).map((s) => {
              const rs = rq(s.id)
              return (
                <button className="mini" key={s.id} onClick={() => setOpenId(s.id)}>
                  <b>{s.kunde_navn}</b><span className="mono">Track {s.id} · k{s.kunde_id}{s.type !== 'Låt' ? ' · ' + s.type : ''}</span>
                  <div className="muted">Levering {fmt(s.levering)}</div>
                  {s.sent_at && <div className="muted">{rs.filter((r) => r.answer === 'ja').length} av {rs.length} har sagt ja</div>}
                </button>
              )
            })}
          </div>
        ))}
      </div>
      {modal && <DealModal artists={d.profiles.filter((p) => p.role === 'artist')} close={() => setModal(false)} done={(id) => { setModal(false); load().then(() => setOpenId(id)) }} />}
    </main>
  )
}

function DealModal({ artists, close, done }) {
  const [f, setF] = useState({ kunde_navn: '', kunde_id: '', levering: '', type: 'Låt', has_intro: false, has_outro: false, produsent_id: '', notat: '' })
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
    toast('Deal opprettet. Send forespørslene når du er klar.')
    done(data.id)
  }
  const opts = <><option value="">Velg artist</option>{artists.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</>
  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal" role="dialog" aria-label="Ny deal">
        <h1 style={{ fontSize: 18, marginBottom: 12 }}>Ny deal</h1>
        <div className="f"><label htmlFor="d-k">Kunde</label><input id="d-k" value={f.kunde_navn} onChange={(e) => set('kunde_navn', e.target.value)} /></div>
        <div className="f"><label htmlFor="d-id">Kunde-ID (for eksempel 746)</label><input id="d-id" value={f.kunde_id} onChange={(e) => set('kunde_id', e.target.value)} /></div>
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
  const act = async (p, msg) => { if (await run(p, msg)) load() }
  const sendAll = () => act((async () => {
    const t = new Date().toISOString()
    const a = await supabase.from('songs').update({ sent_at: t }).eq('id', song.id)
    if (a.error) return a
    return supabase.from('requests').update({ sent_at: t }).eq('song_id', song.id).eq('answer', 'venter')
  })(), 'Forespørsler sendt')
  return (
    <main>
      <button className="btn back" onClick={back}>← Oversikt</button>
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

/* ---------- artist ---------- */
function Artist({ me, myName }) {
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
  const due = (() => {
    const s = toD(song.levering)
    const under = song.levering < new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)
    const a = new Date(s), b = new Date(s)
    if (under) { a.setUTCDate(a.getUTCDate() - 14); b.setUTCDate(b.getUTCDate() - 21) } else { a.setUTCMonth(a.getUTCMonth() - 1); b.setUTCMonth(b.getUTCMonth() - 2) }
    return { song: a.toISOString().slice(0, 10), prod: b.toISOString().slice(0, 10) }
  })()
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
          {song.type === 'Låt' && <div className="row"><span>Frist for produsent</span><b>{fmt(due.prod)}</b></div>}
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

/* ---------- skall ---------- */
export default function App() {
  const [session, setSession] = useState(undefined)
  const [profile, setProfile] = useState(null)
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    if (!session) { setProfile(null); return }
    supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle().then(({ data }) => setProfile(data || { missing: true }))
  }, [session])
  let body
  if (session === undefined) body = <main><p className="muted">Laster …</p></main>
  else if (!session) body = <Login />
  else if (!profile) body = <main><p className="muted">Laster …</p></main>
  else if (profile.missing) body = <main><p>Brukeren din har ikke fått en profil ennå. Kontakt Fristil.</p></main>
  else if (profile.role === 'admin') body = <Admin me={profile.id} myName={profile.name} />
  else body = <Artist me={profile.id} myName={profile.name} />
  return (
    <>
      <header>
        <div className="brand">Fristil<span>artistportal</span></div>
        {session && profile && !profile.missing && <div className="who"><span className="muted">{profile.name}{profile.role === 'admin' ? ' · admin' : ''}</span><button className="btn" onClick={() => supabase.auth.signOut()}>Logg ut</button></div>}
      </header>
      {body}
      <div id="toast" role="status" />
    </>
  )
}
