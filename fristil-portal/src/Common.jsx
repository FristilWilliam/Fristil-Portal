import React, { useEffect, useState, useCallback } from 'react'
import { supabase } from './supabase.js'
import { isStandalone, isIOS, pushState, enablePush, disablePush, registerSW } from './push.js'
import { fmt, toast, run } from './util.jsx'

/* ---------- push-varsler ---------- */
export function PushBox({ me }) {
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
export function Chat({ songId, me, myName, canWrite = true, note }) {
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
