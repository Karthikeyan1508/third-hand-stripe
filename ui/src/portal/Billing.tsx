import { CalendarClock, CreditCard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { money } from '../service'
import { PACKS, post, type Ctx } from './shared'

const invoiceName = (reason: string) => reason === 'subscription_cycle' ? 'Month-end invoice' : reason === 'manual' ? 'Onboarding fee' : reason

export function Billing({ d, busy, act }: Ctx) {
  const c = d.credits, pct = c.granted ? Math.min(100, (c.used / c.granted) * 100) : 0
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="floating rounded-2xl p-5 lg:col-span-2">
        <h2 className="font-semibold">Pay Third Hand</h2>
        <p className="text-xs text-muted-foreground">You are the only one billed. Each machine you sell costs a one-time onboarding fee that becomes credits. Every guided minute your buyers use is {money(d.cents_per_minute)} and uses credits. Beyond them is overage on the month-end invoice.</p>
        <div className="mt-5 flex items-end justify-between">
          <div><div className="font-mono text-4xl font-light">{money(c.balance)}</div><div className="text-xs text-muted-foreground">credits left of {money(c.granted)} · {c.minutes} min used{c.overage ? ` · ${money(c.overage)} overage` : ''}</div></div>
        </div>
        <div className="mt-3 h-3 rounded-full bg-border"><div className="h-full rounded-full bg-signal transition-all" style={{ width: `${pct}%` }} /></div>

        <h3 className="mt-6 font-mono text-[10.5px] tracking-wider text-muted-foreground uppercase">Buy credits</h3>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {PACKS.map(p => (
            <button key={p} disabled={!!busy || !d.stripe || !d.signed_up} onClick={() => act('topup', async () => { location.href = (await post('/api/oem/topup', { cents: p })).url })}
              className="rounded-xl border bg-card p-3 text-left transition-colors hover:border-signal disabled:opacity-50">
              <div className="font-mono text-xl">{money(p)}</div><div className="text-xs text-muted-foreground">{p / d.cents_per_minute} guided minutes</div>
            </button>
          ))}
        </div>
        {!d.stripe && <p className="mt-3 text-xs text-muted-foreground">Stripe is off on this server.</p>}
        {d.stripe && !d.signed_up && <p className="mt-3 text-xs text-muted-foreground">Add a payment method first.</p>}
      </div>

      <div className="space-y-5">
        <div className="floating rounded-2xl p-5">
          <h2 className="flex items-center gap-1.5 font-semibold"><CreditCard className="size-4" /> Payment method</h2>
          {d.signed_up ? <p className="mt-2 text-sm">Card saved with Third Hand via Stripe. It pays onboarding fees and overage.</p> : <>
            <p className="mt-2 text-sm text-muted-foreground">No card yet. Stripe Checkout saves it and starts per-minute billing.</p>
            {d.stripe && <Button className="mt-3 w-full" disabled={!!busy} onClick={() => act('signup', async () => { location.href = (await post('/api/oem/signup')).url })}>Add payment method</Button>}
          </>}
        </div>
        <div className="floating rounded-2xl p-5">
          <h2 className="flex items-center gap-1.5 font-semibold"><CalendarClock className="size-4" /> Invoices</h2>
          <ul className="mt-3 space-y-2.5 text-[13px]">
            {d.invoices.map(i => (
              <li key={i.id} className="rounded-lg border p-2.5">
                <div className="flex justify-between font-medium"><span>{invoiceName(i.reason)}</span><span className="font-mono">{money(i.total)}</span></div>
                <div className="text-xs text-muted-foreground">{i.lines[0]?.description}</div>
                {i.subtotal !== i.total && <div className="mt-1 text-xs text-muted-foreground">Credits applied −{money(i.subtotal - i.total)} · {i.status}</div>}
              </li>
            ))}
            {!d.invoices.length && <li className="text-sm text-muted-foreground">No invoices yet.</li>}
          </ul>
          {d.clock && (
            <div className="mt-3 border-t pt-3 text-xs text-muted-foreground">
              Demo clock: {new Date(d.clock.time * 1000).toLocaleDateString()} ({d.clock.status})
              <Button size="sm" variant="outline" className="mt-2 w-full" disabled={!!busy || d.clock.status !== 'ready'}
                onClick={() => act('clock', async () => { await post('/api/clock/advance'); return 'Jumped to month end. The invoice appears in a few seconds.' })}>Jump to month end</Button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
