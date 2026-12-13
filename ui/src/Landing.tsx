// Landing page at "/": what Third Hand is, how money flows, and two doors into the demo.
import { useEffect, useState } from 'react'
import { ArrowRight, Box, Coins, Hand, Mic, QrCode, Wrench } from 'lucide-react'
import { api } from './api'

const STEPS = [
  { icon: QrCode, t: 'Scan the sticker', d: 'Every machine ships with a QR code. A technician scans it and Third Hand opens for that exact serial number.' },
  { icon: Mic, t: 'Just talk', d: 'Hands are busy, so the whole app is voice. "Show me the rear bearing." "Why is it overheating?" "Order that part."' },
  { icon: Box, t: 'The model moves', d: 'A live 3D model rotates, isolates and explodes on command while the assistant walks through the fix from the maker\'s own manual.' },
]
const MONEY = [
  ['Gulf Pump Services sells a pump', 'The maker pays Third Hand a one-time onboarding fee for that machine ($100 to $300). It becomes usage credit.'],
  ['The buyer\'s technician repairs it', 'Each guided minute is $1.00 and burns the maker\'s credit. Calls under 30 seconds are free.'],
  ['Month end', 'Credits are applied; anything beyond is overage on one invoice. The buyer never pays Third Hand.'],
]

export default function Landing() {
  const [serial, setSerial] = useState('')
  useEffect(() => { api('/api/dashboard').then(r => r.json()).then(d => setSerial(d.machines?.[0]?.serial ?? '')).catch(() => {}) }, [])
  const tech = serial ? `/?serial=${serial}` : '/?view=app'
  const btn = 'inline-flex h-11 items-center gap-2 rounded-lg px-5 text-[15px] font-medium transition-colors'
  return (
    <div className="portal min-h-dvh bg-background">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2.5 font-semibold"><span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground"><Hand className="size-4" /></span>Third Hand</div>
        <nav className="flex gap-2 text-sm"><a className="rounded-md px-3 py-1.5 hover:bg-muted" href="/?view=maker">Maker dashboard</a><a className="rounded-md px-3 py-1.5 hover:bg-muted" href={tech}>Technician view</a></nav>
      </header>

      <section className="mx-auto max-w-4xl px-6 pt-14 pb-16 text-center">
        <span className="rounded-full bg-accent px-3 py-1 text-xs font-medium text-primary">Voice repair copilot for machine exporters</span>
        <h1 className="mt-5 text-4xl font-semibold tracking-tight text-balance sm:text-6xl">The voice agent that<br />can <span className="text-primary">see your machine.</span></h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-pretty text-muted-foreground">Your machine is in Dubai, your expert is in India. Scan the sticker and Third Hand opens on that exact machine: its 3D model, manual and repair history. Hands busy? Just talk, and it shows you the part, the fault and the fix.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <a href={tech} className={`${btn} bg-primary text-primary-foreground hover:bg-primary/90`}><Wrench className="size-4" />Open technician view (Gulf)<ArrowRight className="size-4" /></a>
          <a href="/?view=maker" className={`${btn} border bg-card hover:bg-muted`}>Open maker dashboard</a>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Allow the microphone in the technician view. Stripe is in test mode.</p>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-16">
        <h2 className="text-center text-2xl font-semibold tracking-tight">How a repair goes</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <div key={s.t} className="rounded-xl border bg-card p-6 shadow-xs">
              <div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-lg bg-accent text-primary"><s.icon className="size-5" /></span><span className="text-sm text-muted-foreground">Step {i + 1}</span></div>
              <h3 className="mt-4 font-semibold">{s.t}</h3><p className="mt-1.5 text-[15px] text-muted-foreground">{s.d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y bg-card">
        <div className="mx-auto grid max-w-6xl gap-10 px-6 py-16 lg:grid-cols-2">
          <div>
            <span className="grid size-9 place-items-center rounded-lg bg-accent text-primary"><Coins className="size-5" /></span>
            <h2 className="mt-4 text-2xl font-semibold tracking-tight">Only the maker pays. By the minute.</h2>
            <p className="mt-3 text-muted-foreground">No licence, no per-seat fee. The exporter funds help for its own customers, and cost follows real use. Billing runs on Stripe: onboarding fees become credit grants, guided minutes are a usage meter, and the rest is one month-end invoice.</p>
            <a href="/?view=maker#billing" className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">See plans and billing <ArrowRight className="size-4" /></a>
          </div>
          <ol className="space-y-5">
            {MONEY.map(([t, d], i) => (
              <li key={t} className="flex gap-4"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{i + 1}</span><div><div className="font-medium">{t}</div><div className="text-[15px] text-muted-foreground">{d}</div></div></li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-6 py-16 text-center">
        <h2 className="text-2xl font-semibold tracking-tight">See both sides</h2>
        <p className="mt-2 text-muted-foreground">The technician fixes a Gulf Pump machine by voice. The maker watches usage, parts orders and credits.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <a href={tech} className={`${btn} bg-primary text-primary-foreground hover:bg-primary/90`}>Technician view</a>
          <a href="/?view=maker" className={`${btn} border bg-card hover:bg-muted`}>Maker dashboard</a>
        </div>
      </section>
      <footer className="border-t py-6 text-center text-xs text-muted-foreground">Third Hand · Stripe x OpenAI hackathon · Sarvam voice, Stripe billing</footer>
    </div>
  )
}
