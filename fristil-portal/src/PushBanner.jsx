import React, { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { isStandalone, isIOS, pushState, enablePush, disablePush, registerSW } from './push.js'

const bar = { position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 40, background: '#fff', borderTop: '1px solid #d9dce3', padding: '10px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, fontSize: 14 }

export default function PushBanner() {
  const [uid, setUid] = useState(null)
  const [st, setSt] = useState(null)
  const [msg, setMsg] = useState('')
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('push-hidden') === '1' } catch (e) { return false } })
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUid(data.session ? data.session.user.id : null))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setUid(s ? s.user.id : null))
    return () => sub.subscription.unsubscribe()
  }, [])
  useEffect(() => { if (uid) registerSW().then(() => pushState()).then(setSt) }, [uid])
  if (!uid || st === null || st === 'unsupported') return null
  const hide = () => { setHidden(true); try { localStorage.setItem('push-hidden', '1') } catch (e) { /* ignorer */ } }
  if (st === 'on') return null
  if (hidden) return null
  if (isIOS() && !isStandalone()) return (
    <div style={bar}><span>Vil du ha varsler på iPhone? Trykk Del i Safari, velg «Legg til på Hjem-skjerm», og åpne portalen derfra.</span><button className="btn" onClick={hide}>Lukk</button></div>
  )
  if (st === 'denied') return (
    <div style={bar}><span>Varsler er blokkert i nettleseren. Slå dem på i innstillingene for dette nettstedet.</span><button className="btn" onClick={hide}>Lukk</button></div>
  )
  return (
    <div style={bar}>
      <span>{msg || 'Få beskjed når du får en ny forespørsel.'}</span>
      <span style={{ display: 'flex', gap: 8 }}>
        <button className="btn" onClick={hide}>Ikke nå</button>
        <button className="btn pri" onClick={async () => { const r = await enablePush(uid); if (r === 'on') setSt('on'); else setMsg(r.startsWith('error') ? 'Feil: ' + r.slice(6) : 'Varsler ble ikke tillatt') }}>Slå på varsler</button>
      </span>
    </div>
  )
}
export { disablePush }
