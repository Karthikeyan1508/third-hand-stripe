// Partner portal (/?view=maker): the machine maker's workspace: customers, parts orders, products and knowledge, billing.
import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Boxes, Hand, LayoutDashboard, Package, Plus, Users, Wallet, X, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api } from './api'
import { Billing } from './portal/Billing'
import { Buyers } from './portal/Buyers'
import { Onboard } from './portal/Onboard'
import { Orders } from './portal/Orders'
import { Overview } from './portal/Overview'
import { Pay } from './portal/Pay'
import { Products } from './portal/Products'
import { Pill } from './portal/ui'
import type { Ctx, Dash, Session, Tab } from './portal/shared'

type Item = { id: Tab; label: string; icon: LucideIcon }
const NAV: { group: string; items: Item[] }[] = [
  { group: 'Workspace', items: [{ id: 'overview', label: 'Overview', icon: LayoutDashboard }, { id: 'buyers', label: 'Customers', icon: Users }, { id: 'orders', label: 'Parts orders', icon: Package }] },
  { group: 'Catalog', items: [{ id: 'products', label: 'Products and knowledge', icon: Boxes }] },
  { group: 'Account', items: [{ id: 'billing', label: 'Plan and billing', icon: Wallet }] },
]
const ITEMS = NAV.flatMap(g => g.items)
const tabFromHash = (): Tab => (ITEMS.find(n => n.id === location.hash.slice(1))?.id ?? 'overview')

export default function Maker() {
  const [d, setD] = useState<Dash | null>(null)
  const [tab, setTab] = useState<Tab>(tabFromHash)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [pk, setPk] = useState('')
  const [paying, setPaying] = useState<{ session: Session; title: string } | null>(null)
  const [onboarding, setOnboarding] = useState<{ buyer?: number } | null>(null)
  const load = useCallback(() => api('/api/dashboard').then(r => r.json()).then(setD), [])
  const go = (t: Tab) => { location.hash = t; setTab(t); scrollTo({ top: 0 }) }
  useEffect(() => {
    // returning from Stripe's hosted checkout (used when no publishable key is set)
    const id = new URLSearchParams(location.search).get('confirm')
    if (id) {
      history.replaceState(null, '', '/?view=maker#billing')
      api(`/api/confirm?session=${id}`).then(r => r.json()).then(j => setMsg(j.error ?? 'Payment received.')).then(load)
    }
    api('/api/config').then(r => r.json()).then(j => setPk(j.stripe_pk ?? '')).catch(() => {})
    load(); const t = setInterval(load, 5000)
    const onHash = () => setTab(tabFromHash())
    addEventListener('hashchange', onHash)
    return () => { clearInterval(t); removeEventListener('hashchange', onHash) }
  }, [load])
  const act: Ctx['act'] = async (name, fn) => {
    setBusy(name); setMsg('')
    try { const m = await fn(); if (m) setMsg(m) } catch (e) { setMsg(e instanceof Error ? e.message : String(e)) }
    setBusy(''); load()
  }
  const pay: Ctx['pay'] = (session, title = 'Pay Third Hand') => { if (session.url) location.href = session.url; else setPaying({ session, title }) }
  const paid = useCallback((result: string) => {
    setPaying(null); load()
    setMsg(result === 'signed up' ? 'Plan active and card saved. Plan credits are added.' : result === 'credits added' ? 'Payment received. Credits added.' : 'Payment received.')
  }, [load])
  if (!d) return <div className="portal grid h-dvh place-items-center text-muted-foreground">Loading…</div>
  const ctx: Ctx = { d, busy, act, go, pay, onboard: buyer => setOnboarding({ buyer }) }
  const here = ITEMS.find(n => n.id === tab)!
  return (
    <div className="portal min-h-dvh lg:grid lg:grid-cols-[232px_1fr]">
      <aside className="bg-[oklch(0.2_0.03_265)] p-3 text-slate-300 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col">
        <div className="flex items-center gap-2.5 px-2 py-2">
          <div className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground"><Hand className="size-4" /></div>
          <div className="text-[15px] font-semibold text-white">Third Hand</div>
        </div>
        <nav className="mt-3 flex gap-1 overflow-x-auto lg:mt-5 lg:flex-1 lg:flex-col lg:gap-0.5" aria-label="Portal">
          {NAV.map(g => (
            <div key={g.group} className="flex gap-1 lg:mb-3 lg:flex-col lg:gap-0.5">
              <div className="hidden px-2.5 pb-1 text-[11px] font-medium tracking-wide text-slate-500 uppercase lg:block">{g.group}</div>
              {g.items.map(n => (
                <button key={n.id} onClick={() => go(n.id)} aria-current={tab === n.id ? 'page' : undefined}
                  className={`flex shrink-0 items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] transition-colors ${tab === n.id ? 'bg-white/10 font-medium text-white' : 'hover:bg-white/5 hover:text-white'}`}>
                  <n.icon className="size-4" />{n.label}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="mt-3 hidden border-t border-white/10 pt-3 lg:block">
          <div className="flex items-center gap-2.5 px-1.5">
            <div className="grid size-8 place-items-center rounded-md bg-white/10 text-xs font-semibold text-white">{d.oem.name.split(' ').slice(0, 2).map(w => w[0]).join('')}</div>
            <div className="min-w-0 text-[13px] leading-tight"><div className="truncate font-medium text-white">{d.oem.name}</div><div className="truncate text-xs text-slate-400">{d.oem.city}</div></div>
          </div>
          <a href="/" className="mt-3 flex items-center gap-2 rounded-md px-2.5 py-2 text-[13px] hover:bg-white/5 hover:text-white"><ArrowLeft className="size-4" />Technician view</a>
        </div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b bg-card/90 px-4 backdrop-blur lg:px-8">
          <div className="flex items-center gap-2 text-sm"><span className="text-muted-foreground">{d.oem.name}</span><span className="text-muted-foreground">/</span><h1 className="font-semibold">{here.label}</h1></div>
          <div className="flex items-center gap-3">
            {d.stripe && <Pill tone="amber">Test mode</Pill>}
            <Button size="sm" onClick={() => setOnboarding({})}><Plus /> Onboard customer</Button>
          </div>
        </header>
        <main className="px-4 py-6 lg:px-8">
          <div className="mx-auto max-w-6xl">
            {msg && <div role="status" className="mb-5 flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[13px] text-emerald-900">{msg}<button aria-label="Dismiss" onClick={() => setMsg('')}><X className="size-4" /></button></div>}
            {d.stripe_error && <div className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-[13px] text-red-900">Stripe: {d.stripe_error}</div>}
            {tab === 'overview' && <Overview {...ctx} />}
            {tab === 'buyers' && <Buyers {...ctx} />}
            {tab === 'orders' && <Orders {...ctx} />}
            {tab === 'products' && <Products {...ctx} />}
            {tab === 'billing' && <Billing {...ctx} />}
          </div>
        </main>
      </div>
      {onboarding && <Onboard {...ctx} buyerId={onboarding.buyer} onClose={() => setOnboarding(null)} />}
      {paying && <Pay session={paying.session} pk={pk} title={paying.title} onDone={paid} onClose={() => setPaying(null)} />}
    </div>
  )
}
