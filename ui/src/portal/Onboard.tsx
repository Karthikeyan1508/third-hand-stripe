import { useState } from 'react'
import { Check, Printer, UserPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { money } from '../service'
import { QR } from '../ServiceUI'
import { Label, Modal, selectCls } from './ui'
import { post, type Ctx } from './shared'

type Done = { machine: { serial: string; site: string; country: string; model: string; owner: string; fee_cents: number }; credits: { balance: number } }
const STEPS = ['Customer', 'Machine', 'Review and pay']

/** Onboard a customer: who they are, which machine they bought and where it stands, then pay its onboarding fee and print the QR sticker. */
export function Onboard({ d, busy, act, go, buyerId, onClose }: Ctx & { buyerId?: number; onClose: () => void }) {
  const [step, setStep] = useState(0)
  const [existing, setExisting] = useState<number>(buyerId ?? 0)
  const [f, setF] = useState({ name: '', model: d.products[0]?.model ?? '', site: '', country: '' })
  const [done, setDone] = useState<Done | null>(null)
  const product = d.products.find(p => p.model === f.model)
  const buyer = d.buyers.find(b => b.id === existing)
  const customer = buyer?.name ?? f.name.trim()
  const blocked = d.stripe && !d.signed_up
  const ok = [!!customer, !!f.model && !!f.site.trim(), !blocked]
  const url = done ? `${location.origin}/?serial=${done.machine.serial}` : ''

  const pay = () => act('onboard', async () => {
    const r = existing ? await post('/api/purchase', { buyer_id: existing, model: f.model, site: f.site, country: f.country })
      : await post('/api/onboard', { name: f.name, model: f.model, site: f.site, country: f.country })
    setDone(r)
  })

  return (
    <Modal title={done ? 'Customer onboarded' : 'Onboard a customer'} onClose={onClose}>
      {done ? (
        <div className="p-5">
          <div className="flex items-center gap-2 text-sm text-emerald-700"><Check className="size-4" />{customer} is live. You paid {money(done.machine.fee_cents)}; credits are now {money(done.credits.balance)}.</div>
          <div className="sticker mx-auto mt-5 w-fit rounded-lg border-2 border-dashed p-4 text-center">
            <QR text={url} size={168} className="mx-auto" />
            <div className="mt-2 font-mono text-sm font-semibold">{done.machine.serial}</div>
            <div className="text-xs text-muted-foreground">{done.machine.model} · {done.machine.site}{done.machine.country ? `, ${done.machine.country}` : ''}</div>
            <div className="mt-1 text-[11px] font-medium">Scan for the Third Hand repair assistant</div>
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => print()}><Printer /> Print sticker</Button>
            <a href={url} className="inline-flex h-8 items-center rounded-lg border px-2.5 text-sm hover:bg-muted">Open as technician</a>
            <Button onClick={() => { onClose(); go('buyers') }}>Done</Button>
          </div>
        </div>
      ) : (
        <div>
          <ol className="flex border-b text-[13px]">
            {STEPS.map((s, i) => <li key={s} className={`flex-1 px-4 py-2.5 text-center ${i === step ? 'border-b-2 border-primary font-medium text-primary' : i < step ? 'text-foreground' : 'text-muted-foreground'}`}>{i + 1}. {s}</li>)}
          </ol>
          <div className="space-y-4 p-5">
            {step === 0 && <>
              <Label text="Customer">
                <select className={selectCls} value={existing} onChange={e => setExisting(Number(e.target.value))}>
                  <option value={0}>New customer</option>
                  {d.buyers.map(b => <option key={b.id} value={b.id}>Existing: {b.name}</option>)}
                </select>
              </Label>
              {!existing && <Label text="Company name"><Input autoFocus placeholder="e.g. Delta Shipyard Ltd" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Label>}
              <p className="text-[13px] text-muted-foreground">Their technicians scan the machine's QR sticker and talk to the repair assistant. Only you are billed.</p>
            </>}
            {step === 1 && <>
              <Label text="Product sold">
                <select className={selectCls} value={f.model} onChange={e => setF({ ...f, model: e.target.value })}>{d.products.map(p => <option key={p.id} value={p.model}>{p.name} ({p.category})</option>)}</select>
              </Label>
              <div className="grid gap-4 sm:grid-cols-2">
                <Label text="Site"><Input placeholder="e.g. Tema port workshop" value={f.site} onChange={e => setF({ ...f, site: e.target.value })} /></Label>
                <Label text="Country"><Input placeholder="e.g. Ghana" value={f.country} onChange={e => setF({ ...f, country: e.target.value })} /></Label>
              </div>
              {product && !product.manual_chars && <p className="rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-800">This product has no manual yet, so the assistant can't answer from documents. Add one under Products.</p>}
            </>}
            {step === 2 && <>
              <dl className="divide-y rounded-lg border text-[13px]">
                {[['Customer', customer], ['Machine', `${product?.name}, ${f.site}${f.country ? `, ${f.country}` : ''}`], ['Onboarding fee', money(product?.fee_cents ?? 0)], ['Charged to', d.signed_up ? 'Card on file with Third Hand' : 'No card yet'], ['You get', `${money(product?.fee_cents ?? 0)} of guided-minute credits`]].map(([k, v]) =>
                  <div key={k} className="flex justify-between px-4 py-2.5"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>)}
              </dl>
              {blocked && <p className="rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-800">Choose a plan first so there is a card to charge. <button className="font-medium underline" onClick={() => { onClose(); go('billing') }}>Go to Billing</button></p>}
            </>}
          </div>
          <footer className="flex justify-between border-t px-5 py-3.5">
            <Button variant="ghost" onClick={() => step ? setStep(step - 1) : onClose()}>{step ? 'Back' : 'Cancel'}</Button>
            {step < 2 ? <Button disabled={!ok[step]} onClick={() => setStep(step + 1)}>Continue</Button>
              : <Button disabled={!!busy || !ok[2]} onClick={pay}><UserPlus /> Pay {money(product?.fee_cents ?? 0)} and onboard</Button>}
          </footer>
        </div>
      )}
    </Modal>
  )
}
