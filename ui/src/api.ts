// Where the backend lives, and the demo passcode it may ask for.
// Empty VITE_API_URL = same origin (local dev, or server.py serving this build).
const BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/$/, '')
const KEY = 'th-demo-key'
let asking: Promise<boolean> | null = null // one prompt even when several requests hit 401 together

export const apiUrl = (path: string) => BASE + path
export const demoKey = () => localStorage.getItem(KEY) ?? ''
export const wsUrl = (path: string) =>
  (BASE ? BASE.replace(/^http/, 'ws') : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`) + path

function askKey() {
  asking ??= Promise.resolve().then(() => {
    const k = window.prompt('Demo passcode')
    if (k) localStorage.setItem(KEY, k)
    return !!k
  }).finally(() => { asking = null })
  return asking
}

/** fetch against the backend; on 401 asks for the passcode once and retries. */
export async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const go = () => fetch(BASE + path, { ...init, headers: { ...init.headers, 'X-Demo-Key': demoKey() } })
  const r = await go()
  return r.status === 401 && (await askKey()) ? go() : r
}
