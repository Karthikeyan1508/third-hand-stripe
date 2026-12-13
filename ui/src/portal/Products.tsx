import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, Box, Download, FileText, Image as ImageIcon, Mic, Plus, Save, Trash2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, apiUrl, demoKey } from '../api'
import { money } from '../service'
import { post, type Ctx, type Product } from './shared'

type FileRow = { id: number; name: string; kind: string; mime: string; size: number; created: number }
type Full = Product & { manual: string; files: FileRow[] }
const MAX_MANUAL = 30000
const fileUrl = (id: number, download = false) => `${apiUrl(`/api/doc?id=${id}`)}&key=${encodeURIComponent(demoKey())}${download ? '&download=1' : ''}`
const kb = (n: number) => n < 1024 * 100 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`
const KIND = { cad: ['CAD', Box], diagram: ['Diagram', ImageIcon], document: ['Document', FileText] } as const
const field = 'mt-1.5 h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm font-normal outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40'

export function Products({ d, busy, act }: Ctx) {
  const [sel, setSel] = useState(d.products[0]?.id ?? 0)
  const [full, setFull] = useState<Full | null>(null)
  const [tab, setTab] = useState<'knowledge' | 'files'>('knowledge')
  const [draft, setDraft] = useState('')
  const [meta, setMeta] = useState({ name: '', category: '', fee: '', description: '' })
  const [adding, setAdding] = useState(false)
  const [fresh, setFresh] = useState({ name: '', category: '', fee: '100', description: '' })
  const pick = useRef<HTMLInputElement>(null)
  const imp = useRef<HTMLInputElement>(null)

  const load = useCallback(async (id: number, keepDraft = false) => {
    const j: Full = await (await api(`/api/product?id=${id}`)).json()
    setFull(j)
    if (!keepDraft) { setDraft(j.manual); setMeta({ name: j.name, category: j.category, fee: String(j.fee_cents / 100), description: j.description }) }
  }, [])
  useEffect(() => { if (sel) load(sel).catch(() => setFull(null)) }, [sel, load])

  const dirty = full ? draft !== full.manual : false
  const metaDirty = full ? meta.name !== full.name || meta.category !== full.category || Number(meta.fee) * 100 !== full.fee_cents || meta.description !== full.description : false
  const sample = full ? d.machines.find(m => m.model === full.model) : undefined

  const upload = (files: FileList | null) => files && act('upload', async () => {
    for (const f of Array.from(files)) {
      if (f.size > 2 * 1024 * 1024) throw new Error(`${f.name} is over 2 MB`)
      const r = await api(`/api/docs?product=${sel}&name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f })
      if (!r.ok) throw new Error((await r.json()).error ?? 'upload failed')
    }
    await load(sel, true)
    return `Uploaded ${files.length} file${files.length > 1 ? 's' : ''}.`
  })

  return (
    <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
      <div className="space-y-2">
        {d.products.map(p => (
          <button key={p.id} onClick={() => setSel(p.id)} className={`w-full rounded-lg border bg-card p-3.5 text-left shadow-xs transition-colors hover:border-primary/50 ${p.id === sel ? 'border-primary ring-1 ring-primary' : ''}`}>
            <div className="flex items-baseline justify-between gap-2"><span className="font-medium">{p.name}</span><span className="font-mono text-xs text-muted-foreground">{money(p.fee_cents)}</span></div>
            <div className="text-xs text-muted-foreground">{p.category} · {p.machines} sold</div>
            <div className="mt-2 flex gap-3 text-[13px] font-medium">
              <span className="flex items-center gap-1"><BookOpen className="size-3" />{p.manual_chars ? `${Math.round(p.manual_chars / 1000)}k chars` : <b className="font-medium text-primary">no manual</b>}</span>
              <span className="flex items-center gap-1"><FileText className="size-3" />{p.docs} files</span>
            </div>
          </button>
        ))}
        {adding ? (
          <form className="space-y-2 rounded-lg border bg-card p-3.5" onSubmit={e => { e.preventDefault(); act('product', async () => {
            const p = await post('/api/products', { name: fresh.name, category: fresh.category, fee_cents: Math.round(Number(fresh.fee) * 100), description: fresh.description })
            setAdding(false); setFresh({ name: '', category: '', fee: '100', description: '' }); setSel(p.id)
            return `Added ${p.name}. Now write its manual.`
          }) }}>
            <Input autoFocus placeholder="Product name" value={fresh.name} onChange={e => setFresh({ ...fresh, name: e.target.value })} />
            <div className="flex gap-2"><Input placeholder="Category" value={fresh.category} onChange={e => setFresh({ ...fresh, category: e.target.value })} /><Input className="w-24" type="number" min="0" placeholder="Fee $" value={fresh.fee} onChange={e => setFresh({ ...fresh, fee: e.target.value })} /></div>
            <Input placeholder="One-line description" value={fresh.description} onChange={e => setFresh({ ...fresh, description: e.target.value })} />
            <div className="flex gap-2"><Button size="sm" type="submit" disabled={!!busy || !fresh.name.trim()}>Add product</Button><Button size="sm" type="button" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button></div>
          </form>
        ) : <Button variant="outline" className="w-full" onClick={() => setAdding(true)}><Plus /> New product</Button>}
      </div>

      {full ? (
        <div className="rounded-lg border bg-card p-5 shadow-xs">
          <div className="grid gap-2 sm:grid-cols-[1fr_140px_110px]">
            <label className="text-[13px] font-medium">Name<input className={field} value={meta.name} onChange={e => setMeta({ ...meta, name: e.target.value })} /></label>
            <label className="text-[13px] font-medium">Category<input className={field} value={meta.category} onChange={e => setMeta({ ...meta, category: e.target.value })} /></label>
            <label className="text-[13px] font-medium">Onboarding fee $<input className={field} type="number" min="0" value={meta.fee} onChange={e => setMeta({ ...meta, fee: e.target.value })} /></label>
            <label className="text-[13px] font-medium sm:col-span-3">Description<input className={field} value={meta.description} onChange={e => setMeta({ ...meta, description: e.target.value })} /></label>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <Button size="sm" variant="outline" disabled={!!busy || !metaDirty} onClick={() => act('meta', async () => {
              await post('/api/product', { id: sel, name: meta.name, category: meta.category, fee_cents: Math.round(Number(meta.fee) * 100), description: meta.description }); await load(sel); return 'Saved. The new fee applies to future sales.'
            })}><Save /> Save details</Button>
            <Button size="sm" variant="ghost" className="ml-auto text-destructive" disabled={!!busy || full.machines > 0} title={full.machines ? 'Machines of this product are in the field' : ''} onClick={() => {
              if (confirm(`Delete ${full.name} and its files?`)) act('delete', async () => { await post('/api/product/delete', { id: sel }); setSel(d.products.find(p => p.id !== sel)?.id ?? 0); setFull(null); return 'Deleted.' })
            }}><Trash2 /> Delete</Button>
          </div>

          <div className="mt-5 flex gap-1 border-b">
            {(['knowledge', 'files'] as const).map(t => (
              <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t ? 'border-primary font-medium' : 'border-transparent text-muted-foreground'}`}>
                {t === 'knowledge' ? 'Knowledge base' : `CAD and documents (${full.files.length})`}
              </button>
            ))}
          </div>

          {tab === 'knowledge' ? (
            <div className="mt-4">
              <p className="flex items-start gap-2 text-xs text-muted-foreground"><Mic className="mt-0.5 size-3.5 shrink-0" />The voice agent reads this on every call for machines of this product and answers only from it. Specs, torques, limits, troubleshooting, safety. Edits apply from the next call.</p>
              <textarea className="mt-3 h-[420px] w-full resize-y rounded-lg border bg-card p-3 font-mono text-[12.5px] leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                value={draft} onChange={e => setDraft(e.target.value)} spellCheck={false} placeholder="# Service manual&#10;&#10;## Nameplate&#10;- Rated current: ...&#10;&#10;## Troubleshooting&#10;- Symptom: causes in order" />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button disabled={!!busy || !dirty || draft.length > MAX_MANUAL} onClick={() => act('manual', async () => { await post('/api/product', { id: sel, manual: draft }); await load(sel); return 'Knowledge saved. The next call uses it.' })}><Save /> Save knowledge</Button>
                <input ref={imp} type="file" accept=".md,.txt,.markdown,text/plain" hidden onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; const text = await f.text(); setDraft(p => p.trim() ? `${p.trimEnd()}\n\n${text}` : text) }} />
                <Button variant="outline" onClick={() => imp.current?.click()}><Upload /> Import .md / .txt</Button>
                {sample && <a className="text-xs text-muted-foreground underline" href={`/?serial=${sample.serial}`}>Test it as a technician ({sample.serial})</a>}
                <span className={`ml-auto font-mono text-xs ${draft.length > MAX_MANUAL ? 'text-destructive' : 'text-muted-foreground'}`}>{draft.length.toLocaleString()} / {MAX_MANUAL.toLocaleString()}{dirty ? ' · unsaved' : ''}</span>
              </div>
            </div>
          ) : (
            <div className="mt-4">
              <input ref={pick} type="file" multiple hidden onChange={e => { upload(e.target.files); e.target.value = '' }} />
              <button className="grid w-full place-items-center gap-1 rounded-lg border border-dashed p-6 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-ink"
                onClick={() => pick.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); upload(e.dataTransfer.files) }}>
                <Upload className="size-5" />Drop files or click to upload
                <span className="text-xs">CAD (DWG, DXF, STEP, STL), diagrams (PNG, SVG, JPG), PDFs. Up to 2 MB each.</span>
              </button>
              <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
                {full.files.map(f => {
                  const [label, Icon] = KIND[f.kind as keyof typeof KIND] ?? KIND.document
                  return (
                    <li key={f.id} className="flex gap-3 rounded-lg border bg-card p-2.5">
                      {f.kind === 'diagram' ? <img src={fileUrl(f.id)} alt={f.name} className="size-14 shrink-0 rounded-lg border bg-white object-contain" /> : <div className="grid size-14 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"><Icon className="size-6" /></div>}
                      <div className="min-w-0 flex-1 text-[13px]">
                        <div className="truncate font-medium" title={f.name}>{f.name}</div>
                        <div className="text-xs text-muted-foreground">{label} · {kb(f.size)}</div>
                        <div className="mt-1 flex gap-1">
                          <a className="inline-flex items-center gap-1 text-xs underline" href={fileUrl(f.id)} target="_blank" rel="noreferrer">Open</a>
                          <a className="inline-flex items-center gap-1 text-xs underline" href={fileUrl(f.id, true)}><Download className="size-3" />Download</a>
                        </div>
                      </div>
                      <Button size="icon-sm" variant="ghost" aria-label={`Delete ${f.name}`} disabled={!!busy} onClick={() => act('doc', async () => { await post('/api/doc/delete', { id: f.id }); await load(sel, true) })}><Trash2 /></Button>
                    </li>
                  )
                })}
              </ul>
              {!full.files.length && <p className="mt-3 text-center text-sm text-muted-foreground">No files yet.</p>}
            </div>
          )}
        </div>
      ) : <div className="grid place-items-center rounded-lg border bg-card p-10 text-sm text-muted-foreground">Pick a product, or add one.</div>}
    </div>
  )
}
