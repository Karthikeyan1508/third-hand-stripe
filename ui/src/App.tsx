import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { marked } from 'marked'
import {
  ArrowRight, BookOpen, Box, Crosshair, Expand, Eye, Hand, ListChecks, Mic, MicOff, Minimize2,
  PhoneOff, RotateCcw, Search, ShieldAlert, Sparkles, Wrench,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { PARTS, byId, getState, mount, subscribe, viewerCommand, type Command } from './engine'
import { agentLevel, connect, disconnect, getVoice, subscribeVoice, toggleMic, type AgentStatus } from './voice'
import { loadMachine } from './service'
import { CheckoutCard, Flash, MachineTag, MeterChip, OrderButton, ServicePane, useService } from './ServiceUI'

const useView = () => useSyncExternalStore(subscribe, getState)
const useVoice = () => useSyncExternalStore(subscribeVoice, getVoice)
const run = (c: Command) => { try { viewerCommand(c) } catch (e) { console.error(e) } }
const pad = (n: number) => String(n).padStart(2, '0')

type ManualPart = { desc: string; notes: string }
function useManual() {
  const [md, setMd] = useState('')
  useEffect(() => { fetch('/manual.md').then(r => r.text()).then(setMd) }, [])
  return useMemo(() => {
    const parts: Record<string, ManualPart> = {}
    for (const line of md.split('\n')) {
      const c = line.split('|').map(s => s.trim())
      if (byId[c[1]] || PARTS.some(p => p.id === c[1])) parts[c[1]] = { desc: c[2], notes: c[3] }
    }
    // shortcut: trusts our own manual.md; sanitize if users can edit it
    return { html: md ? (marked.parse(md) as string) : '', parts }
  }, [md])
}

export default function App() {
  const host = useRef<HTMLDivElement>(null), overlay = useRef<HTMLDivElement>(null)
  const view = useView()
  const manual = useManual()
  const [tab, setTab] = useState('part')
  const [query, setQuery] = useState('')
  const { order, serial } = useService()

  useEffect(() => { loadMachine() }, [])
  useEffect(() => { if (serial) setTab('service') }, [serial])
  useEffect(() => { if (order) setTab('service') }, [order?.id])

  useEffect(() => { if (host.current && overlay.current && !host.current.firstChild) mount(host.current, overlay.current) }, [])
  // follow the agent: guide steps open the Guide tab, part commands open the Part tab
  useEffect(() => { if (view.step) setTab('guide') }, [view.step])
  useEffect(() => { if (view.selected && !view.step) setTab('part') }, [view.selected, view.step])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea')) return
      const map: Record<string, Command> = {
        e: { action: 'explode', on: !getState().exploded }, r: { action: 'reset' }, a: { action: 'show_all' },
        ArrowLeft: { action: 'rotate', direction: 'left' }, ArrowRight: { action: 'rotate', direction: 'right' },
        ArrowUp: { action: 'rotate', direction: 'up' }, ArrowDown: { action: 'rotate', direction: 'down' },
        '=': { action: 'zoom', direction: 'in' }, '+': { action: 'zoom', direction: 'in' }, '-': { action: 'zoom', direction: 'out' },
      }
      const c = map[e.key]
      if (c) { e.preventDefault(); run(c) }
    }
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey)
  }, [])

  const findInManual = (q: string) => { setTab('manual'); setQuery(q) }

  return (
    <div className="sheet relative h-dvh w-full overflow-hidden text-ink selection:bg-signal/25">
      <div ref={host} className="absolute inset-0 z-0" aria-label="3D model of the motor. Click a part to inspect it." />
      <div ref={overlay} className="pointer-events-none absolute inset-0 z-10" />
      <SheetFrame />

      <header className="absolute top-6 left-6 z-20 flex items-center gap-4">
       <div className="flex items-center gap-3">
        <div className="grid size-10 place-items-center rounded-xl bg-ink text-paper shadow-lg shadow-ink/20">
          <Hand className="size-5" strokeWidth={2.2} />
        </div>
        <div className="leading-tight">
          <div className="text-[17px] font-semibold tracking-tight">Third Hand</div>
          <div className="font-mono text-[11px] tracking-wide text-muted-foreground uppercase">Service copilot · TH-132M</div>
        </div>
       </div>
       <MachineTag />
      </header>

      <ActionChip />
      <Flash />
      <CheckoutCard />
      <SessionControls />
      <PartsPanel onSelect={id => run({ action: 'focus', part: id })} />

      <aside className="floating absolute top-24 right-6 bottom-6 z-20 flex w-[392px] flex-col overflow-hidden rounded-2xl max-lg:hidden">
        <Tabs value={tab} onValueChange={v => setTab(String(v))} className="flex min-h-0 flex-1 flex-col gap-0">
          <div className="border-b px-3 pt-3 pb-2.5">
            <TabsList className="w-full">
              <TabsTrigger value="part"><Box /> Part</TabsTrigger>
              <TabsTrigger value="guide"><ListChecks /> Guide</TabsTrigger>
              <TabsTrigger value="manual"><BookOpen /> Manual</TabsTrigger>
              <TabsTrigger value="service"><Wrench /> Service</TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value="part" className="min-h-0 flex-1"><ScrollArea className="h-full"><PartPane info={manual.parts} onManual={findInManual} /></ScrollArea></TabsContent>
          <TabsContent value="guide" className="min-h-0 flex-1"><ScrollArea className="h-full"><GuidePane /></ScrollArea></TabsContent>
          <TabsContent value="service" className="min-h-0 flex-1"><ScrollArea className="h-full"><ServicePane /></ScrollArea></TabsContent>
          <TabsContent value="manual" className="flex min-h-0 flex-1 flex-col">
            <ManualPane html={manual.html} query={query} setQuery={setQuery} />
          </TabsContent>
        </Tabs>
      </aside>

      <VoiceDock />
      <TitleBlock />
    </div>
  )
}

/* Drawing-sheet border with zone markers, like an engineering drawing. */
function SheetFrame() {
  return (
    <div className="pointer-events-none absolute inset-3 z-10 rounded-[22px] border border-blueprint/20" aria-hidden>
      <div className="absolute inset-x-24 -top-[7px] flex justify-between font-mono text-[9px] text-blueprint/50">
        {[1, 2, 3, 4, 5, 6, 7, 8].map(n => <span key={n} className="bg-paper px-1">{n}</span>)}
      </div>
      <div className="absolute inset-y-24 -left-[5px] flex flex-col justify-between font-mono text-[9px] text-blueprint/50">
        {['A', 'B', 'C', 'D', 'E'].map(n => <span key={n} className="bg-paper py-1">{n}</span>)}
      </div>
    </div>
  )
}

function ActionChip() {
  const { lastAction } = useView()
  if (!lastAction) return null
  return (
    <div key={lastAction.at} className="rise absolute top-7 left-1/2 z-20 -translate-x-1/2">
      <div className="floating flex items-center gap-2 rounded-full py-1.5 pr-3.5 pl-2 text-[13px] font-medium">
        <span className="grid size-5 place-items-center rounded-full bg-signal text-signal-foreground"><Sparkles className="size-3" /></span>
        {lastAction.text}
      </div>
    </div>
  )
}

const STATUS: Record<AgentStatus, { label: string; dot: string }> = {
  off: { label: 'Offline', dot: 'bg-muted-foreground/40' },
  connecting: { label: 'Connecting', dot: 'bg-amber-500 animate-pulse' },
  listening: { label: 'Listening', dot: 'bg-emerald-500 shadow-[0_0_0_4px] shadow-emerald-500/20' },
  thinking: { label: 'Thinking', dot: 'bg-amber-500 animate-pulse' },
  speaking: { label: 'Speaking', dot: 'bg-signal shadow-[0_0_0_4px] shadow-signal/25' },
  error: { label: 'Error', dot: 'bg-destructive' },
}

function SessionControls() {
  const v = useVoice(), live = v.status !== 'off' && v.status !== 'error'
  return (
    <div className="absolute top-6 right-6 z-20 flex items-center gap-2">
      <MeterChip />
      <div className="floating flex h-9 items-center gap-2 rounded-full px-3.5 text-[13px] font-medium" role="status" title={v.error ?? undefined}>
        <span className={cn('size-2 rounded-full', STATUS[v.status].dot)} />
        {v.status === 'error' ? (v.error && v.error.length < 48 ? v.error : 'Connection failed') : STATUS[v.status].label}
      </div>
      {live ? (
        <Button variant="destructive" size="lg" className="h-9 rounded-full px-4" onClick={disconnect}><PhoneOff /> End session</Button>
      ) : (
        <Button size="lg" className="h-9 rounded-full bg-signal px-4 text-signal-foreground shadow-md shadow-signal/30 hover:bg-signal/90" onClick={connect} disabled={v.status === 'connecting'}>
          <Mic /> Start talking
        </Button>
      )}
    </div>
  )
}

function PartsPanel({ onSelect }: { onSelect: (id: string) => void }) {
  const view = useView()
  const groups = [...new Set(PARTS.map(p => p.group))]
  return (
    <nav aria-label="Bill of materials" className="floating absolute top-24 left-6 z-20 w-64 overflow-hidden rounded-2xl max-md:hidden">
      <div className="flex items-center justify-between px-4 pt-3.5 pb-2">
        <span className="font-mono text-[11px] font-medium tracking-[.12em] text-muted-foreground uppercase">Bill of materials</span>
        <Badge variant="outline" className="font-mono">{PARTS.length}</Badge>
      </div>
      <ScrollArea className="max-h-[calc(100dvh-330px)]">
        <div className="px-2 pb-2">
          {groups.map(g => (
            <div key={g} className="mb-1">
              <div className="px-2 pt-2 pb-1 text-[11px] font-medium text-muted-foreground">{g}</div>
              {PARTS.filter(p => p.group === g).map(p => {
                const m = view.mode[p.id], sel = view.selected === p.id
                return (
                  <button key={p.id} onClick={() => onSelect(p.id)}
                    className={cn('group flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50',
                      sel && 'bg-signal/10 text-ink', m === 'ghost' && 'opacity-40')}>
                    <span className={cn('grid size-6 shrink-0 place-items-center rounded-full border font-mono text-[10.5px] transition-colors',
                      m === 'hl' || sel ? 'border-signal bg-signal text-signal-foreground' : 'border-ink/25 text-ink/70 group-hover:border-ink/50')}>{p.no}</span>
                    <span className={cn('truncate', sel && 'font-medium')}>{p.name}</span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </ScrollArea>
    </nav>
  )
}

function PartPane({ info, onManual }: { info: Record<string, ManualPart>; onManual: (q: string) => void }) {
  const { selected } = useView()
  const p = selected ? byId[selected] : null
  if (!p) return (
    <div className="flex flex-col items-center px-8 py-16 text-center">
      <div className="mb-4 grid size-14 place-items-center rounded-2xl border border-dashed border-ink/25"><Crosshair className="size-6 text-muted-foreground" /></div>
      <div className="font-medium">Pick a part</div>
      <p className="mt-1 text-sm text-muted-foreground">Click the model, choose from the bill of materials, or just say</p>
      <p className="mt-3 rounded-lg bg-muted px-3 py-1.5 text-sm italic">“Show me the front bearing”</p>
    </div>
  )
  const i = info[p.id]
  return (
    <div key={p.id} className="rise p-5">
      <div className="flex items-start justify-between">
        <span className="font-mono text-5xl leading-none font-light tracking-tighter text-signal">{pad(p.no)}</span>
        <Badge variant="secondary">{p.group}</Badge>
      </div>
      <h2 className="mt-4 text-xl font-semibold tracking-tight">{p.name}</h2>
      <p className="mt-1.5 text-sm text-muted-foreground">{i?.desc}</p>
      {i?.notes && (
        <div className="mt-5 rounded-xl border border-signal/25 bg-signal/[.06] p-3.5">
          <div className="mb-1 flex items-center gap-1.5 font-mono text-[10.5px] font-medium tracking-wider text-signal uppercase"><ShieldAlert className="size-3.5" /> Wear and failure</div>
          <p className="text-[13px] leading-relaxed">{i.notes}</p>
        </div>
      )}
      <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border text-[13px]">
        <div className="bg-card p-3"><dt className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">Part id</dt><dd className="mt-0.5 font-mono">{p.id}</dd></div>
        <div className="bg-card p-3"><dt className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">Item no.</dt><dd className="mt-0.5 font-mono">{pad(p.no)} / {pad(PARTS.length)}</dd></div>
      </dl>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => run({ action: 'focus', part: p.id })}><Crosshair /> Focus</Button>
        <Button variant="outline" onClick={() => run({ action: 'isolate', parts: [p.id] })}><Eye /> Isolate</Button>
        <Button variant="ghost" onClick={() => onManual(p.id)}><BookOpen /> In manual</Button>
        <OrderButton part={p.id} />
      </div>
    </div>
  )
}

function GuidePane() {
  const { step } = useView()
  if (!step) return (
    <div className="p-5">
      <span className="font-mono text-[11px] tracking-[.12em] text-muted-foreground uppercase">Procedure 9</span>
      <h2 className="mt-2 text-xl font-semibold tracking-tight">Replace the drive-end bearing</h2>
      <p className="mt-2 text-sm text-muted-foreground">Eight guided steps, from lock-out to coupling alignment. Third Hand highlights each part and reads the instruction.</p>
      <div className="mt-5 space-y-2">
        {['“Start the bearing replacement guide”', '“Next step”', '“Go back”', '“What torque for the end shield?”'].map(t => (
          <div key={t} className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm"><Mic className="size-3.5 text-signal" />{t}</div>
        ))}
      </div>
    </div>
  )
  return (
    <div key={step.number} className="rise p-5">
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-[11px] tracking-[.12em] text-muted-foreground uppercase">Step</span>
        <span className="font-mono text-sm"><b className="text-2xl font-light text-signal">{pad(step.number)}</b> / {pad(step.total)}</span>
      </div>
      <div className="mt-3 flex gap-1">
        {Array.from({ length: step.total }, (_, i) => (
          <span key={i} className={cn('h-1.5 flex-1 rounded-full transition-colors', i + 1 < step.number ? 'bg-ink/70' : i + 1 === step.number ? 'bg-signal' : 'bg-border')} />
        ))}
      </div>
      <h2 className="mt-5 text-xl font-semibold tracking-tight">{step.title}</h2>
      <p className="mt-2 text-[15px] leading-relaxed">{step.text}</p>
      {step.number === 1 && (
        <div className="mt-4 flex gap-2 rounded-xl border border-destructive/25 bg-destructive/5 p-3 text-[13px]"><ShieldAlert className="size-4 shrink-0 text-destructive" /> Lock out, tag out, and prove zero voltage before you open anything.</div>
      )}
      <Separator className="my-5" />
      <div className="font-mono text-[10.5px] tracking-wider text-muted-foreground uppercase">Parts in this step</div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {step.parts.map(id => (
          <button key={id} onClick={() => run({ action: 'focus', part: id })} className="inline-flex items-center gap-1.5 rounded-full border bg-card py-1 pr-2.5 pl-1 text-[12.5px] hover:border-signal/50">
            <span className="grid size-5 place-items-center rounded-full bg-ink font-mono text-[10px] text-paper">{byId[id].no}</span>{byId[id].name}
          </button>
        ))}
      </div>
      <div className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><ArrowRight className="size-4" /> Say “next” when you are done</div>
    </div>
  )
}

function ManualPane({ html, query, setQuery }: { html: string; query: string; setQuery: (q: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current; if (!el) return
    el.innerHTML = html
    const q = query.trim(); if (q.length < 2) return
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), hits: Text[] = []
    while (walker.nextNode()) { re.lastIndex = 0; if (re.test(walker.currentNode.nodeValue ?? '')) hits.push(walker.currentNode as Text) }
    for (const n of hits) {
      const frag = document.createDocumentFragment(), text = n.nodeValue ?? ''
      let last = 0
      for (const m of text.matchAll(re)) {
        frag.append(text.slice(last, m.index), Object.assign(document.createElement('mark'), { textContent: m[0] }))
        last = (m.index ?? 0) + m[0].length
      }
      frag.append(text.slice(last)); n.replaceWith(frag)
    }
    el.querySelector('mark')?.scrollIntoView({ block: 'center' })
  }, [html, query])
  return (
    <>
      <div className="relative px-4 pt-3 pb-2">
        <Search className="pointer-events-none absolute top-1/2 left-7 size-4 -translate-y-1/2 translate-y-[-2px] text-muted-foreground" />
        <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search torque, bearing, vibration…" className="h-9 bg-card pl-9" aria-label="Search manual" />
      </div>
      <ScrollArea className="min-h-0 flex-1"><div ref={box} className="manual px-5 pt-2 pb-8" /></ScrollArea>
    </>
  )
}

/* Bars that breathe while idle and follow the agent's voice level while it speaks. */
function Waveform({ status }: { status: AgentStatus }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!, ctx = c.getContext('2d')!, dpr = Math.min(devicePixelRatio, 2), N = 18, bars = new Array(N).fill(0)
    c.width = 108 * dpr; c.height = 32 * dpr; ctx.scale(dpr, dpr)
    const ink = getComputedStyle(c).getPropertyValue('--ink'), signal = getComputedStyle(c).getPropertyValue('--signal')
    let raf = 0
    const draw = (t: number) => {
      const lvl = status === 'speaking' ? Math.min(1, agentLevel() * 3 + 0.25) : status === 'listening' ? 0.18 : status === 'thinking' ? 0.3 : 0.08
      ctx.clearRect(0, 0, 108, 32); ctx.fillStyle = status === 'speaking' ? signal : ink
      for (let i = 0; i < N; i++) {
        const wobble = status === 'thinking' ? (Math.sin(t / 180 - i * 0.6) + 1) / 2 : (Math.sin(t / 260 + i * 1.7) + Math.sin(t / 410 + i)) / 4 + 0.5
        bars[i] += (Math.max(0.08, lvl * wobble) - bars[i]) * 0.25
        const h = 4 + bars[i] * 26
        ctx.globalAlpha = status === 'off' ? 0.25 : 0.9
        ctx.beginPath(); ctx.roundRect(i * 6, 16 - h / 2, 3, h, 1.5); ctx.fill()
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [status])
  return <canvas ref={ref} style={{ width: 108, height: 32 }} aria-hidden />
}

function VoiceDock() {
  const v = useVoice(), view = useView(), live = v.status !== 'off' && v.status !== 'error'
  const btn = (label: string, k: string, icon: React.ReactNode, c: Command) => (
    <Button variant="ghost" className="h-9 gap-2 rounded-xl px-2.5" onClick={() => run(c)} aria-label={label}>{icon}<span className="max-xl:hidden">{label}</span><Kbd>{k}</Kbd></Button>
  )
  return (
    <div className="absolute bottom-6 left-1/2 z-20 flex w-[min(640px,calc(100vw-48px))] -translate-x-1/2 flex-col items-center gap-3 lg:w-[min(640px,calc(100vw-760px))] lg:min-w-[520px]">
      {(v.you || v.agent) && (
        <div className="w-full text-center">
          {v.you && <div className="text-[13px] text-muted-foreground">“{v.you}”</div>}
          {v.agent && <div key={v.agent} className="rise mt-1 text-[17px] leading-snug font-medium text-balance">{v.agent}</div>}
        </div>
      )}
      <div className="floating flex items-center gap-1 rounded-2xl p-1.5">
        <div className="flex items-center gap-2.5 pr-2 pl-2">
          <Waveform status={v.status} />
        </div>
        <Button variant={v.micOn || !live ? 'secondary' : 'destructive'} size="icon-lg" className="rounded-xl" disabled={!live} onClick={toggleMic} aria-label={v.micOn ? 'Mute microphone' : 'Unmute microphone'}>
          {v.micOn || !live ? <Mic /> : <MicOff />}
        </Button>
        <Separator orientation="vertical" className="mx-1.5 h-6" />
        {view.exploded ? btn('Assemble', 'E', <Minimize2 />, { action: 'explode', on: false }) : btn('Explode', 'E', <Expand />, { action: 'explode', on: true })}
        {btn('Show all', 'A', <Eye />, { action: 'show_all' })}
        {btn('Reset', 'R', <RotateCcw />, { action: 'reset' })}
      </div>
    </div>
  )
}

/* Engineering-drawing title block. */
function TitleBlock() {
  const cells: [string, string][] = [['Model', 'TH-132M'], ['Rating', '7.5 kW · 4P'], ['Supply', '400 V Δ · 14.5 A'], ['Class', 'IE3 · IP55 · F']]
  return (
    <div className="floating absolute bottom-6 left-6 z-20 w-64 overflow-hidden rounded-2xl text-[12px] max-md:hidden">
      <div className="flex items-center justify-between border-b px-3.5 py-2">
        <span className="font-mono text-[10.5px] tracking-[.12em] text-muted-foreground uppercase">Induction motor</span>
        <span className="font-mono text-[10.5px] text-muted-foreground">Sheet 1/1</span>
      </div>
      <dl className="grid grid-cols-2">
        {cells.map(([k, val], i) => (
          <div key={k} className={cn('px-3.5 py-2', i % 2 === 0 && 'border-r', i < 2 && 'border-b')}>
            <dt className="font-mono text-[9.5px] tracking-wider text-muted-foreground uppercase">{k}</dt>
            <dd className="font-medium">{val}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
