import { useState } from 'react'
import { Plus, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { money } from '../service'
import { QR } from '../ServiceUI'
import { Chip, UsageChart } from './charts'
import { partName } from './Overview'
import { ago, tone, type Ctx } from './shared'
import { Card, Empty, Pill, Table, Thead, td, th } from './ui'

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

export function Buyers({ d, onboard }: Ctx) {
  const [sel, setSel] = useState(d.buyers[0]?.id ?? 0)
  const total = Math.max(1, d.buyers.reduce((s, b) => s + b.minutes, 0))
  const b = d.buyers.find(x => x.id === sel) ?? d.buyers[0]
  const machines = b ? d.machines.filter(m => m.buyer_id === b.id) : []
  const repairs = d.recent_repairs.filter(r => machines.some(m => m.serial === r.serial))
  const orders = b ? d.order_list.filter(o => o.buyer_id === b.id) : []
  const spent = (id: number) => d.order_list.filter(o => o.buyer_id === id && o.status === 'paid').reduce((s, o) => s + o.cents, 0)
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[1fr_360px]">
      <Card title="Customers" desc="Who uses the assistant, how much, and what they buy" flush action={<Button size="sm" onClick={() => onboard()}><Plus /> Onboard customer</Button>}>
        {d.buyers.length === 0 ? <Empty icon={<Users />} title="No customers yet">Onboard your first customer to get a QR sticker for their machine.</Empty> : (
          <Table>
            <Thead><th className={th}>Customer</th><th className={`${th} text-right`}>Machines</th><th className={th}>Guided minutes</th><th className={`${th} text-right`}>Calls</th><th className={`${th} text-right`}>Parts bought</th><th className={th}>Last active</th></Thead>
            <tbody>
              {d.buyers.map(x => (
                <tr key={x.id} onClick={() => setSel(x.id)} className={`cursor-pointer border-t hover:bg-muted/40 ${x.id === b?.id ? 'bg-accent/60' : ''}`}>
                  <td className={td}><div className="flex items-center gap-2.5"><Chip d={d} id={x.id} label={x.label} /><span className="font-medium">{x.name}</span></div></td>
                  <td className={`${td} text-right`}>{x.machines}</td>
                  <td className={td}><div className="flex items-center gap-2.5"><span className="w-10 tabular-nums">{x.minutes}</span><div className="h-1.5 w-24 rounded-full bg-muted"><div className={`h-full rounded-full ${tone(d, x.id)}`} style={{ width: `${(x.minutes / total) * 100}%` }} /></div></div></td>
                  <td className={`${td} text-right`}>{x.calls}</td>
                  <td className={`${td} text-right`}>{money(spent(x.id))}</td>
                  <td className={`${td} text-muted-foreground`}>{ago(x.last_active)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {b && (
        <Card className="xl:sticky xl:top-20" title={<span className="flex items-center gap-2.5"><Chip d={d} id={b.id} label={b.label} size="md" />{b.name}</span>}
          desc={`${b.minutes} guided minutes · ${plural(b.calls, 'call')} · ${plural(b.repairs, 'repair')}`}
          action={<Button size="sm" variant="outline" onClick={() => onboard(b.id)}><Plus /> Machine</Button>}>
          <UsageChart d={d} only={b.id} height={90} />
          <h3 className="mt-5 text-xs font-medium text-muted-foreground">Machines</h3>
          <ul className="mt-2 space-y-2">
            {machines.map(m => {
              const url = `${location.origin}/?serial=${m.serial}`
              return (
                <li key={m.serial}>
                  <a href={url} className="flex gap-3 rounded-lg border p-2.5 hover:border-primary/50" title="Open as a technician would">
                    <QR text={url} size={60} />
                    <div className="min-w-0 text-[13px]"><div className="font-mono text-xs font-medium">{m.serial}</div><div className="truncate">{m.model}</div><div className="truncate text-xs text-muted-foreground">{m.site}{m.country ? `, ${m.country}` : ''} · {m.minutes} min</div></div>
                  </a>
                </li>
              )
            })}
            {!machines.length && <li className="text-[13px] text-muted-foreground">No machines yet.</li>}
          </ul>
          {orders.length > 0 && <>
            <h3 className="mt-5 text-xs font-medium text-muted-foreground">Parts ordered</h3>
            <ul className="mt-2 space-y-1.5 text-[13px]">{orders.slice(0, 3).map(o => <li key={o.id} className="flex items-center justify-between gap-2"><span className="truncate">{o.name}{o.qty > 1 ? ` ×${o.qty}` : ''}</span><Pill tone={o.status === 'paid' ? 'green' : 'amber'}>{money(o.cents)}</Pill></li>)}</ul>
          </>}
          {repairs.length > 0 && <>
            <h3 className="mt-5 text-xs font-medium text-muted-foreground">Repairs</h3>
            <ul className="mt-2 space-y-1.5 text-[13px]">{repairs.slice(0, 3).map(r => <li key={r.id}><span className="font-medium">{partName(r.part)}</span> <span className="text-muted-foreground">{r.symptom}</span></li>)}</ul>
          </>}
        </Card>
      )}
    </div>
  )
}
