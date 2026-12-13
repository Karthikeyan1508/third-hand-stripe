import { Coins, Package, Timer, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PARTS } from '../engine'
import { money } from '../service'
import { UsageChart, Chip } from './charts'
import { GetStarted } from './GetStarted'
import { ago, post, tone, type Ctx } from './shared'
import { Card, Empty, Pill, Stat, Table, Thead, td, th } from './ui'

export const partName = (id: string) => PARTS.find(p => p.id === id)?.name ?? id.replace(/_/g, ' ')

export function Overview(ctx: Ctx) {
  const { d, busy, act, go } = ctx
  const c = d.credits, total = Math.max(1, d.buyers.reduce((s, b) => s + b.minutes, 0)), maxPart = Math.max(1, ...d.top_parts.map(p => p.n))
  const active = d.buyers.filter(b => b.minutes > 0).length
  return (
    <div className="space-y-5">
      <GetStarted {...ctx} />
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={<Coins />} label="Credits left" value={money(c.balance)} sub={c.overage ? `${money(c.overage)} overage at month end` : `${c.balance / d.cents_per_minute} guided minutes`} />
        <Stat icon={<Timer />} label="Guided minutes" value={c.minutes} sub={`${d.sessions.n} calls · ${money(c.used)} used`} />
        <Stat icon={<Users />} label="Active customers" value={`${active} of ${d.buyers.length}`} sub="have used the assistant" />
        <Stat icon={<Package />} label="Parts revenue" value={money(d.orders.paid_cents)} sub={`${d.orders.n} orders from technicians`} />
      </section>

      <section className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Usage" desc="Guided minutes per day, last 14 days"
          action={<div className="flex flex-wrap justify-end gap-x-3 gap-y-1 text-xs text-muted-foreground">{d.buyers.map(b => <span key={b.id} className="flex items-center gap-1.5"><span className={`size-2 rounded-sm ${tone(d, b.id)}`} />{b.name.split(' ')[0]}</span>)}</div>}>
          {d.sessions.n === 0 ? (
            <Empty icon={<Timer />} title="No guided calls yet">Technicians scan a machine's QR sticker and talk to the assistant.
              {d.stripe && <div className="mt-3"><Button size="sm" variant="outline" disabled={!!busy} onClick={() => act('demo', async () => { const r = await post('/api/demo/usage'); return `Loaded demo usage: ${r.minutes} minutes in ${r.sessions} calls.` })}>Load demo usage</Button></div>}
            </Empty>
          ) : <UsageChart d={d} />}
        </Card>
        <Card title="Customers by usage" action={<button className="text-[13px] text-primary hover:underline" onClick={() => go('buyers')}>View all</button>}>
          <ul className="space-y-4">
            {[...d.buyers].sort((a, b) => b.minutes - a.minutes).slice(0, 5).map(b => (
              <li key={b.id}>
                <div className="flex items-center gap-2.5"><Chip d={d} id={b.id} label={b.label} /><span className="min-w-0 flex-1 truncate text-[13px] font-medium">{b.name}</span><span className="text-[13px] tabular-nums">{b.minutes} min</span></div>
                <div className="mt-1.5 h-1.5 rounded-full bg-muted"><div className={`h-full rounded-full ${tone(d, b.id)}`} style={{ width: `${(b.minutes / total) * 100}%` }} /></div>
                <div className="mt-1 text-xs text-muted-foreground">Last active {ago(b.last_active)}</div>
              </li>
            ))}
          </ul>
        </Card>
      </section>

      <section className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Recent parts orders" desc="Placed by technicians through the assistant" flush action={<button className="text-[13px] text-primary hover:underline" onClick={() => go('orders')}>View all</button>}>
          {d.order_list.length === 0 ? <Empty icon={<Package />} title="No orders yet">When a technician asks the assistant for a part, the order shows up here.</Empty> : (
            <Table>
              <Thead><th className={th}>Customer</th><th className={th}>Part</th><th className={`${th} text-right`}>Amount</th><th className={th}>Status</th><th className={th}>When</th></Thead>
              <tbody>
                {d.order_list.slice(0, 5).map(o => (
                  <tr key={o.id} className="border-t">
                    <td className={td}>{o.buyer ?? 'Unknown'}</td><td className={td}>{o.name}{o.qty > 1 ? ` ×${o.qty}` : ''}</td>
                    <td className={`${td} text-right tabular-nums`}>{money(o.cents)}</td>
                    <td className={td}><Pill tone={o.status === 'paid' ? 'green' : 'amber'}>{o.status === 'paid' ? 'Paid' : 'Awaiting payment'}</Pill></td>
                    <td className={`${td} text-muted-foreground`}>{ago(o.created)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        <Card title="Most repaired parts" desc="From repairs logged by voice">
          <div className="space-y-3">
            {d.top_parts.map(p => (
              <div key={p.part} className="grid grid-cols-[1fr_80px_20px] items-center gap-3 text-[13px]">
                <span className="truncate">{partName(p.part)}</span>
                <div className="h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${(p.n / maxPart) * 100}%` }} /></div>
                <span className="text-right tabular-nums">{p.n}</span>
              </div>
            ))}
            {!d.top_parts.length && <p className="text-[13px] text-muted-foreground">No repairs logged yet.</p>}
          </div>
        </Card>
      </section>
    </div>
  )
}
