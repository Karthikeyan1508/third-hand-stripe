import { Boxes, Coins, Timer, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PARTS } from '../engine'
import { money } from '../service'
import { UsageChart, Chip } from './charts'
import { GetStarted } from './GetStarted'
import { ago, post, tone, type Ctx } from './shared'

const partName = (id: string) => PARTS.find(p => p.id === id)?.name ?? id.replace(/_/g, ' ')

const Stat = ({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub: string }) => (
  <div className="floating rounded-2xl p-4">
    <div className="flex items-center gap-1.5 font-mono text-[10.5px] tracking-wider text-muted-foreground uppercase">{icon}{label}</div>
    <div className="mt-2 font-mono text-3xl font-light tracking-tight">{value}</div>
    <div className="mt-1 text-xs text-muted-foreground">{sub}</div>
  </div>
)

export function Overview(ctx: Ctx) {
  const { d, busy, act, go } = ctx
  const c = d.credits, total = Math.max(1, d.buyers.reduce((s, b) => s + b.minutes, 0)), maxPart = Math.max(1, ...d.top_parts.map(p => p.n))
  const active = d.buyers.filter(b => b.minutes > 0).length
  return (
    <div className="space-y-5">
      <GetStarted {...ctx} />
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={<Coins className="size-3.5" />} label="Credits left" value={money(c.balance)} sub={c.overage ? `${money(c.overage)} over, billed at month end` : `of ${money(c.granted)} · ${c.balance / d.cents_per_minute} min`} />
        <Stat icon={<Timer className="size-3.5" />} label="Guided minutes" value={String(c.minutes)} sub={`${d.sessions.n} calls · ${money(c.used)} used`} />
        <Stat icon={<Users className="size-3.5" />} label="Active buyers" value={`${active} / ${d.buyers.length}`} sub="have used the agent" />
        <Stat icon={<Boxes className="size-3.5" />} label="Machines in field" value={String(d.machines.length)} sub={`${d.products.length} products`} />
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="floating rounded-2xl p-5 lg:col-span-2">
          <div className="flex items-start justify-between">
            <div><h2 className="font-semibold">Usage, last 14 days</h2><p className="text-xs text-muted-foreground">Guided minutes per day, by buyer</p></div>
            <div className="flex gap-3 text-xs">{d.buyers.map(b => <span key={b.id} className="flex items-center gap-1.5"><Chip d={d} id={b.id} label={b.label} />{b.name.split(' ')[0]}</span>)}</div>
          </div>
          <div className="mt-4">
            {d.sessions.n === 0 ? (
              <div className="grid h-[170px] place-items-center rounded-xl border border-dashed text-center text-sm text-muted-foreground">
                <div>
                  No guided calls yet. Technicians scan a machine QR and talk to the agent.
                  {d.stripe && <div className="mt-3"><Button size="sm" variant="outline" disabled={!!busy} onClick={() => act('demo', async () => { const r = await post('/api/demo/usage'); return `Loaded demo usage: ${r.minutes} minutes in ${r.sessions} calls.` })}>Load demo usage</Button></div>}
                </div>
              </div>
            ) : <UsageChart d={d} />}
          </div>
        </div>

        <div className="floating rounded-2xl p-5">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Buyers</h2><button className="text-xs text-muted-foreground hover:text-ink" onClick={() => go('buyers')}>All →</button></div>
          <ul className="mt-3 space-y-3">
            {[...d.buyers].sort((a, b) => b.minutes - a.minutes).slice(0, 5).map(b => (
              <li key={b.id} className="text-[13px]">
                <div className="flex items-center gap-2"><Chip d={d} id={b.id} label={b.label} /><span className="min-w-0 flex-1 truncate">{b.name}</span><span className="font-mono">{b.minutes} min</span></div>
                <div className="mt-1.5 h-1.5 rounded-full bg-border"><div className={`h-full rounded-full ${tone(d, b.id)}`} style={{ width: `${(b.minutes / total) * 100}%` }} /></div>
                <div className="mt-1 text-[11px] text-muted-foreground">last active {ago(b.last_active)}</div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="floating rounded-2xl p-5">
          <h2 className="font-semibold">Top failing parts</h2>
          <p className="text-xs text-muted-foreground">From repairs technicians logged by voice</p>
          <div className="mt-4 space-y-2.5">
            {d.top_parts.map(p => (
              <div key={p.part} className="grid grid-cols-[1fr_90px_24px] items-center gap-3 text-[13px]">
                <span className="truncate">{partName(p.part)}</span>
                <div className="h-2 rounded-full bg-border"><div className="h-full rounded-full bg-signal" style={{ width: `${(p.n / maxPart) * 100}%` }} /></div>
                <span className="text-right font-mono">{p.n}</span>
              </div>
            ))}
            {!d.top_parts.length && <p className="text-sm text-muted-foreground">No repairs logged yet.</p>}
          </div>
        </div>
        <div className="floating rounded-2xl p-5 lg:col-span-2">
          <h2 className="font-semibold">Recent repairs</h2>
          <table className="mt-3 w-full text-[13px]">
            <thead className="text-left font-mono text-[10.5px] tracking-wider text-muted-foreground uppercase"><tr><th className="py-1.5">Machine</th><th>Part</th><th>Symptom</th><th>Fix</th></tr></thead>
            <tbody>
              {d.recent_repairs.slice(0, 6).map(r => (
                <tr key={r.id} className="border-t align-top">
                  <td className="py-2 pr-3 font-mono text-xs">{r.serial}</td><td className="pr-3">{partName(r.part)}</td>
                  <td className="pr-3 text-muted-foreground">{r.symptom}</td><td>{r.fix}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
