// three.js motor scene + the viewer command API the agent calls over RPC.
// React reads state through subscribe()/getState(); balloons and hover tips are plain DOM for 60fps.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

export type Mode = 'normal' | 'hl' | 'ghost'
export type Step = { number: number; total: number; title: string; parts: string[]; text: string }
export type ViewState = {
  exploded: boolean
  mode: Record<string, Mode>
  selected: string | null
  step: Step | null
  lastAction: { text: string; at: number } | null
}
export type Command =
  | { action: 'rotate'; direction: 'left' | 'right' | 'up' | 'down'; degrees?: number }
  | { action: 'zoom'; direction: 'in' | 'out' }
  | { action: 'focus'; part: string }
  | { action: 'highlight' | 'isolate'; parts: string[] }
  | { action: 'show_all' | 'reset' }
  | { action: 'explode'; on: boolean }
  | ({ action: 'step' } & Step)

// ---------- geometry helpers (motor axis = X, drive end = +X) ----------
const mat = (color: number, metal = 0.3, rough = 0.5) => new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough })
const alongX = (m: THREE.Mesh) => { m.rotation.z = -Math.PI / 2; return m }
function cyl(r: number, len: number, material: THREE.Material, x = 0, seg = 48) {
  const m = alongX(new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), material)); m.position.x = x; return m
}
function tube(outer: number, inner: number, len: number, material: THREE.Material, x = 0, seg = 64) {
  const h = len / 2
  const pts = [[inner, -h], [outer, -h], [outer, h], [inner, h], [inner, -h]].map(([a, b]) => new THREE.Vector2(a, b))
  const m = alongX(new THREE.Mesh(new THREE.LatheGeometry(pts, seg), material)); m.position.x = x; return m
}
function box(w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); m.position.set(x, y, z); return m
}
function bearing(x: number) {
  const steel = mat(0xe5e7eb, 0.9, 0.25), g = new THREE.Group()
  g.add(tube(0.30, 0.25, 0.16, steel, x), tube(0.18, 0.13, 0.16, steel, x))
  const balls = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.035, 12, 48), mat(0xb0b7c0, 0.9, 0.2))
  balls.rotation.y = Math.PI / 2; balls.position.x = x; g.add(balls)
  return g
}
const PAINT = 0x4d6f96, PAINT_DARK = 0x40607f // muted RAL 5014-ish pigeon blue, reads well on paper
function endShield(sign: number) {
  const m = mat(PAINT_DARK, 0.35, 0.45), g = new THREE.Group()
  g.add(tube(1.15, 0.30, 0.12, m, sign * 1.31), tube(0.42, 0.30, 0.30, m, sign * 1.45))
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, bolt = cyl(0.05, 0.16, mat(0xc0c6cc, 0.9, 0.3), sign * 1.38, 12)
    bolt.position.y = Math.cos(a) * 1.05; bolt.position.z = Math.sin(a) * 1.05; g.add(bolt)
  }
  return g
}

export type Part = { id: string; no: number; name: string; group: string; explode: [number, number, number]; build: () => THREE.Object3D }
// ids must match agent.py and manual.md; no = balloon number on the assembly drawing
export const PARTS: Part[] = [
  { id: 'housing', no: 1, name: 'Housing', group: 'Enclosure', explode: [0, 0, 0], build() {
      const m = mat(PAINT, 0.45, 0.42), g = new THREE.Group()
      g.add(tube(1.15, 0.97, 2.5, m))
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2; if (Math.cos(a) < -0.8) continue // no fins over the feet
        const fin = box(2.3, 0.16, 0.04, m, 0, Math.cos(a) * 1.22, Math.sin(a) * 1.22); fin.rotation.x = -a; g.add(fin)
      }
      return g } },
  { id: 'stator', no: 6, name: 'Stator + windings', group: 'Electrical', explode: [0, 0, -2.6], build() {
      const g = new THREE.Group(), copper = mat(0xc27a3e, 0.85, 0.3)
      g.add(tube(0.95, 0.60, 2.0, mat(0x7b8390, 0.6, 0.4)))
      for (const s of [-1, 1]) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.12, 16, 48), copper); t.rotation.y = Math.PI / 2; t.position.x = s * 1.08; g.add(t) }
      return g } },
  { id: 'rotor', no: 7, name: 'Rotor', group: 'Electrical', explode: [2.6, 0, 0], build() {
      const g = new THREE.Group(), al = mat(0xd4d8dd, 0.7, 0.3)
      g.add(cyl(0.56, 1.9, mat(0x9aa2ab, 0.6, 0.35)), tube(0.57, 0.3, 0.08, al, 0.97), tube(0.57, 0.3, 0.08, al, -0.97))
      return g } },
  { id: 'terminal_box', no: 8, name: 'Terminal box', group: 'Electrical', explode: [0, 1.4, 0], build() {
      const g = new THREE.Group(), m = mat(PAINT_DARK, 0.35, 0.45)
      g.add(box(0.9, 0.5, 0.8, m, 0.2, 1.4, 0), box(0.96, 0.06, 0.86, mat(0x2b507c, 0.35, 0.4), 0.2, 1.68, 0))
      const gland = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.2, 20), mat(0x1c1f24, 0.1, 0.8))
      gland.rotation.x = Math.PI / 2; gland.position.set(0.2, 1.38, 0.5); g.add(gland)
      return g } },
  { id: 'shaft', no: 9, name: 'Shaft', group: 'Rotating', explode: [2.6, 0, 0], build() {
      const g = new THREE.Group()
      g.add(cyl(0.13, 4.9, mat(0xd1d5db, 0.95, 0.2), 0.15, 32), box(0.5, 0.05, 0.07, mat(0x9aa1a8, 0.9, 0.3), 2.3, 0.14, 0))
      return g } },
  { id: 'front_bearing', no: 10, name: 'Front bearing (DE)', group: 'Rotating', explode: [3.2, 0, 0], build: () => bearing(1.38) },
  { id: 'rear_bearing', no: 11, name: 'Rear bearing (NDE)', group: 'Rotating', explode: [-1.4, 0, 0], build: () => bearing(-1.38) },
  { id: 'cooling_fan', no: 12, name: 'Cooling fan', group: 'Rotating', explode: [-2.9, 0, 0], build() {
      const g = new THREE.Group(), m = mat(0x3a4049, 0.2, 0.6)
      g.add(tube(0.3, 0.13, 0.25, m, -1.75))
      for (let i = 0; i < 8; i++) {
        const piv = new THREE.Group(); piv.position.x = -1.75; piv.rotation.x = (i / 8) * Math.PI * 2
        const blade = box(0.22, 0.75, 0.04, m, 0, 0.62, 0); blade.rotation.y = 0.45; piv.add(blade); g.add(piv)
      }
      return g } },
  { id: 'front_end_shield', no: 2, name: 'Front end shield (DE)', group: 'Enclosure', explode: [3.9, 0, 0], build: () => endShield(1) },
  { id: 'rear_end_shield', no: 3, name: 'Rear end shield (NDE)', group: 'Enclosure', explode: [-2.2, 0, 0], build: () => endShield(-1) },
  { id: 'fan_cover', no: 4, name: 'Fan cover', group: 'Enclosure', explode: [-3.5, 0, 0], build() {
      const g = new THREE.Group()
      g.add(tube(1.2, 1.14, 0.7, mat(PAINT, 0.3, 0.45), -1.95))
      const grill = new THREE.Mesh(new THREE.RingGeometry(0.02, 1.2, 28, 6), new THREE.MeshStandardMaterial({ color: 0x5c86b8, wireframe: true }))
      grill.rotation.y = Math.PI / 2; grill.position.x = -2.3; g.add(grill)
      return g } },
  { id: 'mounting_feet', no: 5, name: 'Mounting feet', group: 'Enclosure', explode: [0, -1.0, 0], build() {
      const g = new THREE.Group(), m = mat(0x2b507c, 0.35, 0.5)
      for (const x of [-0.8, 0.8]) g.add(box(0.6, 0.12, 2.5, m, x, -1.34, 0), box(0.5, 0.35, 0.25, m, x, -1.12, 0.62), box(0.5, 0.35, 0.25, m, x, -1.12, -0.62))
      return g } },
]
export const byId: Record<string, Part & { obj: THREE.Object3D; target: THREE.Vector3 }> = {}

// ---------- store ----------
let state: ViewState = { exploded: false, mode: {}, selected: null, step: null, lastAction: null }
const listeners = new Set<() => void>()
export const getState = () => state
export const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
const set = (patch: Partial<ViewState>) => { state = { ...state, ...patch }; listeners.forEach(f => f()) }

// ---------- scene ----------
let camera: THREE.PerspectiveCamera, controls: OrbitControls
let camGoal: { pos: THREE.Vector3; tgt: THREE.Vector3 } | null = null
const HOME_POS = new THREE.Vector3(6.4, 3.3, 7.8), HOME_TGT = new THREE.Vector3(0, -0.1, 0), EXPLODE_TGT = new THREE.Vector3(1.1, -0.3, 0)
const HL = new THREE.Color(0xff6a1a)

export function mount(host: HTMLElement, overlay: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  host.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture
  camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200)
  camera.position.copy(HOME_POS)
  controls = new OrbitControls(camera, renderer.domElement)
  controls.target.copy(HOME_TGT)
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, minDistance: 1.2, maxDistance: 30, maxPolarAngle: Math.PI * 0.49 })
  controls.addEventListener('start', () => { camGoal = null }) // user drag wins over animation
  const sun = new THREE.DirectionalLight(0xffffff, 1.4)
  sun.position.set(4, 10, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 10
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 30 })
  scene.add(sun)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShadowMaterial({ opacity: 0.14 }))
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.42; floor.receiveShadow = true; scene.add(floor)

  for (const p of PARTS) {
    const obj = p.build(); obj.name = p.id
    obj.traverse(o => {
      if ((o as THREE.Mesh).isMesh) { o.castShadow = o.receiveShadow = true; o.userData.part = p.id }
    })
    scene.add(obj); byId[p.id] = { ...p, obj, target: new THREE.Vector3() }
  }

  // balloons: numbered callouts like an assembly drawing (all when exploded, else the selected one)
  const balloons: Record<string, HTMLElement> = {}
  for (const p of PARTS) {
    const b = document.createElement('div')
    b.className = 'balloon'; b.innerHTML = `<span class="num">${p.no}</span><span class="txt">${p.name}</span>`
    overlay.appendChild(b); balloons[p.id] = b
  }
  const tip = document.createElement('div'); tip.className = 'hover-tip'; overlay.appendChild(tip)

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix()
  }
  new ResizeObserver(resize).observe(host); resize()

  // hover + click to select
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2()
  let hovered: string | null = null, downAt: [number, number] | null = null
  const pick = (e: PointerEvent) => {
    const r = renderer.domElement.getBoundingClientRect()
    ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    ray.setFromCamera(ptr, camera)
    const hit = ray.intersectObjects(PARTS.map(p => byId[p.id].obj), true).find(h => state.mode[h.object.userData.part] !== 'ghost')
    return (hit?.object.userData.part as string) ?? null
  }
  renderer.domElement.addEventListener('pointermove', (e) => {
    hovered = pick(e)
    renderer.domElement.style.cursor = hovered ? 'pointer' : 'grab'
    tip.style.opacity = hovered && hovered !== state.selected ? '1' : '0'
    if (hovered) { tip.textContent = `${byId[hovered].no} · ${byId[hovered].name}`; tip.style.transform = `translate(${e.offsetX + 14}px, ${e.offsetY + 14}px)` }
  })
  renderer.domElement.addEventListener('pointerleave', () => { tip.style.opacity = '0' })
  renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY] })
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 5 && hovered) viewerCommand({ action: 'focus', part: hovered })
    downAt = null
  })

  const v = new THREE.Vector3(), bx = new THREE.Box3()
  renderer.setAnimationLoop(() => {
    for (const p of PARTS) byId[p.id].obj.position.lerp(byId[p.id].target, 0.08)
    if (camGoal) {
      camera.position.lerp(camGoal.pos, 0.1); controls.target.lerp(camGoal.tgt, 0.1)
      if (camera.position.distanceTo(camGoal.pos) < 0.01 && controls.target.distanceTo(camGoal.tgt) < 0.01) camGoal = null
    }
    controls.update()
    const w = host.clientWidth, h = host.clientHeight
    for (const p of PARTS) {
      const b = balloons[p.id], show = state.selected === p.id || (state.exploded && state.mode[p.id] !== 'ghost')
      b.classList.toggle('on', show); b.classList.toggle('active', state.selected === p.id || state.mode[p.id] === 'hl')
      if (!show) continue
      bx.setFromObject(byId[p.id].obj); bx.getCenter(v); v.y = bx.max.y + 0.12; v.project(camera)
      b.style.transform = `translate(${(v.x + 1) / 2 * w}px, ${(1 - v.y) / 2 * h}px)`
    }
    renderer.render(scene, camera)
  })
}

// ---------- commands ----------
function applyModes(mode: Record<string, Mode>) {
  for (const p of PARTS) {
    const m0 = mode[p.id] || 'normal'
    byId[p.id].obj.traverse(o => {
      const mesh = o as THREE.Mesh; if (!mesh.isMesh) return
      const m = mesh.material as THREE.MeshStandardMaterial
      m.emissive?.set(m0 === 'hl' ? HL : 0x000000); m.emissiveIntensity = m0 === 'hl' ? 0.5 : 0
      if (m.transparent !== (m0 === 'ghost')) m.needsUpdate = true // shader recompiles on transparency change
      m.transparent = m0 === 'ghost'; m.opacity = m0 === 'ghost' ? 0.07 : 1; m.depthWrite = m0 !== 'ghost'
      mesh.castShadow = m0 !== 'ghost'
    })
  }
}
function setExploded(on: boolean) { for (const p of PARTS) byId[p.id].target.fromArray(on ? p.explode : [0, 0, 0]) }
const flyTo = (pos: THREE.Vector3, tgt = controls.target.clone()) => { camGoal = { pos, tgt } }
const currentView = () => camGoal ?? { pos: camera.position.clone(), tgt: controls.target.clone() }
function frame(ids: string[]) {
  const b = new THREE.Box3()
  for (const id of ids) {
    const p = byId[id], shift = p.target.clone().sub(p.obj.position) // use where the part is heading
    b.union(new THREE.Box3().setFromObject(p.obj).translate(shift))
  }
  const c = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3()).length()
  const exploded = byId.front_end_shield.target.x !== 0
  // exploded parts line up along the shaft, so look from the side; assembled, look from the end the part is on
  const dir = exploded ? new THREE.Vector3(0.15, 0.4, 1).normalize() : HOME_POS.clone().sub(HOME_TGT).normalize()
  if (!exploded && c.x < -0.4) dir.x = -dir.x
  flyTo(c.clone().add(dir.multiplyScalar(Math.max(size * 1.7, 4.5))), c)
}
function checkParts(ids: string[]) {
  const bad = (ids || []).filter(id => !byId[id])
  if (bad.length) throw new Error(`unknown part: ${bad.join(', ')}`)
}

/** Single entry point for agent RPC, buttons, keyboard and clicks. Returns a short confirmation. */
export function viewerCommand(cmd: Command): string {
  const names = (ids: string[]) => ids.map(id => byId[id].name).join(', ')
  let patch: Partial<ViewState> = {}, msg: string
  switch (cmd.action) {
    case 'rotate': {
      const { pos, tgt } = currentView(), s = new THREE.Spherical().setFromVector3(pos.clone().sub(tgt))
      const r = THREE.MathUtils.degToRad(cmd.degrees ?? 45)
      if (cmd.direction === 'left') s.theta -= r; else if (cmd.direction === 'right') s.theta += r
      else if (cmd.direction === 'up') s.phi = Math.max(0.15, s.phi - r); else if (cmd.direction === 'down') s.phi = Math.min(Math.PI * 0.49, s.phi + r)
      else throw new Error('direction must be left, right, up or down')
      flyTo(new THREE.Vector3().setFromSpherical(s).add(tgt), tgt)
      msg = `Rotated ${cmd.direction} ${cmd.degrees ?? 45}°`; break
    }
    case 'zoom': {
      const { pos, tgt } = currentView(), off = pos.clone().sub(tgt)
      off.setLength(THREE.MathUtils.clamp(off.length() * (cmd.direction === 'in' ? 0.65 : 1.5), 1.2, 30))
      flyTo(tgt.clone().add(off), tgt); msg = `Zoomed ${cmd.direction}`; break
    }
    case 'focus':
      checkParts([cmd.part]); patch = { mode: { [cmd.part]: 'hl' }, selected: cmd.part }; frame([cmd.part])
      msg = names([cmd.part]); break
    case 'highlight':
      checkParts(cmd.parts); patch = { mode: Object.fromEntries(cmd.parts.map(id => [id, 'hl'])), selected: cmd.parts[0] }
      msg = `Highlighted ${names(cmd.parts)}`; break
    case 'isolate':
      checkParts(cmd.parts)
      patch = { mode: Object.fromEntries(PARTS.map(p => [p.id, cmd.parts.includes(p.id) ? 'hl' : 'ghost'])), selected: cmd.parts[0] }
      frame(cmd.parts); msg = `Only ${names(cmd.parts)}`; break
    case 'show_all':
      patch = { mode: {} }; msg = 'All parts visible'; break
    case 'explode': {
      setExploded(cmd.on); const { pos, tgt } = currentView(), off = pos.clone().sub(tgt); off.setLength(cmd.on ? 17.5 : 10.2)
      const t = cmd.on ? EXPLODE_TGT.clone() : HOME_TGT.clone() // exploded: centre the drawing between the side panels
      flyTo(off.add(t), t); patch = { exploded: cmd.on }; msg = cmd.on ? 'Exploded view' : 'Assembled'; break
    }
    case 'reset':
      setExploded(false); flyTo(HOME_POS.clone(), HOME_TGT.clone())
      patch = { exploded: false, mode: {}, selected: null, step: null }; msg = 'View reset'; break
    case 'step': {
      checkParts(cmd.parts); const last = cmd.number >= cmd.total
      setExploded(!last)
      patch = { exploded: !last, mode: last ? {} : Object.fromEntries(cmd.parts.map(id => [id, 'hl'])), selected: last ? null : cmd.parts[0], step: cmd }
      if (last) flyTo(HOME_POS.clone(), HOME_TGT.clone()); else frame(cmd.parts)
      msg = `Step ${cmd.number} of ${cmd.total}`; break
    }
    default: throw new Error(`unknown action ${(cmd as { action: string }).action}`)
  }
  const mode = patch.mode ?? state.mode
  applyModes(mode)
  set({ ...patch, lastAction: { text: msg, at: Date.now() } })
  return msg
}

// for console testing without the agent: viewerCommand({action: 'step', ...})
;(window as unknown as { viewerCommand: typeof viewerCommand }).viewerCommand = viewerCommand
