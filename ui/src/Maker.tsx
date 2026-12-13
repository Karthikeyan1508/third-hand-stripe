// Maker dashboard (/?view=maker): what the motor exporter sees and pays for.
import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, CalendarClock, Coins, Hand, Package, QrCode, Receipt, ShoppingCart, Timer, Users } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { PARTS } from './engine'

const partName = (id: string) => PARTS.find(p => p.id === id)?.name ?? id
import { money } from './service'
import { QR } from './ServiceUI'
import { api } from './api'

type Invoice = { id: string; reason: string; status: string; subtotal: number; total: number; due: number; lines: { description: string; amount: number }[] }
type Dash = {
  oem: { name: string; city: string }
  credits: { granted: number; minutes: number; used: number; balance: number; overage: number }
  models: Record<string, number>
  buyers: { id: number; label: string; name: string; machines: number; minutes: number; sessions: number }[]
  signed_up: boolean
  invoices: Invoice[]
  clock: { time: number; status: string } | null
  machines: { serial: string; owner: string; site: string; country: string; installed: string; repairs: number; last_repair: number | null }[]
  top_parts: { part: string; n: number }[]
  recent_repairs: { id: number; serial: string; part: string; symptom: string; fix: string; created: number }[]
  sessions: { n: number; minutes: number; unbilled: number }
  orders: { n: number; paid_cents: number }
  stripe: boolean
  cents_per_minute: number
  invoice: { total: number; currency: string; lines: { description: string; amount: number }[] } | null
  stripe_error?: string
}

const Stat = ({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub: string }) => (
  <div className="floating rounded-2xl p-4">
    <div className="flex items-center gap-1.5 font-mono text-[10.5px] tracking-wider text-muted-foreground uppercase">{icon}{label}</div>
    <div className="mt-2 font-mono text-3xl font-light tracking-tight">{value}</div>
    <div className="mt-1 text-xs text-muted-foreground">{sub}</div>
  </div>
)

const post = async (path: string, body: object = {}) => {
  const r = await api(path, { method: 'POST', body: JSON.stringify(body) })
  const j = await r.json()
  if (!r.ok) throw new Error(j.error ?? r.statusText)
  return j
}
const invoiceName = (reason: string) => reason === 'subscription_cycle' ? 'Month-end invoice' : reason === 'manual' ? 'Onboarding fee' : reason

export default function Maker() {
  const [d, setD] = useState<Dash | null>(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [buyer, setBuyer] = useState(0)
  const [model, setModel] = useState('Pump')
  const load = useCallback(() => api('/api/dashboard').then(r => r.json()).then(setD), [])
  useEffect(() => {
    // returning from a Stripe sign-up or top-up Checkout
    const id = new URLSearchParams(location.search).get('confirm')
    if (id) {
      history.replaceState(null, '', '/?view=maker')
      api(`/api/confirm?session=${id}`).then(r => r.json()).then(j => setMsg(j.error ?? `Stripe: ${j.result}`)).then(load)
    }
    load(); const t = setInterval(load, 5000); return () => clearInterval(t)
  }, [load])
  const act = async (name: string, fn: () => Promise<string | void>) => {
    setBusy(name); setMsg('')
    try { const m = await fn(); if (m) setMsg(m) } catch (e) { setMsg(e instanceof Error ? e.message : String(e)) }
    setBusy(''); load()
  }
  if (!d) return <div className="sheet grid h-dvh place-items-center text-muted-foreground">Loading…</div>
  const c = d.credits, pct = c.granted ? Math.min(100, (c.used / c.granted) * 100) : 0
  const buyerId = buyer || d.buyers[0]?.id
  const maxPart = Math.max(1, ...d.top_parts.map(p => p.n))
  return (
    <div className="sheet min-h-dvh text-ink">
      <div className="mx-auto max-w-6xl px-6 py-8">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-ink text-paper"><Hand className="size-5" /></div>
            <div className="leading-tight">
              <div className="text-[17px] font-semibold tracking-tight">Third Hand · Maker</div>
              <div className="font-mono text-[11px] tracking-wide text-muted-foreground uppercase">{d.oem.name} · {d.oem.city}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={d.stripe ? 'default' : 'outline'}>{d.stripe ? 'Stripe sandbox' : 'Stripe off'}</Badge>
            <a href="/" className={buttonVariants({ variant: 'outline' })}><ArrowLeft /> Technician view</a>
          </div>
        </header>

        {msg && <div className="mt-4 rounded-xl border bg-card px-4 py-2.5 text-sm">{msg}</div>}
        <section className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat icon={<Coins className="size-3.5" />} label="Credits left" value={money(c.balance)} sub={`of ${money(c.granted)} from onboarding fees`} />
          <Stat icon={<Timer className="size-3.5" />} label="Minutes used" value={String(c.minutes)} sub={`${money(c.used)} at ${money(d.cents_per_minute)}/min, all buyers`} />
          <Stat icon={<Receipt className="size-3.5" />} label="Overage" value={money(c.overage)} sub="billed to you at month end" />
          <Stat icon={<Package className="size-3.5" />} label="Parts revenue" value={money(d.orders.paid_cents)} sub={`${d.orders.n} buyer orders via Checkout`} />
        </section>

        <section className="mt-6 grid gap-4 lg:grid-cols-3">
          <div className="floating rounded-2xl p-5 lg:col-span-2">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold">Credits</h2>
                <p className="text-xs text-muted-foreground">Each machine you sell costs a one-time onboarding fee. The fee becomes credits; your buyers' repair-minutes use them up. Anything beyond is overage.</p>
              </div>
              {d.stripe && (d.signed_up
                ? <Button variant="outline" disabled={!!busy} onClick={() => act('topup', async () => { location.href = (await post('/api/oem/topup', { cents: 10000 })).url })}>Top up $100</Button>
                : <Button disabled={!!busy} onClick={() => act('signup', async () => { location.href = (await post('/api/oem/signup')).url })}>Sign up with Stripe</Button>)}
            </div>
            <div className="mt-4 h-3 rounded-full bg-border"><div className="h-full rounded-full bg-signal transition-all" style={{ width: `${pct}%` }} /></div>
            <div className="mt-2 flex justify-between font-mono text-xs text-muted-foreground">
              <span>{money(c.used)} used</span><span>{c.overage > 0 ? `${money(c.overage)} over` : `${money(c.balance)} left`}</span>
            </div>
            {d.stripe && !d.signed_up && <p className="mt-3 text-xs text-muted-foreground">No saved card yet: sign up first. Stripe Checkout saves the card and starts the per-minute subscription.</p>}
          </div>

          <div className="floating rounded-2xl p-5">
            <h2 className="flex items-center gap-1.5 font-semibold"><ShoppingCart className="size-4" /> A buyer purchases a machine</h2>
            <div className="mt-3 space-y-2 text-sm">
              <select className="w-full rounded-lg border bg-card px-2 py-1.5" value={buyerId} onChange={e => setBuyer(Number(e.target.value))}>
                {d.buyers.map(b => <option key={b.id} value={b.id}>Buyer {b.label}: {b.name}</option>)}
              </select>
              <select className="w-full rounded-lg border bg-card px-2 py-1.5" value={model} onChange={e => setModel(e.target.value)}>
                {Object.entries(d.models).map(([m, cents]) => <option key={m} value={m}>{m}, onboarding {money(cents)}</option>)}
              </select>
              <Button className="w-full" disabled={!!busy} onClick={() => act('sell', async () => {
                const r = await post('/api/purchase', { buyer_id: buyerId, model })
                return `Sold ${r.machine.serial}. You paid ${money(r.machine.fee_cents)}; credits are now ${money(r.credits.balance)}.`
              })}>Sell it, charge {money(d.models[model] ?? 0)} to {d.oem.name.split(' ')[0]}</Button>
            </div>
          </div>
        </section>

        <section className="mt-6 grid gap-4 lg:grid-cols-3">
          <div className="floating rounded-2xl p-5 lg:col-span-2">
            <h2 className="flex items-center gap-1.5 font-semibold"><Users className="size-4" /> Usage by buyer</h2>
            <p className="text-xs text-muted-foreground">Minutes each of your buyers used. Whether you charge them is your own business; Third Hand only bills you.</p>
            <table className="mt-3 w-full text-[13px]">
              <thead className="text-left font-mono text-[10.5px] tracking-wider text-muted-foreground uppercase">
                <tr><th className="py-1.5">Buyer</th><th>Machines</th><th>Sessions</th><th className="text-right">Minutes</th><th className="text-right">Value</th></tr>
              </thead>
              <tbody>
                {d.buyers.map(b => (
                  <tr key={b.id} className="border-t">
                    <td className="py-2"><span className="mr-2 inline-grid size-5 place-items-center rounded bg-ink font-mono text-[10px] text-paper">{b.label}</span>{b.name}</td>
                    <td>{b.machines}</td><td>{b.sessions}</td>
                    <td className="text-right font-mono">{b.minutes}</td><td className="text-right font-mono">{money(b.minutes * d.cents_per_minute)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="floating rounded-2xl p-5">
            <h2 className="flex items-center gap-1.5 font-semibold"><CalendarClock className="size-4" /> Invoices</h2>
            {!d.stripe ? <p className="mt-3 text-sm text-muted-foreground">Add a Stripe sandbox key to see invoices.</p> : <>
              <ul className="mt-3 space-y-3 text-[13px]">
                {d.invoices.map(i => (
                  <li key={i.id} className="rounded-lg border p-2.5">
                    <div className="flex justify-between font-medium"><span>{invoiceName(i.reason)}</span><span className="font-mono">{money(i.total)}</span></div>
                    <div className="text-xs text-muted-foreground">{i.lines[0]?.description}</div>
                    {i.subtotal !== i.total && <div className="mt-1 text-xs text-muted-foreground">Credits applied −{money(i.subtotal - i.total)} · {i.status}</div>}
                  </li>
                ))}
                {!d.invoices.length && <li className="text-sm text-muted-foreground">No invoices yet. Sell a machine.</li>}
              </ul>
              {d.clock && (
                <div className="mt-3 border-t pt-3 text-xs text-muted-foreground">
                  Demo clock: {new Date(d.clock.time * 1000).toLocaleDateString()} ({d.clock.status})
                  <Button size="sm" variant="outline" className="mt-2 w-full" disabled={!!busy || d.clock.status !== 'ready'}
                    onClick={() => act('clock', async () => { await post('/api/clock/advance'); return 'Jumped to month end. The invoice appears in a few seconds.' })}>
                    Jump to month end
                  </Button>
                </div>
              )}
            </>}
          </div>
        </section>

        <section className="mt-6">
          <div className="floating rounded-2xl p-5">
            <h2 className="font-semibold">Top failing parts</h2>
            <p className="text-xs text-muted-foreground">From repairs technicians logged by voice. Feeds your design and spares planning.</p>
            <div className="mt-4 space-y-2.5">
              {d.top_parts.map(p => (
                <div key={p.part} className="grid grid-cols-[160px_1fr_32px] items-center gap-3 text-[13px]">
                  <span className="truncate">{partName(p.part)}</span>
                  <div className="h-2.5 rounded-full bg-border"><div className="h-full rounded-full bg-signal" style={{ width: `${(p.n / maxPart) * 100}%` }} /></div>
                  <span className="text-right font-mono">{p.n}</span>
                </div>
              ))}
            </div>
          </div>

        </section>

        <section className="floating mt-6 overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between px-5 pt-4">
            <h2 className="flex items-center gap-1.5 font-semibold"><QrCode className="size-4" /> Fleet: print a QR sticker per machine</h2>
          </div>
          <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
            {d.machines.map(m => {
              const url = `${location.origin}/?serial=${m.serial}`
              return (
                <a key={m.serial} href={url} className="flex gap-4 rounded-xl border bg-card p-3 transition-colors hover:border-signal/50">
                  <QR text={url} size={92} />
                  <div className="min-w-0 text-[13px]">
                    <div className="font-mono font-medium">{m.serial}</div>
                    <div className="truncate">{m.owner}</div>
                    <div className="truncate text-muted-foreground">{m.site}, {m.country}</div>
                    <div className="mt-1.5 text-xs text-muted-foreground">{m.repairs} repairs</div>
                  </div>
                </a>
              )
            })}
          </div>
        </section>

        <section className="floating mt-6 rounded-2xl p-5">
          <h2 className="font-semibold">Recent repairs</h2>
          <table className="mt-3 w-full text-[13px]">
            <thead className="text-left font-mono text-[10.5px] tracking-wider text-muted-foreground uppercase">
              <tr><th className="py-1.5">Serial</th><th>Part</th><th>Symptom</th><th>Fix</th></tr>
            </thead>
            <tbody>
              {d.recent_repairs.map(r => (
                <tr key={r.id} className="border-t align-top">
                  <td className="py-2 pr-3 font-mono">{r.serial}</td><td className="pr-3">{partName(r.part)}</td>
                  <td className="pr-3 text-muted-foreground">{r.symptom}</td><td>{r.fix}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  )
}
