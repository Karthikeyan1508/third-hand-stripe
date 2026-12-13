// Small building blocks shared by the portal screens: one look for cards, stats, pills, tables, modals.
import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function Card({ title, desc, action, children, className = '', flush = false }: { title?: ReactNode; desc?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`rounded-lg border bg-card shadow-xs ${className}`}>
      {(title || action) && (
        <header className="flex items-start justify-between gap-4 border-b px-5 py-3.5">
          <div><h2 className="text-sm font-semibold">{title}</h2>{desc && <p className="mt-0.5 text-[13px] text-muted-foreground">{desc}</p>}</div>
          {action}
        </header>
      )}
      <div className={flush ? '' : 'p-5'}>{children}</div>
    </section>
  )
}

export function Stat({ label, value, sub, icon }: { label: string; value: ReactNode; sub?: ReactNode; icon: ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-4 shadow-xs">
      <div className="flex items-center justify-between"><span className="text-[13px] text-muted-foreground">{label}</span><span className="grid size-7 place-items-center rounded-md bg-accent text-primary [&_svg]:size-4">{icon}</span></div>
      <div className="mt-2 text-2xl font-semibold tracking-tight">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  )
}

const PILL = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', amber: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  red: 'bg-red-50 text-red-700 ring-red-600/20', blue: 'bg-blue-50 text-blue-700 ring-blue-600/20', gray: 'bg-slate-100 text-slate-600 ring-slate-500/20',
}
export const Pill = ({ tone = 'gray', children }: { tone?: keyof typeof PILL; children: ReactNode }) =>
  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${PILL[tone]}`}>{children}</span>

export const th = 'px-4 py-2.5 text-left text-xs font-medium text-muted-foreground first:pl-5 last:pr-5'
export const td = 'px-4 py-3 first:pl-5 last:pr-5'
export const Table = ({ children }: { children: ReactNode }) => <div className="overflow-x-auto"><table className="w-full text-[13px]">{children}</table></div>
export const Thead = ({ children }: { children: ReactNode }) => <thead className="bg-muted/60"><tr>{children}</tr></thead>

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="grid place-items-center px-6 py-10 text-center">
      <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground [&_svg]:size-5">{icon}</span>
      <div className="mt-3 text-sm font-medium">{title}</div>
      {children && <div className="mt-1 max-w-sm text-[13px] text-muted-foreground">{children}</div>}
    </div>
  )
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/50 p-4" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`portal w-full rounded-xl border bg-card shadow-2xl ${wide ? 'max-w-3xl' : 'max-w-xl'}`}>
        <header className="flex items-center justify-between border-b px-5 py-3.5"><h2 className="font-semibold">{title}</h2><button aria-label="Close" onClick={onClose} className="rounded-md p-1 text-muted-foreground hover:bg-muted"><X className="size-4" /></button></header>
        {children}
      </div>
    </div>
  )
}

export const Label = ({ text, children }: { text: string; children: ReactNode }) =>
  <label className="block text-[13px] font-medium">{text}<div className="mt-1.5 font-normal">{children}</div></label>
export const selectCls = 'h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40'
