// Service layer: the scanned machine (?serial=), its repair history, Stripe part orders and the repair-minute meter.
import { api } from './api'
export type Repair = { id: number; serial: string; part: string; symptom: string; fix: string; created: number }
export type Order = {
  id: number; serial: string; sku: string; qty: number; cents: number; name: string
  status: 'pending' | 'paid'; url: string | null; stripe?: boolean; error?: string
}
export type Machine = {
  serial: string; model: string; owner: string; site: string; country: string; installed: string
  repairs: Repair[]; orders: Order[]
}
export type CatalogItem = { name: string; cents: number; parts: string[] }

type ServiceState = {
  serial: string; machine: Machine | null; catalog: Record<string, CatalogItem>
  order: Order | null; sessionStart: number | null; flash: string | null
}

const params = new URLSearchParams(location.search)
let state: ServiceState = { serial: params.get('serial') ?? '', machine: null, catalog: {}, order: null, sessionStart: null, flash: null }
const listeners = new Set<() => void>()
export const getService = () => state
export const subscribeService = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
const set = (patch: Partial<ServiceState>) => { state = { ...state, ...patch }; listeners.forEach(f => f()) }

export const money = (cents: number) => `$${(cents / 100).toFixed(2)}`
/** Same rule as store.billable_minutes: under 30 s is free, then round up to whole minutes. */
export const billableMinutes = (seconds: number) => (seconds < 30 ? 0 : Math.ceil(seconds / 60))
export const CENTS_PER_MINUTE = 100 // same as CENTS_PER_MINUTE in store.py

export async function loadMachine() {
  api('/api/catalog').then(r => r.json()).then(catalog => set({ catalog })).catch(() => {})
  if (!state.serial) return
  const r = await api(`/api/machine?serial=${encodeURIComponent(state.serial)}`)
  if (r.ok) set({ machine: await r.json() })
}

let poll = 0
function watchOrder(order: Order) {
  set({ order })
  clearInterval(poll)
  if (order.status === 'paid' || !order.url) return
  poll = window.setInterval(async () => {
    const r = await api(`/api/order?id=${order.id}`)
    if (!r.ok) return
    const o: Order = await r.json()
    if (o.status === 'paid') { clearInterval(poll); set({ order: o, flash: 'Payment received' }); loadMachine() }
  }, 2500)
}

export async function orderPart(sku: string, qty = 1) {
  const r = await api('/api/checkout', { method: 'POST', body: JSON.stringify({ serial: state.serial, sku, qty }) })
  const o = await r.json()
  if (!r.ok) { set({ flash: o.error ?? 'Order failed' }); return }
  watchOrder(o)
  loadMachine()
}

export const closeOrder = () => { clearInterval(poll); set({ order: null }) }
export const clearFlash = () => set({ flash: null })
export const setSessionStart = (t: number | null) => set({ sessionStart: t })

/** Agent commands that belong to the service layer, not the 3D engine. Returns null if not ours. */
export function serviceCommand(cmd: { action: string; [k: string]: unknown }): string | null {
  if (cmd.action === 'checkout') { watchOrder(cmd.order as Order); loadMachine(); return 'checkout shown on screen' }
  if (cmd.action === 'repair_logged') { set({ flash: `Repair logged: ${String(cmd.fix)}` }); loadMachine(); return 'repair shown' }
  return null
}

// Back from Stripe Checkout: /?serial=..&order=ID shows that order's status.
const returning = Number(params.get('order'))
if (returning) api(`/api/order?id=${returning}`).then(r => r.ok ? r.json() : null).then(o => o && watchOrder(o))
