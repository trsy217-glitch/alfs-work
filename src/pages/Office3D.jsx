import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'

/*
  3D 가상 사무실 — 도면(960×640)을 10분의 1로 줄여 3D 로 세웁니다 (1칸 = 10px).
  · 마우스 끌기 = 돌려 보기, 휠·두 손가락 = 확대, 오른쪽 끌기 = 옮기기
  · 방 바닥·문패 누르기 = 그 부서로, 캐릭터 누르기 = 상세
  · 캐릭터는 부모(Office)가 정한 목표 위치로 걸어갑니다
*/
const S = 0.1, OX = 48, OZ = 32
const P = (x, y) => [x * S - OX, y * S - OZ]

export default function Office3D({ rooms, zones, cast, pos, bubbles, states, counts, night, onPick, onGo, onFail }) {
  const box = useRef(null)
  const api = useRef(null)

  // 장면 만들기 (한 번)
  useEffect(() => {
    const el = box.current
    let renderer
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false }) } catch { onFail?.(); return undefined }
    if (!renderer.getContext()) { onFail?.(); return undefined }
    const w0 = el.clientWidth || 800, h0 = el.clientHeight || 520
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(w0, h0)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.outputColorSpace = THREE.SRGBColorSpace
    el.appendChild(renderer.domElement)
    const labels = new CSS2DRenderer()
    labels.setSize(w0, h0)
    labels.domElement.className = 'o3-labels'
    el.appendChild(labels.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#1A2B22')
    scene.fog = new THREE.Fog('#1A2B22', 120, 220)
    const camera = new THREE.PerspectiveCamera(34, w0 / h0, 1, 400)
    camera.position.set(0, 68, 70)
    const controls = new OrbitControls(camera, labels.domElement)
    controls.target.set(0, 0, 1)
    controls.enableDamping = true
    controls.maxPolarAngle = 1.25
    controls.minDistance = 30
    controls.maxDistance = 170
    controls.screenSpacePanning = true
    // 화면 비율에 맞춰 사무실 전체가 들어오게 (휴대폰은 가운데를 크게)
    const fit = () => {
      const hf = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect)
      const half = camera.aspect < 1 ? 36 : 50
      const dist = Math.max(half / Math.tan(hf / 2), 70 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.62)
      const dir = new THREE.Vector3(0, 0.7, 0.72).normalize()
      camera.position.copy(controls.target).addScaledVector(dir, dist)
      controls.update()
    }
    fit()

    // 빛
    const hemi = new THREE.HemisphereLight('#FFF6E8', '#5A4636', 1.1)
    scene.add(hemi)
    const sun = new THREE.DirectionalLight('#FFF1D6', 1.6)
    sun.position.set(-30, 70, 40)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 50, bottom: -50, near: 10, far: 200 })
    scene.add(sun)

    const mats = {}
    const M = (c, o = {}) => (mats[c + JSON.stringify(o)] ||= new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o }))
    const boxM = (w, h, d, c, x, y, z, o) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(c, o)); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m }
    const clickable = []

    // 바닥 (방마다 다른 결: 나무 / 타일)
    const texFor = (r) => {
      const c = document.createElement('canvas'); c.width = 128; c.height = 128
      const g = c.getContext('2d'); g.fillStyle = r.floor; g.fillRect(0, 0, 128, 128)
      g.strokeStyle = 'rgba(80,45,20,.18)'; g.lineWidth = 2
      if (r.tile) { for (let i = 0; i <= 128; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.moveTo(0, i); g.lineTo(128, i); g.stroke() } } else {
        for (let y = 0; y <= 128; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke(); const o = (y / 16) % 2 ? 40 : 90; g.beginPath(); g.moveTo(o, y); g.lineTo(o, y + 16); g.stroke() }
      }
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(r.w / 60, r.h / 60); t.colorSpace = THREE.SRGBColorSpace; return t
    }
    for (const r of rooms) {
      const [x, z] = P(r.x + r.w / 2, r.y + r.h / 2)
      const f = new THREE.Mesh(new THREE.BoxGeometry(r.w * S, 0.4, r.h * S), new THREE.MeshStandardMaterial({ map: texFor(r), roughness: 0.9 }))
      f.position.set(x, -0.2, z); f.receiveShadow = true; f.userData = { tab: r.tab }; scene.add(f); clickable.push(f)
    }
    for (const zn of zones) {
      const [x, z] = P(zn.x + zn.w / 2, zn.y + zn.h / 2)
      const f = new THREE.Mesh(new THREE.BoxGeometry(zn.w * S, 0.06, zn.h * S), new THREE.MeshStandardMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.16 }))
      f.position.set(x, 0.04, z); f.receiveShadow = true; f.userData = { tab: zn.tab }; scene.add(f); clickable.push(f)
      const tag = document.createElement('button'); tag.type = 'button'; tag.className = 'o3-zone'; tag.textContent = zn.n; tag.onclick = () => onGoRef.current(zn.tab)
      const o = new CSS2DObject(tag); const [zx, zz] = P(zn.x + 50, zn.y); o.position.set(zx, 0.3, zz); scene.add(o)
    }

    // 벽: 뒤쪽 바깥벽은 높게(창문), 칸막이는 낮게 — 위에서 안이 보이도록
    const WALL = '#E9DCC6', TRIM = '#6B5240'
    boxM(96, 6, 0.8, WALL, 0, 3, -32.4)
    boxM(96, 0.5, 1, TRIM, 0, 6.2, -32.4)
    const windows = []
    for (let i = 0; i < 18; i++) {
      const x = -45 + i * 5.3
      if (rooms.some((r) => r.y === 0 && x + OX > r.x * S + 1 && x + OX < (r.x + r.w) * S - 1)) {
        const wnd = boxM(4, 3, 0.2, '#F7C9D2', x + 1.5, 3.4, -31.95, { emissive: '#000000' }); windows.push(wnd)
        boxM(4.4, 0.3, 0.3, TRIM, x + 1.5, 1.8, -31.9)
      }
    }
    boxM(0.8, 2.2, 64, WALL, -48.4, 1.1, 0); boxM(0.8, 2.2, 64, WALL, 48.4, 1.1, 0); boxM(97.6, 2.2, 0.8, WALL, 0, 1.1, 32.4)
    const lowWall = (x1, z1, x2, z2, gapAt = null) => {
      const len = Math.hypot(x2 - x1, z2 - z1), horiz = Math.abs(z2 - z1) < 0.01
      const seg = (a, b) => { if (b - a < 0.3) return; if (horiz) boxM(b - a, 1.6, 0.5, WALL, (a + b) / 2, 0.8, z1); else boxM(0.5, 1.6, b - a, WALL, x1, 0.8, (a + b) / 2) }
      const [a0, b0] = horiz ? [Math.min(x1, x2), Math.max(x1, x2)] : [Math.min(z1, z2), Math.max(z1, z2)]
      if (gapAt == null) seg(a0, b0); else { seg(a0, gapAt - 2.4); seg(gapAt + 2.4, b0) }
      return len
    }
    // 위 줄 방 사이, 아래 줄 방 사이 칸막이 + 가운데 복도벽(문 있음)
    for (const r of rooms) {
      if (r.x > 0) { const x = r.x * S - OX; lowWall(x, r.y * S - OZ, x, (r.y + r.h) * S - OZ, (r.y + r.h / 2) * S - OZ) }
    }
    for (const r of rooms.filter((q) => q.y === 0)) lowWall(r.x * S - OX, 26 - OZ, (r.x + r.w) * S - OX, 26 - OZ, (r.x + r.w / 2) * S - OX)

    // 문패 (누르면 그 부서로)
    const signs = {}
    for (const r of rooms) {
      const d = document.createElement('button'); d.type = 'button'; d.className = 'o3-sign'
      d.innerHTML = `<b>${r.n}</b><i></i>`; d.onclick = () => onGoRef.current(r.tab)
      const o = new CSS2DObject(d); const [x, z] = P(r.x + r.w / 2, r.y + 30); o.position.set(x, r.y === 0 ? 5 : 2.6, z); scene.add(o); signs[r.k] = d
    }

    // 가구
    const desk = (x, y, w = 64, mons = 2, c = '#8B5A33') => {
      const [cx, cz] = P(x + w / 2, y + 12)
      boxM(w * S, 0.35, 2.6, c, cx, 1.5, cz)
      boxM(0.25, 1.5, 2.2, '#5A3A22', cx - w * S / 2 + 0.3, 0.75, cz); boxM(0.25, 1.5, 2.2, '#5A3A22', cx + w * S / 2 - 0.3, 0.75, cz)
      for (let i = 0; i < mons; i++) {
        const mx = cx - w * S / 2 + (w * S / mons) * (i + 0.5)
        boxM((w * S / mons) * 0.75, 1.4, 0.15, '#1F2937', mx, 2.5, cz - 0.7)
        boxM((w * S / mons) * 0.65, 1.1, 0.05, '#38BDF8', mx, 2.5, cz - 0.6, { emissive: '#0E7490', emissiveIntensity: 0.9 })
      }
      boxM(1.2, 1, 1.2, '#374151', cx, 0.5, cz + 2.4) // 의자
    }
    const plant = (x, y, s = 1) => {
      const [cx, cz] = P(x, y)
      boxM(1.4 * s, 1.2 * s, 1.4 * s, '#A0522D', cx, 0.6 * s, cz)
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(1.3 * s, 0), M('#2F855A', { flatShading: true })); leaf.position.set(cx, 2 * s, cz); leaf.castShadow = true; scene.add(leaf)
      const leaf2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9 * s, 0), M('#48BB78', { flatShading: true })); leaf2.position.set(cx + 0.4 * s, 2.9 * s, cz - 0.2); leaf2.castShadow = true; scene.add(leaf2)
    }
    const shelf = (x, y, w = 60, bottles = false) => {
      const [cx, cz] = P(x + w / 2, y + 6)
      boxM(w * S, 4, 1.2, bottles ? '#64748B' : '#7A4B2A', cx, 2, cz)
      const cols = ['#E53E3E', '#3182CE', '#D69E2E', '#38A169', '#805AD5']
      for (let r = 0; r < 3; r++) for (let i = 0; i < Math.floor(w * S / 0.7); i++) {
        if (bottles) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.9, 8), M('#E2F3FB', { roughness: 0.2 })); b.position.set(cx - w * S / 2 + 0.4 + i * 0.7, 0.7 + r * 1.3, cz + 0.4); scene.add(b) } else boxM(0.45, 0.95, 0.8, cols[(i + r) % 5], cx - w * S / 2 + 0.4 + i * 0.7, 0.7 + r * 1.3, cz + 0.25)
      }
    }
    const board = (x, y, w = 70, c = '#FFFFFF') => { const [cx, cz] = P(x + w / 2, y); boxM(w * S, 3, 0.2, c, cx, 3.5, cz + 0.2); boxM(w * S * 0.7, 1.6, 0.05, '#93C5FD', cx, 3.6, cz + 0.32, { emissive: '#1D4ED8', emissiveIntensity: 0.2 }) }
    const sofa = (x, y, w = 80, c = '#8B7FC7') => { const [cx, cz] = P(x + w / 2, y + 14); boxM(w * S, 1, 2.6, c, cx, 0.6, cz); boxM(w * S, 1.6, 0.6, c, cx, 1.2, cz - 1.1) }
    const crate = (x, y) => { const [cx, cz] = P(x + 11, y + 9); boxM(2, 1.6, 1.8, '#C9965B', cx, 0.8, cz) }

    // 대표실
    shelf(14, 70, 48); desk(40, 130, 150, 2, '#7B4A2B'); board(140, 52, 70); plant(206, 100)
    // 팀회의실 — 원탁
    { const [cx, cz] = P(365, 150); const t = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 0.5, 40), M('#F3E3C3')); t.position.set(cx, 1.6, cz); t.castShadow = true; t.receiveShadow = true; t.scale.z = 0.55; scene.add(t); boxM(1, 1.6, 1, '#A47E52', cx, 0.8, cz); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; boxM(1.1, 1, 1.1, '#4B5563', cx + Math.cos(a) * 8.6, 0.5, cz + Math.sin(a) * 4.9) } }
    board(258, 52, 80); board(392, 52, 80, '#FEF3C7'); plant(248, 236, 0.9); plant(482, 236, 0.9)
    // 기획부 — 스튜디오
    desk(524, 126, 70, 2, '#5B6B7A'); desk(632, 126, 70, 2, '#5B6B7A'); plant(716, 96, 0.8)
    { const [cx, cz] = P(690, 215); boxM(0.3, 3, 0.3, '#334155', cx, 1.5, cz); boxM(2, 1.2, 1.4, '#111827', cx, 3.4, cz) ; const [lx, lz] = P(534, 215); boxM(4, 2.6, 0.3, '#FDE68A', lx, 1.3, lz, { emissive: '#F59E0B', emissiveIntensity: 0.25 }) }
    // AI 라운지
    desk(796, 118, 100, 3, '#4C1D95'); sofa(770, 190, 66); sofa(866, 190, 66); plant(944, 100, 0.8)
    { const [cx, cz] = P(755, 95); const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.2, 0), M('#A78BFA', { emissive: '#7C3AED', emissiveIntensity: 0.9, flatShading: true })); core.position.set(cx, 3, cz); scene.add(core); api.current = { ...(api.current || {}), core } }
    // 영업부 — 4구역
    for (const [x, y] of [[40, 360], [134, 360], [256, 360], [350, 360], [40, 520], [134, 520], [256, 520], [350, 520]]) desk(x, y, 66, 2)
    plant(444, 300); plant(16, 300); shelf(190, 270, 70)
    { const [cx, cz] = P(320, 290); boxM(4, 2.2, 2, '#E5E7EB', cx, 1.1, cz); const [wx, wz] = P(360, 290); boxM(1.6, 3, 1.6, '#94A3B8', wx, 1.5, wz) }
    // 물류부 — 미네랄 병 선반·박스
    shelf(480, 270, 54, true); shelf(560, 270, 54, true); shelf(640, 270, 54, true)
    for (const [x, y] of [[490, 400], [514, 400], [600, 420], [624, 420], [660, 400], [490, 430]]) crate(x, y)
    { const [cx, cz] = P(502, 401); boxM(2, 1.6, 1.8, '#DDB07A', cx, 2.4, cz) }
    desk(508, 508, 150, 1, '#6B7280')
    // 경영지원
    desk(730, 356, 70, 2, '#7C5A3A'); desk(846, 356, 70, 2, '#7C5A3A'); desk(730, 508, 70, 1, '#7C5A3A'); desk(846, 508, 70, 1, '#7C5A3A')
    board(716, 272, 70); board(862, 272, 70, '#FEF3C7'); shelf(800, 270, 52); plant(944, 620, 0.9); plant(716, 620, 0.9)

    // 캐릭터
    const chars = new Map()
    const make = (c) => {
      const g = new THREE.Group(); g.userData = { cid: c.id }
      const part = (w, h, d, col, x, y, z, o) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(col, o)); m.position.set(x, y, z); m.castShadow = true; m.userData = { cid: c.id }; g.add(m); return m }
      const legL = new THREE.Group(), legR = new THREE.Group(); legL.position.set(-0.3, 1.1, 0); legR.position.set(0.3, 1.1, 0)
      for (const [lg] of [[legL], [legR]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.1, 0.5), M('#1F2937')); m.position.y = -0.55; m.castShadow = true; m.userData = { cid: c.id }; lg.add(m); g.add(lg) }
      let ring = null
      if (c.ai) {
        part(1.5, 1.3, 1, '#CBD5E1', 0, 1.75, 0, { metalness: 0.4, roughness: 0.4 }); part(1.1, 0.6, 0.1, c.color, 0, 1.85, 0.52, { emissive: c.color, emissiveIntensity: 0.6 })
        part(1.3, 1.05, 1.05, '#E2E8F0', 0, 2.95, 0, { metalness: 0.3, roughness: 0.4 }); part(1.05, 0.6, 0.06, '#0F172A', 0, 2.95, 0.53)
        part(0.18, 0.2, 0.05, c.color, -0.25, 2.95, 0.57, { emissive: c.color, emissiveIntensity: 1.4 }); part(0.18, 0.2, 0.05, c.color, 0.25, 2.95, 0.57, { emissive: c.color, emissiveIntensity: 1.4 })
        part(0.08, 0.5, 0.08, '#64748B', 0, 3.7, 0); const tip = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), M(c.color, { emissive: c.color, emissiveIntensity: 1.2 })); tip.position.set(0, 4, 0); g.add(tip)
        ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 24), new THREE.MeshBasicMaterial({ color: '#22C55E', transparent: true, opacity: 0.9, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; g.add(ring)
      } else {
        part(1.4, 1.3, 0.8, c.color, 0, 1.75, 0); part(0.3, 0.3, 0.05, '#F8FAFC', 0, 2.2, 0.42)
        part(0.3, 1.1, 0.35, '#F5C9A0', -0.85, 1.75, 0); part(0.3, 1.1, 0.35, '#F5C9A0', 0.85, 1.75, 0)
        part(1.1, 1.05, 1, '#F5C9A0', 0, 2.95, 0); part(0.14, 0.18, 0.05, '#1F2937', -0.25, 2.95, 0.51); part(0.14, 0.18, 0.05, '#1F2937', 0.25, 2.95, 0.51)
        part(1.2, 0.4, 1.1, c.hair, 0, 3.55, 0); part(1.2, c.long ? 1.4 : 0.8, 0.3, c.hair, 0, c.long ? 2.9 : 3.15, -0.45)
      }
      const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.9, 16), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.22 })); shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.03; g.add(shadow)
      const tag = document.createElement('button'); tag.type = 'button'; tag.className = `o3-tag ${c.ai ? 'ai' : ''}`; tag.innerHTML = `${c.ai ? '<i></i>' : ''}${c.name}`; tag.onclick = () => onPickRef.current(c.id)
      const tagO = new CSS2DObject(tag); tagO.position.set(0, -0.4, 0); tagO.center.set(0.5, 0); g.add(tagO)
      const bub = document.createElement('div'); bub.className = 'o3-bubble'; bub.hidden = true
      const bubO = new CSS2DObject(bub); bubO.position.set(0, 4.8, 0); bubO.center.set(0.5, 1); g.add(bubO)
      const [x, z] = P(c.home[0], c.home[1]); g.position.set(x, 0, z)
      scene.add(g)
      chars.set(c.id, { g, legL, legR, ring, tag, bub, tx: x, tz: z, ai: !!c.ai })
    }
    api.current = { ...(api.current || {}), scene, chars, make, signs, windows, sun, hemi, renderer, camera, controls }

    // 누르기 (끌기와 구분)
    const ray = new THREE.Raycaster(), ptr = new THREE.Vector2()
    let down = null
    const onDown = (e) => { down = [e.clientX, e.clientY] }
    const onUp = (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return
      const r = labels.domElement.getBoundingClientRect()
      ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ptr, camera)
      const meshes = []; chars.forEach((v) => v.g.traverse((o) => o.isMesh && meshes.push(o)))
      const hitC = ray.intersectObjects(meshes, false).find((h) => h.object.userData.cid)
      if (hitC) return onPickRef.current(hitC.object.userData.cid)
      const hitF = ray.intersectObjects(clickable, false)[0]
      if (hitF?.object.userData.tab) onGoRef.current(hitF.object.userData.tab)
    }
    labels.domElement.addEventListener('pointerdown', onDown)
    labels.domElement.addEventListener('pointerup', onUp)

    const ro = new ResizeObserver(() => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; renderer.setSize(w, h); labels.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); if (!fitted) { fit(); fitted = true } })
    let fitted = false
    labels.domElement.addEventListener('pointerdown', () => { fitted = true }, { once: true })
    ro.observe(el)

    // 움직이기
    const clock = new THREE.Clock()
    let raf = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime
      chars.forEach((v) => {
        const dx = v.tx - v.g.position.x, dz = v.tz - v.g.position.z, dist = Math.hypot(dx, dz)
        const moving = dist > 0.08
        if (moving) {
          const step = Math.min(dist, 5.2 * dt)
          v.g.position.x += (dx / dist) * step; v.g.position.z += (dz / dist) * step
          const want = Math.atan2(dx, dz); let d = want - v.g.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); v.g.rotation.y += d * Math.min(1, dt * 10)
        } else { let d = 0 - v.g.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); v.g.rotation.y += d * Math.min(1, dt * 4) }
        const sw = moving ? Math.sin(t * 12) * 0.6 : 0
        v.legL.rotation.x = sw; v.legR.rotation.x = -sw
        v.g.position.y = moving ? Math.abs(Math.sin(t * 12)) * 0.12 : (v.working ? Math.abs(Math.sin(t * 6)) * 0.05 : 0)
        if (v.ring) { v.ring.visible = !!v.working; v.ring.material.opacity = 0.5 + Math.sin(t * 5) * 0.4 }
      })
      if (api.current?.core) { api.current.core.rotation.y += dt * 0.8; api.current.core.position.y = 3 + Math.sin(t * 2) * 0.3 }
      controls.update()
      renderer.render(scene, camera)
      labels.render(scene, camera)
    }
    loop()

    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); controls.dispose()
      labels.domElement.removeEventListener('pointerdown', onDown); labels.domElement.removeEventListener('pointerup', onUp)
      scene.traverse((o) => { o.geometry?.dispose?.(); if (o.material) { o.material.map?.dispose?.(); o.material.dispose?.() } })
      renderer.dispose(); el.innerHTML = ''; api.current = null
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const onPickRef = useRef(onPick); onPickRef.current = onPick
  const onGoRef = useRef(onGo); onGoRef.current = onGo

  // 캐릭터 만들기·목표·말풍선·상태 반영
  useEffect(() => {
    const a = api.current; if (!a?.chars) return
    const ids = new Set(cast.map((c) => c.id))
    a.chars.forEach((v, id) => { if (!ids.has(id)) { a.scene.remove(v.g); a.chars.delete(id) } })
    for (const c of cast) if (!a.chars.has(c.id)) a.make(c)
    for (const c of cast) {
      const v = a.chars.get(c.id); const p = pos[c.id]
      if (p) { const [x, z] = P(p.x, p.y); v.tx = x; v.tz = z }
      const st = states[c.id]
      v.working = st === 'working'
      v.tag.classList.toggle('off', st === 'off'); v.tag.classList.toggle('working', st === 'working')
      const b = bubbles[c.id]?.text
      v.bub.hidden = !b; if (b) v.bub.textContent = b.length > 22 ? `${b.slice(0, 21)}…` : b
    }
  }, [cast, pos, bubbles, states])

  useEffect(() => {
    const a = api.current; if (!a?.signs) return
    for (const [k, d] of Object.entries(a.signs)) { const i = d.querySelector('i'); const n = counts[k] || 0; i.textContent = n ? (n > 99 ? '99+' : n) : ''; i.hidden = !n }
  }, [counts])

  useEffect(() => {
    const a = api.current; if (!a?.sun) return
    a.sun.intensity = night ? 0.35 : 1.6; a.hemi.intensity = night ? 0.45 : 1.1
    a.scene.background.set(night ? '#0B1220' : '#1A2B22')
    a.windows.forEach((w) => { w.material.color.set(night ? '#1E3A8A' : '#F7C9D2'); w.material.emissive.set(night ? '#1E293B' : '#000000') })
  }, [night])

  return <div className="o3" ref={box} aria-label="3D 사무실 — 끌어서 돌려 보기, 휠로 확대" />
}
