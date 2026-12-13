// Partner portal (/?view=maker): the machine maker's workspace: buyers' analytics, products and knowledge base, billing.
import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Boxes, Hand, LayoutDashboard, Users, Wallet, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { api } from './api'
import { Billing } from './portal/Billing'
import { Buyers } from './portal/Buyers'
import { Overview } from './portal/Overview'
import { Products } from './portal/Products'
import type { Ctx, Dash, Tab } from './portal/shared'

const NAV = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'buyers', label: 'Buyers', icon: Users },
  { id: 'products', label: 'Products and knowledge', icon: Boxes },
  { id: 'billing', label: 'Billing', icon: Wallet },
] as const
const tabFromHash = (): Tab => (NAV.find(n => n.id === location.hash.slice(1))?.id ?? 'overview')

export default function Maker() {
  const [d, setD] = useState<Dash | null>(null)
  const [tab, setTab] = useState<Tab>(tabFromHash)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const load = useCallback(() => api('/api/dashboard').then(r => r.json()).then(setD), [])
  const go = (t: Tab) => { location.hash = t; setTab(t); scrollTo({ top: 0 }) }
  useEffect(() => {
    // returning from a Stripe sign-up or credits Checkout
    const id = new URLSearchParams(location.search).get('confirm')
    if (id) {
      history.replaceState(null, '', '/?view=maker#billing')
      api(`/api/confirm?session=${id}`).then(r => r.json()).then(j => setMsg(j.error ?? (j.result === 'signed up' ? 'Payment method saved with Third Hand.' : `Stripe: ${j.result}`))).then(load)
    }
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
  if (!d) return <div className="sheet grid h-dvh place-items-center text-muted-foreground">Loading…</div>
  const ctx: Ctx = { d, busy, act, go }
  return (
    <div className="sheet min-h-dvh text-ink lg:grid lg:grid-cols-[240px_1fr]">
      <aside className="border-b bg-card/60 p-4 lg:sticky lg:top-0 lg:h-dvh lg:border-r lg:border-b-0 lg:p-5">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-ink text-paper"><Hand className="size-5" /></div>
          <div className="leading-tight"><div className="font-semibold tracking-tight">Third Hand</div><div className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">Partner portal</div></div>
        </div>
        <div className="mt-5 rounded-xl border bg-card p-3">
          <div className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">Signed in as</div>
          <div className="mt-0.5 text-sm font-medium">{d.oem.name}</div>
          <div className="text-xs text-muted-foreground">{d.oem.city}</div>
        </div>
        <nav className="mt-4 flex gap-1 overflow-x-auto lg:flex-col" aria-label="Portal">
          {NAV.map(n => (
            <button key={n.id} onClick={() => go(n.id)} aria-current={tab === n.id ? 'page' : undefined}
              className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors ${tab === n.id ? 'bg-ink text-paper' : 'text-muted-foreground hover:bg-muted hover:text-ink'}`}>
              <n.icon className="size-4" />{n.label}
            </button>
          ))}
        </nav>
        <div className="mt-4 hidden space-y-2 lg:absolute lg:bottom-5 lg:left-5 lg:block lg:w-[200px]">
          <Badge variant={d.stripe ? 'default' : 'outline'}>{d.stripe ? 'Stripe sandbox' : 'Stripe off'}</Badge>
          <a href="/" className={buttonVariants({ variant: 'outline', className: 'w-full' })}><ArrowLeft /> Technician view</a>
        </div>
      </aside>
      <main className="min-w-0 px-4 py-6 lg:px-8 lg:py-8">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-xl font-semibold tracking-tight">{NAV.find(n => n.id === tab)?.label}</h1>
          {msg && <div role="status" className="mt-3 flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-2.5 text-sm">{msg}<button aria-label="Dismiss" onClick={() => setMsg('')}><X className="size-4" /></button></div>}
          {d.stripe_error && <div className="mt-3 rounded-xl border border-destructive/40 bg-card px-4 py-2.5 text-sm">Stripe: {d.stripe_error}</div>}
          <div className="mt-5">
            {tab === 'overview' && <Overview {...ctx} />}
            {tab === 'buyers' && <Buyers {...ctx} />}
            {tab === 'products' && <Products {...ctx} />}
            {tab === 'billing' && <Billing {...ctx} />}
          </div>
        </div>
      </main>
    </div>
  )
}
