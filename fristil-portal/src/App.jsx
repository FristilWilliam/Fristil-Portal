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
