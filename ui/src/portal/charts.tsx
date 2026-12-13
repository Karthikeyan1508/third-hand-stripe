import { perDay, tone, type Dash } from './shared'

/** Minutes per day, stacked by buyer. Plain divs: no chart library for 14 bars. */
export function UsageChart({ d, only, height = 150 }: { d: Dash; only?: number; height?: number }) {
  const days = perDay(d, 14, only), max = Math.max(5, ...days.map(x => x.total))
  return (
    <div>
      <div className="flex items-end gap-1.5" style={{ height }}>
        {days.map(x => (
          <div key={x.day} className="group relative flex h-full flex-1 flex-col justify-end" title={`${x.day}: ${x.total} min`}>
            {x.parts.map(p => <div key={p.buyer.id} className={`${tone(d, p.buyer.id)} first:rounded-t-[3px]`} style={{ height: `${(p.minutes / max) * 100}%` }} />)}
            {!x.total && <div className="h-px bg-border" />}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1.5 font-mono text-[9.5px] text-muted-foreground">
        {days.map((x, i) => <span key={x.day} className="flex-1 text-center">{i % 3 === 0 || i === days.length - 1 ? x.day.slice(8) : ''}</span>)}
      </div>
    </div>
  )
}

export const Chip = ({ d, id, label }: { d: Dash; id: number; label: string }) => (
  <span className={`${tone(d, id)} inline-grid size-5 shrink-0 place-items-center rounded font-mono text-[10px] text-white`}>{label}</span>
)
