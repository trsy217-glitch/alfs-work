// 알프스 워크 저장소
// Firebase 모드 (Firestore)
//   members/{uid}           팀원 { name, email, role, joinedAt, tgChatId?, tgCode? }
//   invites/{email}         미리 등록한 사람 { name, role, by }
//   leads/{id}              고객 카드 (예비샵 → 파트너샵). 역할별 담당 tmId·salesId·managerId, 일정, 미팅 횟수, 계약, partner{}, prep{}
//   leads/{id}/logs/{id}    통화·미팅·계약·메모·주문 기록 (고객별 대화창)
//   activity/{id}           모든 기록의 사본 (팀 소식·주간 리포트·대시보드용)
//   events/{id}             고객 카드 밖 일정 (행사·세미나·기타)
//   expenses/{id}           비용 { uid, date, month, amount, category, pay, memo, status, hasReceipt, via }
//   drives/{id}             차량운행일지 { uid, date, month, car, from, to, purpose, client, startKm, endKm, km, memo }
//   receipts/{id}           영수증 사진 { img } (작게 줄인 JPEG)
//   stock/{id}              미네랄 입고·출고 { kind:in|out, date, month, item, qty, unitPrice, amount, party, leadId, paid, by, memo } (shared/stock.js)
//   minutes/{id}            팀회의 기록 { date, title(안건), agenda[], body, attendees[], reads{uid:at}, notes[{id,by,at,kind:edit|feedback,text}], createdBy, createdAt, updatedAt, updatedBy }
//   ledger/{id}             미네랄이 아닌 매출·매입 { kind:sale|purchase, date, month, item, amount, party, paid, by, memo } (대표만)
//   contents/{id}           마케팅 글 { channel, title, body, date, status, by, byAgent }
//   agentRuns/{id}          에이전트가 한 일 (서버만 씀)
//   yt/{id}                 유튜브 스튜디오 보관함 { kind: analysis|plan|channel|omni, title, by, at, data }
//   settings/main           { approvalLimit, briefingTime, agents:{k:{on}} }
//   journals/{uid_날짜}      업무일지 (shared/journal.js) — 본인·대표만 읽음
//   secReports/{uid_날짜_종류} 개인비서·대표비서 보고 (서버가 씀) — 본인·대표만 읽음
//   trends/{날짜}            트렌드 데일리 (서버가 씀) · sns/{날짜}  인스타·유튜브 계정 지표 (서버가 씀)
//   jobs/{id}               업무 배정 (shared/jobs.js) — 사무실에서 팀원·AI 비서팀에게 맡김
//   brain/{id} · customerBrain/{leadId} · system/brain   알파 Brain (서버만 씀, 팀원은 읽기)
// 체험 모드(Firebase 값이 없을 때): 이 브라우저 localStorage 에만 저장, 빈 상태로 시작
import {
  collection, doc, getDoc, getFirestore, onSnapshot, orderBy, query, limit, setDoc, updateDoc, deleteDoc, writeBatch, increment, deleteField, where,
} from 'firebase/firestore'
import { app, auth, isDemoMode } from './firebase.js'
import { ls } from './safeStorage.js'
import { DEFAULT_APPROVAL_LIMIT } from '../shared/constants.js'
import { activityRow } from '../shared/report.js'
import { routeJob } from '../shared/jobs.js'

const db = app ? getFirestore(app) : null
const iso = () => new Date().toISOString()
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
export const demo = isDemoMode

// ── 체험 모드 저장소 ──
const KEY = 'alfs_work_demo_v2'
const listeners = new Set()
const seed = () => ({ leads: {}, logs: {}, members: {}, invites: {}, activity: [], events: {}, expenses: {}, drives: {}, stock: {}, ledger: {}, minutes: {}, yt: {}, receipts: {}, contents: {}, agentRuns: [], settings: {}, jobs: {}, customerBrain: {}, brainStats: null, journals: {}, secReports: {}, trends: {}, sns: {} })
const load = () => ({ ...seed(), ...(ls.get(KEY) || {}) })
const save = (s) => { ls.set(KEY, s); listeners.forEach((f) => f()) }
const sub = (f) => { listeners.add(f); f(); return () => listeners.delete(f) }
const DELETE = '__delete__'
function applyPatch(obj, patch) {
  for (const [k, v] of Object.entries(patch)) {
    const parts = k.split('.'); let o = obj
    for (const p of parts.slice(0, -1)) o = (o[p] ||= {})
    const last = parts[parts.length - 1]
    if (v === DELETE) delete o[last]; else o[last] = v
  }
}
const del = () => (demo ? DELETE : deleteField())
const snap = (q, cb, onErr) => onSnapshot(q, (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => { console.warn(e); onErr ? onErr(e) : cb([]) })

// ── 팀원 ──
export function watchMyMember(user, cb) {
  if (demo) return sub(() => { const s = load(); if (!s.members[user.id]) { s.members[user.id] = { name: user.name || '나', role: 'admin', email: user.email || '', joinedAt: iso() }; ls.set(KEY, s) } cb({ id: user.id, ...s.members[user.id] }) })
  return onSnapshot(doc(db, 'members', user.id), (d) => cb(d.exists() ? { id: d.id, ...d.data() } : null), () => cb(null))
}
export function watchMembers(cb) {
  if (demo) return sub(() => cb(Object.entries(load().members).map(([id, v]) => ({ id, ...v }))))
  return snap(collection(db, 'members'), cb)
}
export async function requestJoin(user, name, role = 'pending') {
  const body = { name: name.trim().slice(0, 20), email: user.email || '', role, joinedAt: iso() }
  if (demo) { const s = load(); s.members[user.id] = body; save(s); return }
  await setDoc(doc(db, 'members', user.id), body)
}
const emailKey = (e) => String(e || '').trim().toLowerCase()
export function watchInvites(cb) {
  if (demo) return sub(() => cb(Object.entries(load().invites).map(([email, v]) => ({ email, ...v }))))
  return onSnapshot(collection(db, 'invites'), (q) => cb(q.docs.map((d) => ({ email: d.id, ...d.data() }))), () => cb([]))
}
export async function addInvite(by, { email, name, role, title = '', freelance = false }) {
  const body = { name: name.trim().slice(0, 20), role, title: String(title).trim().slice(0, 20), freelance: !!freelance, by, at: iso() }
  if (demo) { const s = load(); s.invites[emailKey(email)] = body; save(s); return }
  await setDoc(doc(db, 'invites', emailKey(email)), body)
}
export async function removeInvite(email) {
  if (demo) { const s = load(); delete s.invites[emailKey(email)]; save(s); return }
  await deleteDoc(doc(db, 'invites', emailKey(email)))
}
export async function claimInvite(user) {
  const key = emailKey(user.email)
  if (!key) return false
  if (demo) {
    const s = load(); const inv = s.invites[key]; if (!inv) return false
    s.members[user.id] = { name: inv.name || user.name || '팀원', email: user.email, role: inv.role, title: inv.title || '', freelance: !!inv.freelance, joinedAt: iso() }; delete s.invites[key]; save(s); return true
  }
  const ref = doc(db, 'invites', key)
  const inv = await getDoc(ref).catch(() => null)
  if (!inv?.exists()) return false
  const v = inv.data()
  await setDoc(doc(db, 'members', user.id), { name: v.name || user.name || '팀원', email: user.email, role: v.role, title: v.title || '', freelance: !!v.freelance, joinedAt: iso() })
  await deleteDoc(ref).catch(() => {})
  return true
}
export async function setMember(uid, patch) {
  if (demo) { const s = load(); s.members[uid] = { ...s.members[uid], ...patch }; save(s); return }
  await updateDoc(doc(db, 'members', uid), patch)
}
export async function removeMember(uid) {
  if (demo) { const s = load(); delete s.members[uid]; save(s); return }
  await deleteDoc(doc(db, 'members', uid))
}

// ── 고객 ──
export function watchLeads(cb, onError) {
  if (demo) return sub(() => cb(Object.values(load().leads)))
  return snap(query(collection(db, 'leads'), orderBy('updatedAt', 'desc'), limit(1500)), cb, onError)
}
export function watchLogs(leadId, cb) {
  if (demo) return sub(() => cb([...(load().logs[leadId] || [])].sort((a, b) => a.at.localeCompare(b.at))))
  return snap(query(collection(db, 'leads', leadId, 'logs'), orderBy('at', 'asc'), limit(500)), cb)
}
export function watchActivity(cb, n = 300) {
  if (demo) return sub(() => cb([...load().activity].sort((a, b) => b.at.localeCompare(a.at)).slice(0, n)))
  return snap(query(collection(db, 'activity'), orderBy('at', 'desc'), limit(n)), cb)
}
const actRow = activityRow

/** 한 주 기록 (리포트 화면) — 최근 300건 목록과 따로, 그 주 것을 모두 가져옴 */
export async function loadActivityRange(startIso, endIso) {
  if (demo) return load().activity.filter((a) => a.at >= startIso && a.at < endIso)
  const { getDocs } = await import('firebase/firestore')
  const s = await getDocs(query(collection(db, 'activity'), where('at', '>=', startIso), where('at', '<', endIso), orderBy('at', 'asc'), limit(3000)))
  return s.docs.map((d) => ({ id: d.id, ...d.data() }))
}

export async function createLead(user, data) {
  const id = newId()
  const lead = {
    ...data, stage: data.stage || 'new', tmId: data.tmId ?? user.id, salesId: data.salesId || null, managerId: data.managerId || null, createdBy: user.id,
    meetings: 0, calls: 0, manages: 0, nextCall: null, nextManage: null, appt: null, apptAck: false, contract: null, checks: {},
    createdAt: iso(), updatedAt: iso(), lastText: data.memo || '고객 등록', lastBy: user.id,
  }
  delete lead.memo
  const log = { type: 'create', by: user.id, at: iso(), text: data.memo || '' }
  if (demo) { const s = load(); s.leads[id] = { id, ...lead }; s.logs[id] = [{ id: newId(), ...log }]; s.activity.push({ id: newId(), ...actRow({ id, ...lead }, log) }); save(s); return id }
  const b = writeBatch(db)
  b.set(doc(db, 'leads', id), lead)
  b.set(doc(collection(db, 'leads', id, 'logs')), log)
  b.set(doc(collection(db, 'activity')), actRow({ id, ...lead }, log))
  await b.commit()
  return id
}

/** 명단 한꺼번에 등록 (엑셀 올리기) — 한 번에 150곳씩 묶어 씀. 돌려주는 값: 등록한 수 */
export async function createLeads(user, rows) {
  const make = (data) => {
    const lead = {
      ...data, stage: 'new', tmId: data.tmId ?? user.id, salesId: null, managerId: null, createdBy: user.id,
      meetings: 0, calls: 0, manages: 0, nextCall: null, nextManage: null, appt: null, apptAck: false, contract: null, checks: {},
      createdAt: iso(), updatedAt: iso(), lastText: '명단 올리기', lastBy: user.id,
    }
    delete lead.memo
    return { lead, log: { type: 'create', by: user.id, at: iso(), text: data.memo || '' } }
  }
  if (demo) { const s = load(); for (const r of rows) { const id = newId(); const { lead, log } = make(r); s.leads[id] = { id, ...lead }; s.logs[id] = [{ id: newId(), ...log }]; s.activity.push({ id: newId(), ...actRow({ id, ...lead }, log) }) } save(s); return rows.length }
  for (let i = 0; i < rows.length; i += 150) {
    const b = writeBatch(db)
    for (const r of rows.slice(i, i + 150)) {
      const id = newId(); const { lead, log } = make(r)
      b.set(doc(db, 'leads', id), lead)
      b.set(doc(collection(db, 'leads', id, 'logs')), log)
      b.set(doc(collection(db, 'activity')), actRow({ id, ...lead }, log))
    }
    await b.commit()
  }
  return rows.length
}

/** 기록 한 건을 남기면서 고객 카드도 함께 바꿈. counters: { calls: 1 } */
export async function act(user, lead, log, patch = {}, counters = {}) {
  const entry = JSON.parse(JSON.stringify({ ...log, by: user.id, at: iso() }))
  const summary = { updatedAt: iso(), lastBy: user.id }
  if (log.text) summary.lastText = log.text.slice(0, 120)
  if (demo) {
    const s = load(); const l = s.leads[lead.id]; if (!l) return
    applyPatch(l, { ...patch, ...summary })
    for (const [k, v] of Object.entries(counters)) l[k] = (l[k] || 0) + v
    ;(s.logs[lead.id] ||= []).push({ id: newId(), ...entry }); s.activity.push({ id: newId(), ...actRow(lead, entry) }); save(s); return
  }
  const b = writeBatch(db)
  const up = { ...patch, ...summary }
  for (const [k, v] of Object.entries(counters)) up[k] = increment(v)
  b.update(doc(db, 'leads', lead.id), up)
  b.set(doc(collection(db, 'leads', lead.id, 'logs')), entry)
  b.set(doc(collection(db, 'activity')), actRow(lead, entry))
  await b.commit()
}
export async function editLead(lead, patch) {
  if (demo) { const s = load(); applyPatch(s.leads[lead.id], { ...patch, updatedAt: iso() }); save(s); return }
  await updateDoc(doc(db, 'leads', lead.id), { ...patch, updatedAt: iso() })
}
export async function deleteLead(lead) {
  if (demo) { const s = load(); delete s.leads[lead.id]; delete s.logs[lead.id]; save(s); return }
  await deleteDoc(doc(db, 'leads', lead.id))
}
/** 기록에 댓글(덧붙임 글) — 기록 본문은 그대로 두고 아래에 이어 붙임. 팀 소식(activity)에도 한 줄 남김 */
export async function addLogComment(user, lead, log, text) {
  const c = { id: newId(), by: user.id, at: iso(), text: text.slice(0, 1000) }
  const comments = [...(log.comments || []), c]
  const row = actRow(lead, { type: 'comment', by: user.id, at: c.at, text: c.text })
  if (demo) {
    const s = load(); const g = (s.logs[lead.id] || []).find((x) => x.id === log.id); if (g) g.comments = comments
    s.activity.push({ id: newId(), ...row }); save(s); return c
  }
  const b = writeBatch(db)
  b.update(doc(db, 'leads', lead.id, 'logs', log.id), { comments })
  b.set(doc(collection(db, 'activity')), row)
  await b.commit()
  return c
}
export async function deleteLogComment(lead, log, commentId) {
  const comments = (log.comments || []).filter((c) => c.id !== commentId)
  if (demo) { const s = load(); const g = (s.logs[lead.id] || []).find((x) => x.id === log.id); if (g) g.comments = comments; save(s); return }
  await updateDoc(doc(db, 'leads', lead.id, 'logs', log.id), { comments })
}
/** 기록 한 건 지우기 (쓴 사람 또는 대표) */
export async function deleteLog(lead, log) {
  if (demo) { const s = load(); s.logs[lead.id] = (s.logs[lead.id] || []).filter((g) => g.id !== log.id); save(s); return }
  await deleteDoc(doc(db, 'leads', lead.id, 'logs', log.id))
}
export async function setCheck(user, lead, key, on, info) {
  const path = `checks.${key}`
  if (on) return act(user, lead, { type: 'check', ...info }, { [path]: { by: user.id, at: iso() } })
  return editLead(lead, { [path]: del() })
}

// ── 일정 (고객 카드 밖) ──
export function watchEvents(cb) {
  if (demo) return sub(() => cb(Object.values(load().events)))
  return snap(query(collection(db, 'events'), orderBy('at', 'desc'), limit(500)), cb)
}
export async function saveEvent(user, ev) {
  const id = ev.id || newId()
  const body = { title: ev.title, at: ev.at, place: ev.place || '', who: ev.who || 'all', note: ev.note || '', createdBy: ev.createdBy || user.id, updatedAt: iso(), done: ev.done || null }
  if (demo) { const s = load(); s.events[id] = { id, ...body }; save(s); return id }
  await setDoc(doc(db, 'events', id), body)
  return id
}
export async function setEventDone(user, ev, on) {
  const done = on ? { by: user.id, at: iso() } : null
  if (demo) { const s = load(); if (s.events[ev.id]) s.events[ev.id].done = done; save(s); return }
  await updateDoc(doc(db, 'events', ev.id), { done })
}
export async function deleteEvent(ev) {
  if (demo) { const s = load(); delete s.events[ev.id]; save(s); return }
  await deleteDoc(doc(db, 'events', ev.id))
}

// ── 비용 ──
/** uid 를 주면 그 사람 것만, null 이면 전체(대표) */
export function watchExpenses(uid, cb, onError) {
  if (demo) return sub(() => cb(Object.values(load().expenses).filter((e) => !uid || e.uid === uid)))
  const q = uid ? query(collection(db, 'expenses'), where('uid', '==', uid), limit(1000)) : query(collection(db, 'expenses'), orderBy('date', 'desc'), limit(2000))
  return snap(q, cb, onError)
}
export async function addExpense(user, item, img, approvalLimit) {
  const id = newId()
  const auto = item.amount < approvalLimit
  const row = { ...item, uid: user.id, status: auto ? 'approved' : 'pending', autoApproved: auto, hasReceipt: !!img, via: 'app', createdAt: iso() }
  if (demo) { const s = load(); s.expenses[id] = { id, ...row }; if (img) s.receipts[id] = img; save(s); return { id, ...row } }
  if (img) await setDoc(doc(db, 'receipts', id), { img, uid: user.id })
  await setDoc(doc(db, 'expenses', id), row)
  return { id, ...row }
}
export async function setExpenseStatus(user, it, status) {
  const patch = { status, decidedBy: user.id, decidedAt: iso() }
  if (demo) { const s = load(); if (s.expenses[it.id]) Object.assign(s.expenses[it.id], patch); save(s); return }
  await updateDoc(doc(db, 'expenses', it.id), patch)
}
export async function removeExpense(it) {
  if (demo) { const s = load(); delete s.expenses[it.id]; delete s.receipts[it.id]; save(s); return }
  await deleteDoc(doc(db, 'expenses', it.id))
  if (it.hasReceipt) await deleteDoc(doc(db, 'receipts', it.id)).catch(() => {})
}
// ── 미네랄 재고 (입고·출고) · 매출·매입 장부 ──
function bookApi(col) {
  return {
    watch(cb) {
      if (demo) return sub(() => cb(Object.values(load()[col] || {})))
      return snap(query(collection(db, col), orderBy('date', 'desc'), limit(3000)), cb)
    },
    async add(user, item) {
      const id = newId()
      const row = { ...item, createdBy: user.id, createdAt: iso() }
      if (demo) { const s = load(); (s[col] ||= {})[id] = { id, ...row }; save(s); return { id, ...row } }
      await setDoc(doc(db, col, id), row)
      return { id, ...row }
    },
    async update(it, patch) {
      if (demo) { const s = load(); if (s[col]?.[it.id]) Object.assign(s[col][it.id], patch); save(s); return }
      await updateDoc(doc(db, col, it.id), patch)
    },
    async remove(it) {
      if (demo) { const s = load(); delete s[col]?.[it.id]; save(s); return }
      await deleteDoc(doc(db, col, it.id))
    },
  }
}
export const stockApi = bookApi('stock')

// ── 팀회의 기록 ──
export const minutesApi = {
  watch(cb) {
    if (demo) return sub(() => cb(Object.values(load().minutes || {})))
    return snap(query(collection(db, 'minutes'), orderBy('date', 'desc'), limit(300)), cb)
  },
  async add(user, item) {
    const id = newId()
    const row = { ...item, reads: { [user.id]: iso() }, notes: [], createdBy: user.id, createdAt: iso(), updatedAt: iso(), updatedBy: user.id }
    if (demo) { const s = load(); (s.minutes ||= {})[id] = { id, ...row }; save(s); return { id, ...row } }
    await setDoc(doc(db, 'minutes', id), row)
    return { id, ...row }
  },
  /** 회의 내용 고치기 — 고친 내역은 '수정·피드백'에 자동으로 남음 */
  async edit(user, it, patch, summary) {
    const note = { id: newId(), by: user.id, at: iso(), kind: 'edit', text: summary.slice(0, 200) }
    const next = { ...patch, updatedAt: iso(), updatedBy: user.id, notes: [...(it.notes || []), note] }
    if (demo) { const s = load(); Object.assign(s.minutes[it.id], next); save(s); return }
    await updateDoc(doc(db, 'minutes', it.id), next)
  },
  async read(user, it) {
    if (demo) { const s = load(); (s.minutes[it.id].reads ||= {})[user.id] = iso(); save(s); return }
    await updateDoc(doc(db, 'minutes', it.id), { [`reads.${user.id}`]: iso() })
  },
  async feedback(user, it, text) {
    const note = { id: newId(), by: user.id, at: iso(), kind: 'feedback', text: text.slice(0, 500) }
    if (demo) { const s = load(); (s.minutes[it.id].notes ||= []).push(note); save(s); return }
    await updateDoc(doc(db, 'minutes', it.id), { notes: [...(it.notes || []), note] })
  },
  async remove(it) {
    if (demo) { const s = load(); delete s.minutes[it.id]; save(s); return }
    await deleteDoc(doc(db, 'minutes', it.id))
  },
}
export const ledgerApi = bookApi('ledger')

// ── 차량운행일지 ──
/** uid 를 주면 그 사람 것만, null 이면 전체(대표) */
export function watchDrives(uid, cb) {
  if (demo) return sub(() => cb(Object.values(load().drives || {}).filter((d) => !uid || d.uid === uid)))
  const q = uid ? query(collection(db, 'drives'), where('uid', '==', uid), limit(1000)) : query(collection(db, 'drives'), orderBy('date', 'desc'), limit(2000))
  return snap(q, cb)
}
export async function addDrive(user, item) {
  const id = newId()
  const row = { ...item, uid: user.id, createdAt: iso() }
  if (demo) { const s = load(); (s.drives ||= {})[id] = { id, ...row }; save(s); return { id, ...row } }
  await setDoc(doc(db, 'drives', id), row)
  return { id, ...row }
}
export async function removeDrive(d) {
  if (demo) { const s = load(); delete (s.drives || {})[d.id]; save(s); return }
  await deleteDoc(doc(db, 'drives', d.id))
}

export async function getReceipt(it) {
  if (demo) return load().receipts[it.id] || null
  const s = await getDoc(doc(db, 'receipts', it.id))
  return s.exists() ? s.data().img : null
}

// ── 마케팅 콘텐츠 ──
export function watchContents(cb) {
  if (demo) return sub(() => cb(Object.values(load().contents)))
  return snap(query(collection(db, 'contents'), orderBy('date', 'desc'), limit(300)), cb)
}
export async function saveContent(user, c) {
  const id = c.id || newId()
  const body = { channel: c.channel, title: c.title, body: c.body, date: c.date, status: c.status || 'draft', by: c.by || user.id, byAgent: !!c.byAgent, updatedAt: iso(), ...(c.url ? { url: c.url } : {}) }
  if (demo) { const s = load(); s.contents[id] = { id, ...body }; save(s); return id }
  await setDoc(doc(db, 'contents', id), body)
  return id
}
export async function deleteContent(c) {
  if (demo) { const s = load(); delete s.contents[c.id]; save(s); return }
  await deleteDoc(doc(db, 'contents', c.id))
}

// ── 에이전트 기록·설정 ──
export function watchAgentRuns(cb, n = 60) {
  if (demo) return sub(() => cb([...load().agentRuns].sort((a, b) => b.at.localeCompare(a.at)).slice(0, n)))
  return snap(query(collection(db, 'agentRuns'), orderBy('at', 'desc'), limit(n)), cb)
}
export function watchSettings(cb) {
  const fill = (v = {}) => ({ approvalLimit: DEFAULT_APPROVAL_LIMIT, briefingTime: '08:30', eveningTime: '17:00', briefDays: 'daily', realtime: false, agents: {}, ...v })
  if (demo) return sub(() => cb(fill(load().settings)))
  return onSnapshot(doc(db, 'settings', 'main'), (d) => cb(fill(d.exists() ? d.data() : {})), () => cb(fill()))
}
export async function saveSettings(patch) {
  if (demo) { const s = load(); applyPatch(s.settings, patch); save(s); return }
  // 'agents.scout.on' 처럼 점이 든 키는 경로로 — setDoc 은 점을 글자 그대로 쓰므로 updateDoc 사용 (문서가 없으면 만들고 다시)
  const ref = doc(db, 'settings', 'main')
  if (Object.keys(patch).some((k) => k.includes('.'))) {
    try { await updateDoc(ref, patch); return } catch (e) { if (e?.code !== 'not-found') throw e; await setDoc(ref, {}, { merge: true }); await updateDoc(ref, patch); return }
  }
  await setDoc(ref, patch, { merge: true })
}

// ── 서버(에이전트) 호출 ──
// 체험 모드나 서버 미연결이면 { offline: true } 를 돌려줍니다 → 화면이 알아서 안내
// ── 유튜브 스튜디오 ──
export function watchYt(cb) {
  if (demo) return sub(() => cb(Object.values(load().yt || {}).sort((a, b) => b.at.localeCompare(a.at))))
  return snap(query(collection(db, 'yt'), orderBy('at', 'desc'), limit(200)), cb)
}
export async function saveYt(user, kind, title, data, id) {
  const key = id || newId()
  const row = { kind, title: String(title || '').slice(0, 120), by: user.id, at: iso(), data: JSON.parse(JSON.stringify(data)) }
  if (demo) { const s = load(); (s.yt ||= {})[key] = { id: key, ...row }; save(s); return key }
  await setDoc(doc(db, 'yt', key), row)
  return key
}
export async function deleteYt(item) {
  if (demo) { const s = load(); delete (s.yt || {})[item.id]; save(s); return }
  await deleteDoc(doc(db, 'yt', item.id))
}
export async function callYt(action, payload = {}) {
  if (demo) return { offline: true, reason: '체험 모드에서는 AI가 돌지 않아요. 실제 주소(work.alfs.kr)에서 써 주세요.' }
  try {
    const token = await auth.currentUser?.getIdToken()
    const r = await fetch('/api/youtube', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ action, ...payload }) })
    const j = await r.json().catch(() => ({}))
    if (r.status === 501) return { offline: true, reason: j.error || '서버 설정이 아직 끝나지 않았어요.' }
    if (!r.ok) return { error: j.error || (r.status === 504 ? '시간이 너무 오래 걸렸어요. 더 짧은 영상이나 적은 씬으로 다시 해 보세요.' : 'AI가 답하지 못했어요. 다시 눌러 주세요.') }
    return j
  } catch { return { error: '네트워크가 불안정해요. 다시 눌러 주세요.' } }
}

export async function callAgent(action, payload = {}) {
  if (demo) return { offline: true, reason: '체험 모드에서는 AI 에이전트가 돌지 않아요. Firebase와 서버 설정 후 동작합니다.' }
  try {
    const token = await auth.currentUser?.getIdToken()
    const r = await fetch('/api/app', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ action, ...payload }) })
    const j = await r.json().catch(() => ({}))
    if (r.status === 501) return { offline: true, reason: j.error || '서버 설정이 아직 끝나지 않았어요.' }
    if (!r.ok) return { error: j.error || '에이전트가 응답하지 않았어요. 잠시 후 다시 눌러 주세요.' }
    return j
  } catch { return { error: '네트워크가 불안정해요. 다시 눌러 주세요.' } }
}
// 영수증 읽기는 로그인 토큰과 함께 /api/app 으로
export const readReceipt = (image) => callAgent('receipt', { image })

// ── 이전 '일괄 정산 앱' 데이터 가져오기 (대표, 한 번만) ──
// 같은 Firebase 프로젝트의 claims/{uid}/items → expenses 로 복사합니다. 이미 옮긴 건은 건너뜁니다.
export async function importOldExpenses() {
  if (demo) return { moved: 0, skipped: 0 }
  const { getDocs } = await import('firebase/firestore')
  const people = await getDocs(collection(db, 'claims'))
  let moved = 0, skipped = 0
  for (const p of people.docs) {
    const items = await getDocs(collection(db, 'claims', p.id, 'items'))
    for (const it of items.docs) {
      const ref = doc(db, 'expenses', it.id)
      if ((await getDoc(ref)).exists()) { skipped++; continue }
      const v = it.data()
      if (v.hasReceipt) {
        const r = await getDoc(doc(db, 'claims', p.id, 'receipts', it.id)).catch(() => null)
        if (r?.exists()) await setDoc(doc(db, 'receipts', it.id), { img: r.data().img, uid: p.id })
      }
      await setDoc(ref, { ...v, uid: p.id, via: v.via || 'old-app' })
      moved++
    }
  }
  return { moved, skipped }
}

// ── 업무 배정 (사무실) ──
export const jobsApi = {
  watch(cb) {
    if (demo) return sub(() => cb(Object.values(load().jobs || {}).sort((a, b) => b.at.localeCompare(a.at))))
    return snap(query(collection(db, 'jobs'), orderBy('at', 'desc'), limit(200)), cb)
  },
  async create(user, row) {
    const id = newId()
    const body = { title: String(row.title).trim().slice(0, 120), detail: String(row.detail || '').trim().slice(0, 1000), to: row.to, leadId: row.leadId || null, leadName: row.leadName || '', due: row.due || '', by: user.id, at: iso(), status: 'todo' }
    if (demo) {
      const s = load(); (s.jobs ||= {})[id] = { id, ...body }; save(s)
      if (String(row.to).startsWith('ai:')) demoRunJob(id)
      return { id, ...body }
    }
    await setDoc(doc(db, 'jobs', id), body)
    return { id, ...body }
  },
  async update(user, j, patch) {
    const next = { ...patch, updatedAt: iso(), updatedBy: user.id }
    if (demo) { const s = load(); Object.assign(s.jobs[j.id], next); save(s); return }
    await updateDoc(doc(db, 'jobs', j.id), next)
  },
  async remove(j) {
    if (demo) { const s = load(); delete s.jobs[j.id]; save(s); return }
    await deleteDoc(doc(db, 'jobs', j.id))
  },
}
// 체험 모드: AI 가 모였다가 → 자리로 가서 일하고 → 검토 대기로 (실제 결과는 서버 연결 후)
function demoRunJob(id) {
  const step = (ms, f) => setTimeout(() => { const s = load(); const j = s.jobs?.[id]; if (!j) return; f(j); save(s) }, ms)
  step(3500, (j) => { j.status = 'doing'; j.agent = j.to === 'ai:auto' ? routeJob(`${j.title} ${j.detail}`) : j.to.slice(3); j.startedAt = iso() })
  step(11000, (j) => { j.status = 'review'; j.engine = '체험'; j.doneAt = iso(); j.result = `${j.title}\n- 체험 모드라 실제 내용은 만들지 않았어요.\n- Vercel에 서버 설정(FIREBASE_SERVICE_ACCOUNT · AI 키)이 되어 있으면, 쌓인 고객 기록을 근거로 초안을 씁니다.\n확인할 것: 내용 검토 후 '완료'` })
}

// ── 알파 Brain ──
export function watchBrainStats(cb) {
  if (demo) return sub(() => cb(load().brainStats || { chunks: 0, customers: 0, embed: '체험 모드' }))
  return onSnapshot(doc(db, 'system', 'brain'), (d) => cb(d.exists() ? d.data() : { chunks: 0, customers: 0 }), () => cb(null))
}
export function watchCustomerBrain(leadId, cb) {
  if (demo) return sub(() => cb(load().customerBrain?.[leadId] || null))
  return onSnapshot(doc(db, 'customerBrain', leadId), (d) => cb(d.exists() ? d.data() : null), () => cb(null))
}
export const brainAsk = (q, leadId) => callAgent('brainAsk', { q, leadId })
export const brainLearn = (leadId) => callAgent('brainLearn', { leadId })

// ── 업무일지 ──
export const journalApi = {
  /** uid 를 주면 그 사람 것만, null 이면 (대표) 모두 */
  watch(uid, cb, n = 400) {
    if (demo) return sub(() => cb(Object.values(load().journals || {}).filter((j) => !uid || j.uid === uid).sort((a, b) => b.date.localeCompare(a.date))))
    const base = collection(db, 'journals')
    const q = uid ? query(base, where('uid', '==', uid), limit(n)) : query(base, orderBy('date', 'desc'), limit(n))
    return snap(q, (rows) => cb(rows.sort((a, b) => b.date.localeCompare(a.date))))
  },
  async save(user, row) {
    const id = `${user.id}_${row.date}`
    const body = { ...row, uid: user.id, updatedAt: iso() }
    if (demo) { const s = load(); const prev = (s.journals ||= {})[id]; s.journals[id] = { id, at: prev?.at || iso(), ...body }; save(s); return id }
    const ref = doc(db, 'journals', id)
    await setDoc(ref, { ...body, at: body.at || iso() }, { merge: true })
    return id
  },
}

// ── 개인비서·대표비서 보고 ──
export function watchSecReports(uid, cb, n = 30) {
  if (demo) return sub(() => cb(Object.values(load().secReports || {}).filter((r) => !uid || r.uid === uid).sort((a, b) => b.at.localeCompare(a.at)).slice(0, n)))
  const base = collection(db, 'secReports')
  const q = uid ? query(base, where('uid', '==', uid), limit(n)) : query(base, orderBy('at', 'desc'), limit(n))
  return snap(q, (rows) => cb(rows.sort((a, b) => String(b.at).localeCompare(String(a.at)))))
}

// ── 트렌드 데일리 · SNS 지표 ──
export function watchTrends(cb, n = 60) {
  if (demo) return sub(() => cb(Object.values(load().trends || {}).sort((a, b) => b.date.localeCompare(a.date))))
  return snap(query(collection(db, 'trends'), orderBy('date', 'desc'), limit(n)), cb)
}
export function watchSns(cb, n = 60) {
  if (demo) return sub(() => cb(Object.values(load().sns || {}).sort((a, b) => b.date.localeCompare(a.date))))
  return snap(query(collection(db, 'sns'), orderBy('date', 'desc'), limit(n)), cb)
}
