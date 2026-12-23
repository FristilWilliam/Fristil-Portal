import React, { useEffect, useState, useCallback } from 'react'
import { supabase } from './supabase.js'
import { pushSupported, isStandalone, isIOS, pushState, enablePush, disablePush, registerSW } from './push.js'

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

function useAutoRefresh(load) {
  useEffect(() => {
    const go = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', go); window.addEventListener('focus', go)
    const t = setInterval(go, 60000)
    return () => { document.removeEventListener('visibilitychange', go); window.removeEventListener('focus', go); clearInterval(t) }
  }, [load])
}
const iso = (d) => d.toISOString().slice(0, 10)
function dueDates(levering) {
  const s = toD(levering), a = new Date(s), b = new Date(s)
  const under = levering < iso(new Date(Date.now() + 30 * 864e5))
  if (under) { a.setUTCDate(a.getUTCDate() - 14); b.setUTCDate(b.getUTCDate() - 21) } else { a.setUTCMonth(a.getUTCMonth() - 1); b.setUTCMonth(b.getUTCMonth() - 2) }
  return { song: iso(a), prod: iso(b) }
}
const short = (s) => { if (!s) return ''; const d = toD(s); return d.getUTCDate() + '. ' + MONTHS[d.getUTCMonth()] }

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
      <div style={{ fontWeight: 900, letterSpacing: '.04em', fontSize: 34, color: '#fff', marginBottom: 18 }}>FRISTIL®</div>
      <h1>Logg inn</h1>
      <p className="sub">Se forespørsler, frister og utbetalinger for låtene dine.</p>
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


/* ---------- push-varsler ---------- */
function PushBox({ me }) {
  const [st, setSt] = useState(null)
  useEffect(() => { registerSW().then(() => pushState()).then(setSt) }, [])
  if (st === null) return null
  if (isIOS() && !isStandalone()) return (
    <div className="note">Vil du ha varsler på iPhone? Trykk Del-knappen i Safari, velg «Legg til på Hjem-skjerm», og åpne portalen derfra. Da kan du slå på varsler.</div>
  )
  if (st === 'unsupported') return null
  if (st === 'denied') return <div className="note">Varsler er blokkert i nettleseren. Slå dem på i innstillingene for dette nettstedet for å få beskjed om nye forespørsler.</div>
  if (st === 'on') return (
    <div className="note" style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
      <span>Varsler er på på denne enheten.</span>
      <button className="btn" onClick={async () => { await disablePush(); setSt('off') }}>Slå av</button>
    </div>
  )
  return (
    <div className="note" style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
      <span>Få beskjed når du får en ny forespørsel.</span>
      <button className="btn pri" onClick={async () => { const r = await enablePush(me); if (r === 'on') { setSt('on'); toast('Varsler er på') } else toast(r.startsWith('error') ? 'Feil: ' + r.slice(6) : 'Varsler ble ikke tillatt') }}>Slå på varsler</button>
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

function Admin({ me, myName }) {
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

      {modal && <DealModal artists={d.profiles.filter((p) => p.role === 'artist')} close={() => setModal(false)} done={(id) => { setModal(false); setTab('pipeline'); load().then(() => setOpenId(id)) }} />}
    </main>
  )
}

function DealModal({ artists, close, done }) {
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
  useAutoRefresh(load)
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
        <div className="brand" style={{ fontWeight: 900, letterSpacing: '.04em', fontSize: 22, color: '#fff' }}>FRISTIL®</div>
        {session && profile && !profile.missing && <div className="who"><span className="muted">{profile.name}{profile.role === 'admin' ? ' · admin' : ''}</span><button className="btn" onClick={() => supabase.auth.signOut()}>Logg ut</button></div>}
      </header>
      {body}
      <div id="toast" role="status" />
    </>
  )
}
