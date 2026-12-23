import React, { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { toast } from './util.jsx'
import { Admin } from './Admin.jsx'
import { Artist } from './ArtistView.jsx'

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

function SetPassword({ done }) {
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault(); setErr('')
    if (pw.length < 8) { setErr('Passordet må ha minst 8 tegn'); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (error) setErr(error.message); else { toast('Passord lagret'); done() }
  }
  return (
    <div className="login">
      <div style={{ fontWeight: 900, letterSpacing: '.04em', fontSize: 34, color: '#fff', marginBottom: 18 }}>FRISTIL®</div>
      <h1>Velg passord</h1>
      <p className="sub">Velkommen! Velg et passord for å logge inn senere.</p>
      <form className="card" onSubmit={submit}>
        <div className="f"><label htmlFor="np">Nytt passord (minst 8 tegn)</label><input id="np" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></div>
        {err && <div className="err">{err}</div>}
        <button className="btn pri" disabled={busy}>Lagre passord</button>
      </form>
    </div>
  )
}

function VerifyLink({ link, ok }) {
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function go() {
    setErr(''); setBusy(true)
    const { error } = await supabase.auth.verifyOtp({ token_hash: link.token_hash, type: link.type })
    setBusy(false)
    if (error) setErr('Lenken er utløpt eller allerede brukt. Gå til innlogging og trykk «Glemt passord?» for å få en ny.'); else ok()
  }
  return (
    <div className="login">
      <div style={{ fontWeight: 900, letterSpacing: '.04em', fontSize: 34, color: '#fff', marginBottom: 18 }}>FRISTIL®</div>
      <h1>{link.type === 'invite' ? 'Velkommen' : 'Nytt passord'}</h1>
      <p className="sub">Trykk på knappen for å fortsette og velge passord.</p>
      <div className="card">
        {err && <div className="err">{err}</div>}
        <button className="btn pri" disabled={busy} onClick={go}>Fortsett</button>
        {err && <p className="muted"><button type="button" className="btn link" onClick={() => { window.history.replaceState(null, '', window.location.pathname); window.location.reload() }}>Til innlogging</button></p>}
      </div>
    </div>
  )
}

const readLink = () => { const q = new URLSearchParams(window.location.search); const th = q.get('token_hash'), ty = q.get('type'); return th && ['invite', 'recovery'].includes(ty) ? { token_hash: th, type: ty } : null }

/* ---------- skall ---------- */
export default function App() {
  const [session, setSession] = useState(undefined)
  const [profile, setProfile] = useState(null)
  const [link, setLink] = useState(readLink)
  const [needPw, setNeedPw] = useState(() => /type=(invite|recovery)/.test(window.location.hash))
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => { if (e === 'PASSWORD_RECOVERY') setNeedPw(true); setSession(s) })
    return () => sub.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    if (!session) { setProfile(null); return }
    supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle().then(({ data }) => setProfile(data || { missing: true }))
  }, [session])
  let body
  if (link) body = <VerifyLink link={link} ok={() => { window.history.replaceState(null, '', window.location.pathname); setLink(null); setNeedPw(true) }} />
  else if (session === undefined) body = <main><p className="muted">Laster …</p></main>
  else if (!session) body = <Login />
  else if (needPw) body = <SetPassword done={() => { window.history.replaceState(null, '', window.location.pathname); setNeedPw(false) }} />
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
