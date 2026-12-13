import { perDay, tone, type Dash } from './shared'

/** Minutes per day, stacked by buyer, with gridlines. Plain divs: no chart library for 14 bars. */
export function UsageChart({ d, only, height = 180 }: { d: Dash; only?: number; height?: number }) {
  const days = perDay(d, 14, only), top = Math.max(...days.map(x => x.total), 0), max = Math.max(5, Math.ceil(top / 5) * 5)
  return (
    <div className="flex gap-3">
      <div className="flex flex-col justify-between pb-6 text-right text-[11px] text-muted-foreground" style={{ height: height + 24 }}>
        <span>{max}</span><span>{Math.round(max / 2)}</span><span>0</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative flex items-end gap-2" style={{ height }}>
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">{[0, 1, 2].map(i => <div key={i} className="border-t border-dashed border-border" />)}</div>
          {days.map(x => (
            <div key={x.day} className="relative flex h-full flex-1 flex-col justify-end" title={`${x.day}: ${x.total} min`}>
              {x.parts.map((p, i) => <div key={p.buyer.id} className={`${tone(d, p.buyer.id)} ${i === x.parts.length - 1 ? 'rounded-t-sm' : ''}`} style={{ height: `${(p.minutes / max) * 100}%` }} title={`${p.buyer.name}: ${p.minutes} min`} />)}
            </div>
          ))}
        </div>
        <div className="mt-2 flex gap-2 text-[11px] text-muted-foreground">
          {days.map((x, i) => <span key={x.day} className="flex-1 text-center">{i % 2 === 0 ? x.day.slice(5).replace('-', '/') : ''}</span>)}
        </div>
      </div>
    </div>
  )
}

export const Chip = ({ d, id, label, size = 'sm' }: { d: Dash; id: number; label: string; size?: 'sm' | 'md' }) => (
  <span className={`${tone(d, id)} inline-grid shrink-0 place-items-center rounded-md font-semibold text-white ${size === 'md' ? 'size-8 text-sm' : 'size-6 text-xs'}`}>{label}</span>
)
