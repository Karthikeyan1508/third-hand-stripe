import { useState } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { money } from '../service'
import { PACKS, post, type Ctx } from './shared'

/** The onboarding checklist: set up the company, teach the agent, then pay Third Hand. Steps tick themselves from real data. */
export function GetStarted({ d, busy, act, go }: Ctx) {
  const [edit, setEdit] = useState(false)
  const [name, setName] = useState(d.oem.name)
  const [city, setCity] = useState(d.oem.city)
  const knows = d.products.some(p => p.manual_chars >= 500)
  const steps = [
    { done: !!d.oem.name && !!d.oem.city, title: 'Company profile', text: `${d.oem.name}, ${d.oem.city}`, action: <Button size="sm" variant="outline" onClick={() => setEdit(!edit)}>Edit</Button> },
    { done: d.products.length > 0, title: 'List your products', text: `${d.products.length} products with their onboarding fees`, action: <Button size="sm" variant="outline" onClick={() => go('products')}>Open <ChevronRight /></Button> },
    { done: knows, title: 'Teach the voice agent', text: knows ? 'Manuals are loaded: technicians get answers from your own documents' : 'Write or import a manual: the agent answers only from it', action: <Button size="sm" variant="outline" onClick={() => go('products')}>Open <ChevronRight /></Button> },
    { done: d.signed_up, title: 'Add a payment method', text: 'Card on file with Third Hand (Stripe Checkout). Used for onboarding fees and overage.', action: d.stripe ? <Button size="sm" disabled={!!busy} onClick={() => act('signup', async () => { location.href = (await post('/api/oem/signup')).url })}>Add card</Button> : null },
    { done: d.credits.granted > 0, title: 'Pay Third Hand: buy credits', text: `Prepaid credits at ${money(d.cents_per_minute)} per guided minute. Each machine you sell adds its onboarding fee.`,
      action: d.stripe && d.signed_up ? <div className="flex gap-1.5">{PACKS.map(c => <Button key={c} size="sm" disabled={!!busy} onClick={() => act('topup', async () => { location.href = (await post('/api/oem/topup', { cents: c })).url })}>{money(c)}</Button>)}</div> : null },
  ]
  const done = steps.filter(s => s.done).length
  if (done === steps.length) return null
  return (
    <div className="floating rounded-2xl p-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold">Get live with Third Hand</h2>
          <p className="text-xs text-muted-foreground">{done} of {steps.length} done. Once paid, your buyers' technicians can talk to your machines.</p>
        </div>
        <div className="h-2 w-40 rounded-full bg-border"><div className="h-full rounded-full bg-signal transition-all" style={{ width: `${(done / steps.length) * 100}%` }} /></div>
      </div>
      <ol className="mt-4 divide-y">
        {steps.map((s, i) => (
          <li key={s.title} className="flex items-center gap-3 py-2.5">
            <span className={`grid size-6 shrink-0 place-items-center rounded-full border text-[11px] ${s.done ? 'border-signal bg-signal text-white' : 'text-muted-foreground'}`}>{s.done ? <Check className="size-3.5" /> : i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className={`text-sm font-medium ${s.done ? 'text-muted-foreground line-through decoration-1' : ''}`}>{s.title}</div>
              <div className="truncate text-xs text-muted-foreground">{s.text}</div>
            </div>
            {!s.done && s.action}
          </li>
        ))}
      </ol>
      {edit && (
        <form className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3" onSubmit={e => { e.preventDefault(); act('profile', async () => { await post('/api/oem/profile', { name, city }); setEdit(false) }) }}>
          <Input className="max-w-64" value={name} onChange={e => setName(e.target.value)} placeholder="Company name" />
          <Input className="max-w-40" value={city} onChange={e => setCity(e.target.value)} placeholder="City" />
          <Button size="sm" type="submit" disabled={!!busy || !name.trim()}>Save</Button>
        </form>
      )}
    </div>
  )
}
