import React, { useEffect, useState, useCallback } from 'react'

/* ---------- hjelpere ---------- */
export const MONTHS = ['jan', 'feb', 'mar', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'des']
export const todayISO = () => new Date().toISOString().slice(0, 10)
export const toD = (s) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)) }
export const fmt = (s) => { if (!s) return ''; const d = toD(s); return d.getUTCDate() + '. ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear() }
export const diff = (a, b) => Math.round((toD(a) - toD(b)) / 864e5)
export const rel = (d) => { const n = diff(d, todayISO()); return n < 0 ? -n + ' dager forsinket' : n === 0 ? 'i dag' : 'om ' + n + ' dager' }
export const kr = (n) => new Intl.NumberFormat('nb-NO').format(n || 0) + ' kr'
export const daysSince = (ts) => Math.floor((Date.now() - new Date(ts).getTime()) / 864e5)
export const expired = (r) => r.answer === 'venter' && r.sent_at && daysSince(r.sent_at) >= 7

export function songStatus(song, reqs, tasks) {
  if (!song.sent_at) return 'Ny'
  if (reqs.some((r) => r.answer === 'nei')) return 'Avslått'
  if (reqs.some((r) => r.answer !== 'ja')) return 'Forespurt'
  if (tasks.length && tasks.every((t) => t.done_at)) return 'Levert'
  if (tasks.some((t) => t.done_at)) return 'Pågår'
  return 'Godkjent'
}
export const CL = { Ny: 'c-n', Forespurt: 'c-w', Godkjent: 'c-a', Pågår: 'c-a', Levert: 'c-g', Avslått: 'c-c' }
export const Chip = ({ s }) => <span className={'chip ' + CL[s]}>{s}</span>
export const AnsChip = ({ r }) => {
  const a = expired(r) ? 'utløpt' : r.answer
  const c = a === 'ja' ? 'c-g' : a === 'nei' ? 'c-c' : 'c-w'
  return <span className={'chip ' + c}>{a === 'ja' ? 'Ja' : a === 'nei' ? 'Nei' : a === 'utløpt' ? 'Utløpt' : 'Venter'}</span>
}
export const chatOpen = (st) => ['Godkjent', 'Pågår', 'Levert'].includes(st)

export function useAutoRefresh(load) {
  useEffect(() => {
    const go = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', go); window.addEventListener('focus', go)
    const t = setInterval(go, 60000)
    return () => { document.removeEventListener('visibilitychange', go); window.removeEventListener('focus', go); clearInterval(t) }
  }, [load])
}
export const iso = (d) => d.toISOString().slice(0, 10)
export function dueDates(levering) {
  const s = toD(levering), a = new Date(s), b = new Date(s)
  const under = levering < iso(new Date(Date.now() + 30 * 864e5))
  if (under) { a.setUTCDate(a.getUTCDate() - 14); b.setUTCDate(b.getUTCDate() - 21) } else { a.setUTCMonth(a.getUTCMonth() - 1); b.setUTCMonth(b.getUTCMonth() - 2) }
  return { song: iso(a), prod: iso(b) }
}
export const short = (s) => { if (!s) return ''; const d = toD(s); return d.getUTCDate() + '. ' + MONTHS[d.getUTCMonth()] }

/* ---------- toast ---------- */
let toastTimer
export function toast(msg) {
  const el = document.getElementById('toast')
  el.textContent = msg; el.classList.add('on')
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 2800)
}
export async function run(p, okMsg) {
  const res = await p
  if (res.error) { toast('Feil: ' + res.error.message); return false }
  if (okMsg) toast(okMsg)
  return true
}
