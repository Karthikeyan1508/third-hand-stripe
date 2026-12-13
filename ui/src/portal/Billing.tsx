import { Check, CreditCard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { money } from '../service'
import { PACKS, PLAN_ORDER, post, type Ctx } from './shared'
import { Card, Pill, Table, Thead, td, th } from './ui'

const REASON: Record<string, string> = { subscription_create: 'Plan subscription', subscription_update: 'Plan change', subscription_cycle: 'Month-end invoice', manual: 'Machine onboarding fee', subscription_threshold: 'Usage' }
const BLURB: Record<string, string[]> = {
  payg: ['No monthly fee', 'Every guided minute is billed at the usage rate', 'Onboarding fees become credits'],
  starter: ['Plan fee becomes usage credits', 'Best for a few machines in the field', 'Onboarding fees become credits'],
  growth: ['Plan fee becomes usage credits', 'For an active dealer network', 'Onboarding fees become credits'],
  scale: ['Plan fee becomes usage credits', 'For fleets across regions', 'Onboarding fees become credits'],
}

export function Billing({ d, busy, act, pay }: Ctx) {
  const c = d.credits, pct = c.granted ? Math.min(100, (c.used / c.granted) * 100) : 0
  const cpm = d.cents_per_minute
  const choose = (plan: string) => act('plan', async () => {
    const r = await post('/api/oem/plan', { plan })
    if (r.changed) return `Switched to the ${d.plans[plan].name} plan.`
    pay(r, `Subscribe to ${d.plans[plan].name}`)
  })
  return (
    <div className="space-y-5">
      <Card title="Plan" desc={`Pay Third Hand monthly. The fee comes back as guided-minute credits. Beyond them, minutes cost ${money(cpm)} each, billed at month end.`}>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {PLAN_ORDER.map(id => {
            const p = d.plans[id], cur = d.plan === id, bonus = p.fee ? Math.round((p.credit / p.fee - 1) * 100) : 0
            return (
              <div key={id} className={`flex flex-col rounded-lg border p-4 ${cur ? 'border-primary ring-1 ring-primary' : ''} ${id === 'growth' && !cur ? 'border-primary/40' : ''}`}>
                <div className="flex items-center justify-between"><span className="font-semibold">{p.name}</span>{cur ? <Pill tone="blue">Current</Pill> : id === 'growth' && <Pill tone="blue">Popular</Pill>}</div>
                <div className="mt-3"><span className="text-3xl font-semibold tracking-tight">{money(p.fee)}</span><span className="text-[13px] text-muted-foreground"> / month</span></div>
                <div className="mt-1 h-5 text-[13px] text-muted-foreground">{p.fee ? <>Includes <b className="text-foreground">{money(p.credit)}</b> of usage{bonus > 0 && <span className="text-emerald-700"> (+{bonus}%)</span>}</> : `${money(cpm)} per guided minute`}</div>
                <ul className="mt-4 flex-1 space-y-1.5 text-[13px]">{BLURB[id].map(t => <li key={t} className="flex gap-2"><Check className="mt-0.5 size-3.5 shrink-0 text-primary" />{t}</li>)}</ul>
                <Button className="mt-4 w-full" variant={cur ? 'outline' : 'default'} disabled={!!busy || cur || !d.stripe} onClick={() => choose(id)}>
                  {cur ? 'Current plan' : d.signed_up ? 'Switch to this plan' : 'Choose plan'}
                </Button>
              </div>
            )
          })}
        </div>
        {!d.stripe && <p className="mt-3 text-[13px] text-muted-foreground">Stripe is off on this server.</p>}
      </Card>

      <section className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Credits" desc="Usage credits cover guided minutes before anything is billed">
          <div className="flex items-end justify-between">
            <div><div className="text-3xl font-semibold tracking-tight">{money(c.balance)}</div><div className="text-[13px] text-muted-foreground">{money(c.granted)} granted · {c.minutes} minutes used{c.overage ? ` · ${money(c.overage)} overage` : ''}</div></div>
          </div>
          <div className="mt-3 h-2 rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} /></div>
          <h3 className="mt-6 text-xs font-medium text-muted-foreground">Top up</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {PACKS.map(p => (
              <button key={p} disabled={!!busy || !d.stripe || !d.signed_up} onClick={() => act('topup', async () => { pay(await post('/api/oem/topup', { cents: p }), `Add ${money(p)} of credits`) })}
                className="rounded-lg border p-3 text-left transition-colors hover:border-primary disabled:opacity-50">
                <div className="text-lg font-semibold">{money(p)}</div><div className="text-xs text-muted-foreground">{p / cpm} guided minutes</div>
              </button>
            ))}
          </div>
          {d.stripe && !d.signed_up && <p className="mt-3 text-[13px] text-muted-foreground">Choose a plan above to top up.</p>}
        </Card>

        <Card title={<span className="flex items-center gap-2"><CreditCard className="size-4" />Payment method</span>}>
          {d.signed_up ? <p className="text-[13px]">A card is saved with Third Hand through Stripe. It pays the plan, onboarding fees and overage.</p> : <p className="text-[13px] text-muted-foreground">No card yet. Choosing a plan saves one.</p>}
          {d.clock && (
            <div className="mt-4 border-t pt-4 text-[13px] text-muted-foreground">
              Sandbox clock: {new Date(d.clock.time * 1000).toLocaleDateString()}
              <Button size="sm" variant="outline" className="mt-2 w-full" disabled={!!busy || d.clock.status !== 'ready'} onClick={() => act('clock', async () => { await post('/api/clock/advance'); return 'Jumped to month end. The invoice appears in a few seconds.' })}>Jump to month end</Button>
            </div>
          )}
        </Card>
      </section>

      <Card title="Invoices" flush>
        <Table>
          <Thead><th className={th}>Date</th><th className={th}>Description</th><th className={`${th} text-right`}>Amount</th><th className={`${th} text-right`}>Credits applied</th><th className={th}>Status</th><th className={th}></th></Thead>
          <tbody>
            {d.invoices.map(i => (
              <tr key={i.id} className="border-t">
                <td className={`${td} text-muted-foreground`}>{new Date(i.created * 1000).toLocaleDateString()}</td>
                <td className={td}><div className="font-medium">{REASON[i.reason] ?? i.reason}</div><div className="text-xs text-muted-foreground">{i.lines[0]?.description}</div></td>
                <td className={`${td} text-right font-medium`}>{money(i.total)}</td>
                <td className={`${td} text-right text-muted-foreground`}>{i.subtotal !== i.total ? `−${money(i.subtotal - i.total)}` : ''}</td>
                <td className={td}><Pill tone={i.status === 'paid' ? 'green' : i.status === 'open' ? 'amber' : 'gray'}>{i.status === 'paid' ? 'Paid' : i.status === 'open' ? 'Due' : i.status}</Pill></td>
                <td className={`${td} text-right`}>{i.url && <a className="text-primary hover:underline" href={i.url} target="_blank" rel="noreferrer">View</a>}</td>
              </tr>
            ))}
            {!d.invoices.length && <tr><td colSpan={6} className="px-5 py-8 text-center text-[13px] text-muted-foreground">No invoices yet.</td></tr>}
          </tbody>
        </Table>
      </Card>
    </div>
  )
}
