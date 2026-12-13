import { useState } from 'react'
import { Package } from 'lucide-react'
import { money } from '../service'
import { Chip } from './charts'
import { ago, type Ctx } from './shared'
import { Card, Empty, Pill, Stat, Table, Thead, selectCls, td, th } from './ui'

/** Parts the technicians ordered through the assistant, and who they are. The buyer pays Stripe Checkout directly. */
export function Orders({ d }: Ctx) {
  const [status, setStatus] = useState<'all' | 'paid' | 'pending'>('all')
  const [who, setWho] = useState(0)
  const rows = d.order_list.filter(o => (status === 'all' || o.status === status) && (!who || o.buyer_id === who))
  const paid = d.order_list.filter(o => o.status === 'paid'), open = d.order_list.filter(o => o.status === 'pending')
  const sum = (xs: typeof rows) => xs.reduce((s, o) => s + o.cents, 0)
  const byPart = Object.entries(d.order_list.reduce<Record<string, number>>((m, o) => ({ ...m, [o.name]: (m[o.name] ?? 0) + o.qty }), {})).sort((a, b) => b[1] - a[1])[0]
  return (
    <div className="space-y-5">
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={<Package />} label="Orders" value={d.order_list.length} sub="from all customers" />
        <Stat icon={<Package />} label="Paid" value={money(sum(paid))} sub={`${paid.length} orders`} />
        <Stat icon={<Package />} label="Awaiting payment" value={money(sum(open))} sub={`${open.length} orders`} />
        <Stat icon={<Package />} label="Most ordered" value={<span className="text-base">{byPart ? byPart[0].split(':')[0] : 'None yet'}</span>} sub={byPart ? `${byPart[1]} units` : ''} />
      </section>
      <Card title="Parts orders" desc="Who ordered what, for which machine" flush
        action={<div className="flex gap-2">
          <select aria-label="Customer" className={`${selectCls} w-44`} value={who} onChange={e => setWho(Number(e.target.value))}><option value={0}>All customers</option>{d.buyers.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          <select aria-label="Status" className={`${selectCls} w-36`} value={status} onChange={e => setStatus(e.target.value as typeof status)}><option value="all">All statuses</option><option value="paid">Paid</option><option value="pending">Awaiting payment</option></select>
        </div>}>
        {rows.length === 0 ? <Empty icon={<Package />} title="No orders">Orders appear when a technician asks the voice assistant for a part and pays from their phone.</Empty> : (
          <Table>
            <Thead><th className={th}>Order</th><th className={th}>Customer</th><th className={th}>Machine</th><th className={th}>Part</th><th className={`${th} text-right`}>Qty</th><th className={`${th} text-right`}>Amount</th><th className={th}>Status</th><th className={th}>Placed</th></Thead>
            <tbody>
              {rows.map(o => (
                <tr key={o.id} className="border-t hover:bg-muted/40">
                  <td className={`${td} font-medium`}>#{o.id}</td>
                  <td className={td}><div className="flex items-center gap-2">{o.buyer_id && <Chip d={d} id={o.buyer_id} label={o.label ?? '?'} />}{o.buyer ?? 'Unknown machine'}</div></td>
                  <td className={td}><div className="font-mono text-xs">{o.serial}</div><div className="text-xs text-muted-foreground">{o.site}{o.country ? `, ${o.country}` : ''}</div></td>
                  <td className={td}>{o.name}</td><td className={`${td} text-right`}>{o.qty}</td>
                  <td className={`${td} text-right font-medium`}>{money(o.cents)}</td>
                  <td className={td}><Pill tone={o.status === 'paid' ? 'green' : 'amber'}>{o.status === 'paid' ? 'Paid' : 'Awaiting payment'}</Pill></td>
                  <td className={`${td} text-muted-foreground`}>{ago(o.created)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  )
}
