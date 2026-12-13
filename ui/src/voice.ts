// Sarvam voice session over one WebSocket (/voice): mic PCM16 up, speech PCM16 down, viewer commands as JSON.
import { getState, subscribe, viewerCommand, type Command } from './engine'
import { getService, serviceCommand, setSessionStart } from './service'
import { api, demoKey, wsUrl } from './api'

export type AgentStatus = 'off' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'error'
export type VoiceState = { status: AgentStatus; error: string | null; you: string; agent: string; micOn: boolean }

let state: VoiceState = { status: 'off', error: null, you: '', agent: '', micOn: true }
const listeners = new Set<() => void>()
export const getVoice = () => state
export const subscribeVoice = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
const set = (patch: Partial<VoiceState>) => { state = { ...state, ...patch }; listeners.forEach(f => f()) }

const IN_RATE = 16000, OUT_RATE = 24000 // must match STT_RATE / TTS_RATE in sarvam.py

// Mic worklet: float frames -> 100 ms Int16 chunks.
const WORKLET = `class Cap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Int16Array(1600); this.n = 0 }
  process(inputs) {
    const ch = inputs[0][0]
    if (!ch) return true
    for (let i = 0; i < ch.length; i++) {
      const s = Math.max(-1, Math.min(1, ch[i]))
      this.buf[this.n++] = s < 0 ? s * 32768 : s * 32767
      if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice().buffer); this.n = 0 }
    }
    return true
  }
}
registerProcessor('cap', Cap)`

type Session = {
  ws: WebSocket; stream: MediaStream; micCtx: AudioContext
  outCtx: AudioContext; analyser: AnalyserNode; sources: Set<AudioBufferSourceNode>; next: number; gen: number
}
let s: Session | null = null
const levelBuf = new Uint8Array(256)

/** Agent's current output level 0..1, read every frame by the waveform. */
export const agentLevel = () => {
  if (!s) return 0
  s.analyser.getByteTimeDomainData(levelBuf)
  let peak = 0
  for (const v of levelBuf) peak = Math.max(peak, Math.abs(v - 128))
  return peak / 128
}

function play(sess: Session, pcm: ArrayBuffer) {
  const i16 = new Int16Array(pcm), buf = sess.outCtx.createBuffer(1, i16.length, OUT_RATE), f = buf.getChannelData(0)
  for (let i = 0; i < i16.length; i++) f[i] = i16[i] / 32768
  const src = sess.outCtx.createBufferSource()
  src.buffer = buf
  src.connect(sess.analyser)
  const at = Math.max(sess.outCtx.currentTime + 0.02, sess.next) // gapless queue
  src.start(at)
  sess.next = at + buf.duration
  sess.sources.add(src)
  src.onended = () => sess.sources.delete(src)
}

/** Barge-in or interruption: drop everything queued. */
function clearPlayback(sess: Session) {
  sess.gen++
  for (const src of sess.sources) { try { src.stop() } catch { /* already ended */ } }
  sess.sources.clear()
  sess.next = 0
}

export async function connect() {
  if (s) return
  set({ status: 'connecting', error: null, you: '', agent: '' })
  let stream: MediaStream | null = null, micCtx: AudioContext | null = null, outCtx: AudioContext | null = null
  try {
    // echoCancellation matters: the agent's own voice must not trigger barge-in
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    micCtx = new AudioContext({ sampleRate: IN_RATE })
    outCtx = new AudioContext({ sampleRate: OUT_RATE })
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
    await micCtx.audioWorklet.addModule(url)
    URL.revokeObjectURL(url)
    const analyser = outCtx.createAnalyser()
    analyser.fftSize = 256
    analyser.connect(outCtx.destination)

    await api('/api/catalog') // asks for the passcode if the backend wants one: a socket cannot show why it was refused
    const ws = new WebSocket(wsUrl(`/voice?serial=${encodeURIComponent(getService().serial)}&key=${encodeURIComponent(demoKey())}`))
    ws.binaryType = 'arraybuffer'
    const sess: Session = { ws, stream, micCtx, outCtx, analyser, sources: new Set(), next: 0, gen: 0 }
    s = sess

    const cap = new AudioWorkletNode(micCtx, 'cap')
    cap.port.onmessage = (e) => { if (ws.readyState === WebSocket.OPEN) ws.send(e.data) }
    micCtx.createMediaStreamSource(stream).connect(cap)

    // tell the agent what is on screen (selection, highlights, exploded) so "this part" means the one clicked
    let lastView = ''
    const sendView = () => {
      if (ws.readyState !== WebSocket.OPEN) return
      const st = getState(), view = { selected: st.selected, highlighted: Object.keys(st.mode).filter(k => st.mode[k] === 'hl'), exploded: st.exploded }
      const j = JSON.stringify(view)
      if (j !== lastView) { lastView = j; ws.send(JSON.stringify({ type: 'view', view })) }
    }
    const unsub = subscribe(sendView)
    ws.addEventListener('open', sendView)
    ws.addEventListener('close', unsub)

    ws.onmessage = async (ev) => {
      if (typeof ev.data !== 'string') { play(sess, ev.data); return }
      const m = JSON.parse(ev.data)
      switch (m.type) {
        case 'ready': setSessionStart(Date.now()); set({ status: 'listening', micOn: true }); break
        case 'state': set({ status: m.state, ...(m.state === 'thinking' ? { agent: '' } : {}) }); break
        case 'you': set({ you: m.text }); break
        case 'agent': set({ agent: m.text }); break
        case 'clear': clearPlayback(sess); break
        case 'turn_done': { // wait for queued speech to finish playing before showing "listening"
          const gen = sess.gen, wait = Math.max(0, sess.next - sess.outCtx.currentTime) * 1000
          setTimeout(() => { if (s === sess && sess.gen === gen && state.status === 'speaking') set({ status: 'listening' }) }, wait)
          break
        }
        case 'command': {
          let result: string
          try { result = String(await (serviceCommand(m.cmd) ?? viewerCommand(m.cmd as Command))) } catch (e) { result = `viewer error: ${e}` }
          ws.send(JSON.stringify({ type: 'result', id: m.id, result }))
          break
        }
        case 'error': set({ status: 'error', error: m.message }); break
      }
    }
    ws.onclose = () => {
      if (s === sess) cleanup()
    }
    ws.onerror = () => set({ status: 'error', error: 'voice connection failed' })
  } catch (e) {
    stream?.getTracks().forEach(t => t.stop())
    void micCtx?.close(); void outCtx?.close()
    s = null
    set({ status: 'error', error: e instanceof Error ? e.message : String(e) })
  }
}

function cleanup() {
  const sess = s
  if (!sess) return
  s = null
  clearPlayback(sess)
  sess.stream.getTracks().forEach(t => t.stop())
  void sess.micCtx.close(); void sess.outCtx.close()
  setSessionStart(null)
  set(state.status === 'error' ? {} : { status: 'off' }) // keep the error visible
}

export async function disconnect() {
  s?.ws.close()
  cleanup()
}

export async function toggleMic() {
  if (!s) return
  const on = !state.micOn
  s.stream.getAudioTracks().forEach(t => { t.enabled = on }) // a disabled track sends silence, so the server link stays alive
  set({ micOn: on })
}
