import { useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card } from './ui'
import { post, type Ctx } from './shared'

/** The setup checklist: company, products, knowledge, a plan (paying Third Hand), then the first customer. Steps tick from real data. */
export function GetStarted({ d, busy, act, go, onboard }: Ctx) {
  const [edit, setEdit] = useState(false)
  const [name, setName] = useState(d.oem.name)
  const [city, setCity] = useState(d.oem.city)
  const knows = d.products.some(p => p.manual_chars >= 500)
  const steps = [
    { done: !!d.oem.name && !!d.oem.city, title: 'Company profile', text: `${d.oem.name}, ${d.oem.city}`, cta: 'Edit', run: () => setEdit(!edit) },
    { done: d.products.length > 0, title: 'List your products', text: `${d.products.length} products with onboarding fees`, cta: 'Open', run: () => go('products') },
    { done: knows, title: 'Teach the voice assistant', text: knows ? 'Manuals loaded: technicians get answers from your documents' : 'Add a manual: the assistant answers only from it', cta: 'Open', run: () => go('products') },
    { done: d.signed_up, title: 'Choose a plan and pay Third Hand', text: d.signed_up ? `${d.plans[d.plan ?? 'payg']?.name} plan` : 'Pick a monthly plan; the card is saved for onboarding fees', cta: 'Choose plan', run: () => go('billing') },
    { done: d.onboarded > 0, title: 'Onboard your first customer', text: 'Register a machine sale and print its QR sticker', cta: 'Onboard', run: () => onboard() },
  ]
  const done = steps.filter(s => s.done).length
  if (done === steps.length) return null
  return (
    <Card title="Set up your workspace" desc={`${done} of ${steps.length} complete`} action={<div className="mt-1 h-1.5 w-36 rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(done / steps.length) * 100}%` }} /></div>} flush>
      <ol className="divide-y">
        {steps.map(s => (
          <li key={s.title} className="flex items-center gap-3 px-5 py-3">
            <span className={`grid size-5 shrink-0 place-items-center rounded-full border ${s.done ? 'border-primary bg-primary text-primary-foreground' : 'border-input'}`}>{s.done && <Check className="size-3" />}</span>
            <div className="min-w-0 flex-1"><div className={`text-sm font-medium ${s.done ? 'text-muted-foreground' : ''}`}>{s.title}</div><div className="truncate text-[13px] text-muted-foreground">{s.text}</div></div>
            {!s.done && <Button size="sm" variant="outline" onClick={s.run}>{s.cta}</Button>}
          </li>
        ))}
      </ol>
      {edit && (
        <form className="flex flex-wrap items-center gap-2 border-t bg-muted/40 px-5 py-3" onSubmit={e => { e.preventDefault(); act('profile', async () => { await post('/api/oem/profile', { name, city }); setEdit(false) }) }}>
          <Input className="max-w-64 bg-card" value={name} onChange={e => setName(e.target.value)} placeholder="Company name" />
          <Input className="max-w-40 bg-card" value={city} onChange={e => setCity(e.target.value)} placeholder="City" />
          <Button size="sm" type="submit" disabled={!!busy || !name.trim()}>Save</Button>
        </form>
      )}
    </Card>
  )
}
