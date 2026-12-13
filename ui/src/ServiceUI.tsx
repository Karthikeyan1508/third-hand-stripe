// Service UI: scanned machine, repair-minute meter, Service tab, Stripe checkout card, toasts.
import { useEffect, useState, useSyncExternalStore } from 'react'
import QRCode from 'qrcode'
import { CheckCircle2, CreditCard, ExternalLink, MapPin, Package, QrCode, Timer, Wrench, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { byId } from './engine'
import {
  CENTS_PER_MINUTE, billableMinutes, clearFlash, closeOrder, getService, money, orderPart, subscribeService,
} from './service'

export const useService = () => useSyncExternalStore(subscribeService, getService)
const ago = (t: number) => {
  const d = Math.floor((Date.now() / 1000 - t) / 86400)
  return d < 1 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`
}

export function QR({ text, size = 132, className }: { text: string; size?: number; className?: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => { QRCode.toDataURL(text, { margin: 1, width: size * 2, color: { dark: '#1d2430' } }).then(setSrc) }, [text, size])
  return src ? <img src={src} width={size} height={size} alt={`QR code for ${text}`} className={cn('rounded-md', className)} /> : <div style={{ width: size, height: size }} />
}

/** Live repair-minute meter while a session runs: what the maker will be billed. */
export function MeterChip() {
  const { sessionStart } = useService()
  const [now, setNow] = useState(Date.now())
  useEffect(() => { if (!sessionStart) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [sessionStart])
  if (!sessionStart) return null
  const secs = Math.max(0, (now - sessionStart) / 1000), mins = billableMinutes(secs)
  const mmss = `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`
  return (
    <div className="floating flex h-9 items-center gap-2 rounded-full px-3.5 font-mono text-[12px]" title="Counts against the machine maker's credits, per guided minute. Sessions under 30 s or that crash are free.">
      <Timer className="size-3.5 text-signal" />
      <span className="tabular-nums">{mmss}</span>
      <span className="text-muted-foreground">·</span>
      {mins ? <span className="tabular-nums">{mins} min · {money(mins * CENTS_PER_MINUTE)}</span> : <span className="text-muted-foreground">free under 30 s</span>}
    </div>
  )
}

export function MachineTag() {
  const { serial, machine } = useService()
  if (!serial) return null
  return (
    <div className="floating flex w-fit items-center gap-2 rounded-full py-1 pr-3 pl-1.5 text-[12px]">
      <span className="grid size-5 place-items-center rounded-full bg-ink text-paper"><QrCode className="size-3" /></span>
      <span className="font-mono">{serial}</span>
      {machine ? <span className="text-muted-foreground">· {machine.site}, {machine.country}</span> : <span className="text-destructive">· unknown serial</span>}
    </div>
  )
}

export function OrderButton({ part }: { part: string }) {
  const { catalog } = useService()
  const sku = Object.keys(catalog).find(k => k === part) ?? Object.keys(catalog).find(k => catalog[k].parts.includes(part))
  if (!sku) return null
  return <Button variant="outline" onClick={() => orderPart(sku)}><Package /> Order · {money(catalog[sku].cents)}</Button>
}

export function ServicePane() {
  const { serial, machine } = useService()
  if (!serial || !machine) return (
    <div className="flex flex-col items-center px-8 py-16 text-center">
      <div className="mb-4 grid size-14 place-items-center rounded-2xl border border-dashed border-ink/25"><QrCode className="size-6 text-muted-foreground" /></div>
      <div className="font-medium">Scan the motor's QR code</div>
      <p className="mt-1 text-sm text-muted-foreground">The sticker on the nameplate opens this machine with its repair history and parts.</p>
      <a href="/?serial=TH132-2407-0193" className="mt-3 rounded-lg bg-muted px-3 py-1.5 font-mono text-xs hover:bg-muted/70">Try TH132-2407-0193</a>
    </div>
  )
  return (
    <div className="rise p-5">
      <span className="font-mono text-[11px] tracking-[.12em] text-muted-foreground uppercase">Serial</span>
      <div className="mt-1 font-mono text-lg">{machine.serial}</div>
      <div className="mt-2 flex items-center gap-1.5 text-sm"><MapPin className="size-3.5 text-signal" />{machine.owner} · {machine.site}, {machine.country}</div>
      <div className="mt-1 text-xs text-muted-foreground">{machine.model} · installed {machine.installed}</div>

      <div className="mt-6 mb-2 flex items-center justify-between font-mono text-[10.5px] tracking-wider text-muted-foreground uppercase">
        <span className="flex items-center gap-1.5"><Wrench className="size-3.5" /> Repair history</span><Badge variant="outline">{machine.repairs.length}</Badge>
      </div>
      <ol className="space-y-2">
        {machine.repairs.map(r => (
          <li key={r.id} className="rounded-xl border bg-card p-3 text-[13px]">
            <div className="flex items-center justify-between">
              <span className="font-medium">{byId[r.part]?.name ?? r.part}</span>
              <span className="text-[11px] text-muted-foreground">{ago(r.created)}</span>
            </div>
            <div className="mt-1 text-muted-foreground">{r.symptom}</div>
            <div className="mt-1">→ {r.fix}</div>
          </li>
        ))}
        {!machine.repairs.length && <li className="text-sm text-muted-foreground">No repairs yet.</li>}
      </ol>

      {!!machine.orders.length && <>
        <div className="mt-6 mb-2 flex items-center gap-1.5 font-mono text-[10.5px] tracking-wider text-muted-foreground uppercase"><Package className="size-3.5" /> Part orders</div>
        <ul className="space-y-1.5">
          {machine.orders.map(o => (
            <li key={o.id} className="flex items-center justify-between rounded-lg border bg-card px-3 py-2 text-[13px]">
              <span className="truncate">{o.qty} × {o.name}</span>
              <Badge variant={o.status === 'paid' ? 'default' : 'outline'} className={cn(o.status === 'paid' && 'bg-emerald-600')}>{o.status}</Badge>
            </li>
          ))}
        </ul>
      </>}
    </div>
  )
}

/** Stripe Checkout card: scan to pay on a phone, or open on this device. Flips to PAID when Stripe confirms. */
export function CheckoutCard() {
  const { order } = useService()
  if (!order) return null
  const paid = order.status === 'paid'
  return (
    <div className="rise floating absolute top-24 left-1/2 z-30 w-[340px] -translate-x-1/2 overflow-hidden rounded-2xl" role="dialog" aria-label="Part order">
      <div className="flex items-center justify-between border-b px-4 py-2.5">
        <span className="flex items-center gap-1.5 font-mono text-[11px] tracking-[.12em] text-muted-foreground uppercase"><CreditCard className="size-3.5" /> Order #{order.id}</span>
        <button onClick={closeOrder} aria-label="Close order" className="rounded-md p-1 hover:bg-muted"><X className="size-4" /></button>
      </div>
      <div className="p-4">
        <div className="text-[15px] font-medium">{order.qty} × {order.name}</div>
        <div className="mt-1 font-mono text-2xl font-light">{money(order.cents)}</div>
        {paid ? (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-600/30 bg-emerald-600/10 p-3 text-emerald-700">
            <CheckCircle2 className="size-5" /><span className="font-semibold tracking-wide">PAID</span><span className="text-sm">· dispatching to {order.serial || 'site'}</span>
          </div>
        ) : order.url ? (
          <div className="mt-4 flex items-center gap-4">
            <QR text={order.url} size={112} className="border" />
            <div className="space-y-2 text-[13px]">
              <p className="text-muted-foreground">Scan to pay on your phone, hands stay on the job.</p>
              <a href={order.url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'outline', size: 'sm' })}><ExternalLink /> Pay here</a>
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className="size-1.5 animate-pulse rounded-full bg-amber-500" /> Waiting for Stripe…</p>
            </div>
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">{order.error ?? 'Saved. Payments are off: add a Stripe sandbox key to get a payment link.'}</p>
        )}
      </div>
    </div>
  )
}

export function Flash() {
  const { flash } = useService()
  useEffect(() => { if (!flash) return; const t = setTimeout(clearFlash, 4000); return () => clearTimeout(t) }, [flash])
  if (!flash) return null
  return (
    <div key={flash} className="rise absolute top-16 left-1/2 z-30 -translate-x-1/2">
      <div className="floating flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-medium"><CheckCircle2 className="size-4 text-emerald-600" />{flash}</div>
    </div>
  )
}
