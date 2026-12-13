import { api } from '../api'

export type Tab = 'overview' | 'buyers' | 'orders' | 'products' | 'billing'
export type Product = { id: number; name: string; model: string; category: string; fee_cents: number; description: string; manual_chars: number; docs: number; machines: number; updated: number }
export type Buyer = { id: number; label: string; name: string; machines: number; minutes: number; calls: number; sessions: number; last_active: number | null; repairs: number }
export type Machine = { serial: string; model: string; owner: string; site: string; country: string; installed: string; buyer_id: number; fee_cents: number; repairs: number; last_repair: number | null; minutes: number }
export type Invoice = { id: string; reason: string; status: string; subtotal: number; total: number; due: number; created: number; url?: string | null; lines: { description: string; amount: number }[] }
export type PartOrder = { id: number; serial: string; sku: string; qty: number; cents: number; status: 'pending' | 'paid'; created: number; site: string | null; country: string | null; model: string | null; buyer_id: number | null; label: string | null; buyer: string | null; name: string }
export type PlanInfo = { name: string; fee: number; credit: number }
export type Session = { id: string; client_secret?: string; url?: string }
export type Dash = {
  oem: { name: string; city: string }
  credits: { granted: number; minutes: number; used: number; balance: number; overage: number }
  products: Product[]
  buyers: Buyer[]
  daily: { buyer_id: number; day: string; minutes: number; calls: number }[]
  machines: Machine[]
  top_parts: { part: string; n: number }[]
  recent_repairs: { id: number; serial: string; part: string; symptom: string; fix: string; created: number }[]
  sessions: { n: number; minutes: number; unbilled: number }
  orders: { n: number; paid_cents: number }
  stripe: boolean
  signed_up: boolean
  plan: string | null
  plans: Record<string, PlanInfo>
  order_list: PartOrder[]
  onboarded: number
  cents_per_minute: number
  invoices: Invoice[]
  clock: { time: number; status: string } | null
  stripe_error?: string
}
export type Ctx = {
  d: Dash
  busy: string
  pay: (s: Session, title?: string) => void
  onboard: (buyerId?: number) => void
  act: (name: string, fn: () => Promise<string | void>) => Promise<void>
  go: (t: Tab) => void
}

export const TONES = ['bg-blue-600', 'bg-sky-500', 'bg-violet-500', 'bg-teal-500', 'bg-amber-500', 'bg-slate-500']
export const tone = (d: Dash, buyerId: number) => TONES[Math.max(0, d.buyers.findIndex(b => b.id === buyerId)) % TONES.length]
export const PACKS = [10000, 25000, 50000] // credit packs a maker can buy, in cents
export const PLAN_ORDER = ['payg', 'starter', 'growth', 'scale']

export async function post(path: string, body: object = {}) {
  const r = await api(path, { method: 'POST', body: JSON.stringify(body) })
  const j = await r.json()
  if (!r.ok) throw new Error(j.error ?? r.statusText)
  return j
}

export function ago(t: number | null) {
  if (!t) return 'never'
  const s = Date.now() / 1000 - t
  return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`
}

/** The last n UTC days (matches the server's date()), oldest first, with each buyer's minutes. */
export function perDay(d: Dash, n = 14, only?: number) {
  return Array.from({ length: n }, (_, i) => {
    const day = new Date(Date.now() - (n - 1 - i) * 86400000).toISOString().slice(0, 10)
    const parts = d.buyers.filter(b => only === undefined || b.id === only)
      .map(b => ({ buyer: b, minutes: d.daily.find(x => x.day === day && x.buyer_id === b.id)?.minutes ?? 0 })).filter(p => p.minutes)
    return { day, parts, total: parts.reduce((s, p) => s + p.minutes, 0) }
  })
}
