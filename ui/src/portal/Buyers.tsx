import { useState } from 'react'
import { Plus, ShoppingCart } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { money } from '../service'
import { QR } from '../ServiceUI'
import { Chip, UsageChart } from './charts'
import { PARTS } from '../engine'
import { ago, post, tone, type Ctx } from './shared'

const select = 'h-8 w-full rounded-lg border bg-card px-2 text-sm'
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const partName = (id: string) => PARTS.find(p => p.id === id)?.name ?? id.replace(/_/g, ' ')

export function Buyers({ d, busy, act }: Ctx) {
  const [sel, setSel] = useState(d.buyers[0]?.id ?? 0)
  const [name, setName] = useState('')
  const [sale, setSale] = useState({ buyer: 0, product: '' })
  const total = Math.max(1, d.buyers.reduce((s, b) => s + b.minutes, 0))
  const b = d.buyers.find(x => x.id === sel) ?? d.buyers[0]
  const machines = b ? d.machines.filter(m => m.buyer_id === b.id) : []
  const repairs = d.recent_repairs.filter(r => machines.some(m => m.serial === r.serial))
  const buyerId = sale.buyer || b?.id, model = sale.product || d.products[0]?.model
  const fee = d.products.find(p => p.model === model)?.fee_cents ?? 0
  const canSell = !d.stripe || d.signed_up
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="floating rounded-2xl p-5 lg:col-span-3">
          <div className="flex items-center justify-between gap-3">
            <div><h2 className="font-semibold">Your buyers</h2><p className="text-xs text-muted-foreground">Who uses the agent, how much, and where. Third Hand only bills you.</p></div>
            <form className="flex gap-1.5" onSubmit={e => { e.preventDefault(); act('buyer', async () => { await post('/api/buyers', { name }); setName(''); return `Added ${name.trim()}.` }) }}>
              <Input className="w-44" placeholder="New buyer name" value={name} onChange={e => setName(e.target.value)} />
              <Button type="submit" variant="outline" disabled={!!busy || !name.trim()}><Plus /> Add</Button>
            </form>
          </div>
          <ul className="mt-4 space-y-2">
            {d.buyers.map(x => (
              <li key={x.id}>
                <button onClick={() => setSel(x.id)} className={`w-full rounded-xl border p-3 text-left transition-colors hover:border-signal/50 ${x.id === b?.id ? 'border-signal bg-signal/5' : 'bg-card'}`}>
                  <div className="flex items-center gap-2.5">
                    <Chip d={d} id={x.id} label={x.label} />
                    <span className="min-w-0 flex-1 truncate font-medium">{x.name}</span>
                    <span className="font-mono text-sm">{x.minutes} min</span>
                    <span className="w-16 text-right font-mono text-xs text-muted-foreground">{money(x.minutes * d.cents_per_minute)}</span>
                  </div>
                  <div className="mt-2 h-1.5 rounded-full bg-border"><div className={`h-full rounded-full ${tone(d, x.id)}`} style={{ width: `${(x.minutes / total) * 100}%` }} /></div>
                  <div className="mt-1.5 flex flex-wrap gap-x-4 text-[11.5px] text-muted-foreground">
                    <span>{plural(x.machines, 'machine')}</span><span>{plural(x.calls, 'call')}</span>
                    <span>{x.sessions ? (x.minutes / x.sessions).toFixed(1) : '0'} min per call</span><span>{x.repairs} repairs</span><span>active {ago(x.last_active)}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="floating rounded-2xl p-5 lg:col-span-2">
          {b ? <>
            <div className="flex items-center gap-2.5"><Chip d={d} id={b.id} label={b.label} /><h2 className="font-semibold">{b.name}</h2></div>
            <p className="mt-1 text-xs text-muted-foreground">{b.minutes} guided minutes · {plural(b.calls, 'call')} · {plural(b.repairs, 'repair')} logged</p>
            <div className="mt-4"><UsageChart d={d} only={b.id} height={90} /></div>
            <h3 className="mt-5 font-mono text-[10.5px] tracking-wider text-muted-foreground uppercase">Machines</h3>
            <ul className="mt-2 space-y-2">
              {machines.map(m => {
                const url = `${location.origin}/?serial=${m.serial}`
                return (
                  <li key={m.serial}>
                    <a href={url} className="flex gap-3 rounded-xl border bg-card p-2.5 hover:border-signal/50" title="Open this machine as a technician would">
                      <QR text={url} size={64} />
                      <div className="min-w-0 text-[13px]">
                        <div className="font-mono font-medium">{m.serial}</div>
                        <div className="truncate text-muted-foreground">{m.model} · {m.site}{m.country ? `, ${m.country}` : ''}</div>
                        <div className="text-xs text-muted-foreground">{m.minutes} min · {m.repairs} repairs</div>
                      </div>
                    </a>
                  </li>
                )
              })}
              {!machines.length && <li className="text-sm text-muted-foreground">No machines yet. Register a sale below.</li>}
            </ul>
            {repairs.length > 0 && <>
              <h3 className="mt-5 font-mono text-[10.5px] tracking-wider text-muted-foreground uppercase">Repairs</h3>
              <ul className="mt-2 space-y-1.5 text-[13px]">{repairs.slice(0, 4).map(r => <li key={r.id}><span className="font-medium">{partName(r.part)}</span> <span className="text-muted-foreground">{r.symptom}. {r.fix}</span></li>)}</ul>
            </>}
          </> : <p className="text-sm text-muted-foreground">Add your first buyer.</p>}
        </div>
      </div>

      <div className="floating rounded-2xl p-5">
        <h2 className="flex items-center gap-1.5 font-semibold"><ShoppingCart className="size-4" /> Register a machine sale</h2>
        <p className="text-xs text-muted-foreground">When a buyer purchases a machine, you pay its onboarding fee to Third Hand from your saved card. The fee becomes credits that pay for that buyer's guided minutes.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <select className={select} value={buyerId} onChange={e => setSale({ ...sale, buyer: Number(e.target.value) })}>{d.buyers.map(x => <option key={x.id} value={x.id}>Buyer {x.label}: {x.name}</option>)}</select>
          <select className={select} value={model} onChange={e => setSale({ ...sale, product: e.target.value })}>{d.products.map(p => <option key={p.id} value={p.model}>{p.name}, onboarding {money(p.fee_cents)}</option>)}</select>
          <Button disabled={!!busy || !canSell || !buyerId || !model} onClick={() => act('sell', async () => {
            const r = await post('/api/purchase', { buyer_id: buyerId, model })
            return `Registered ${r.machine.serial}. You paid ${money(r.machine.fee_cents)}; credits are now ${money(r.credits.balance)}.`
          })}>Register and pay {money(fee)}</Button>
        </div>
        {!canSell && <p className="mt-2 text-xs text-muted-foreground">Add a payment method in Billing first.</p>}
      </div>
    </div>
  )
}
