import { useEffect, useRef, useState } from 'react'
import { Lock } from 'lucide-react'
import { api } from '../api'
import { Modal } from './ui'
import type { Session } from './shared'

/* eslint-disable @typescript-eslint/no-explicit-any */
let stripeJs: Promise<any> | null = null
const loadStripeJs = () => stripeJs ??= new Promise((ok, fail) => {
  if ((window as any).Stripe) return ok((window as any).Stripe)
  const s = document.createElement('script')
  s.src = 'https://js.stripe.com/endive/stripe.js'
  s.onload = () => ok((window as any).Stripe)
  s.onerror = () => { stripeJs = null; fail(new Error('Could not load Stripe.js')) }
  document.head.appendChild(s)
})

/** Stripe Checkout embedded in the portal. Finished sessions are noticed by polling /api/confirm, so no webhook is needed. */
export function Pay({ session, title, onDone, onClose }: { session: Session; title: string; onDone: (result: string) => void; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let checkout: any, stop = false
    Promise.all([loadStripeJs(), api('/api/config').then(r => r.json())]).then(async ([Stripe, cfg]) => {
      if (!cfg.stripe_pk) throw new Error('Stripe publishable key is not set on the server.')
      checkout = await Stripe(cfg.stripe_pk).createEmbeddedCheckoutPage({ fetchClientSecret: async () => session.client_secret })
      if (!stop && host.current) checkout.mount(host.current)
    }).catch(e => setErr(e.message ?? String(e)))
    const poll = setInterval(async () => {
      const j = await api(`/api/confirm?session=${session.id}`).then(r => r.json()).catch(() => null)
      if (j?.result && j.result !== 'not completed') { clearInterval(poll); onDone(j.result) }
    }, 2500)
    return () => { stop = true; clearInterval(poll); try { checkout?.destroy() } catch { /* already gone */ } }
  }, [session, onDone])
  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="p-5">
        {err ? <p className="text-sm text-destructive">{err}</p> : <div ref={host} className="min-h-[420px]" />}
        <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-muted-foreground"><Lock className="size-3" />Payments are processed by Stripe in test mode. Use card 4242 4242 4242 4242, any future date and CVC.</p>
      </div>
    </Modal>
  )
}
