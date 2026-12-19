import { addDays } from './time.js'

// 업무일지 — 앱·서버·브리핑이 함께 씀
//   journals/{uid_날짜} { uid, name, date, items:[{ id, sec, text, cat, done, auto, leadId, leadName, sent, at, booked, note }], counts:{cat:n}, issue, tomorrow, at, updatedAt }
//   sec — 기록 칸: lead ① 고객 · work ② 오늘 한 주요업무 · share ③ 공유·특이사항 · next ④ 내일 예정 업무
//   done — 진행중(false) / 완료(true) · at — ① 고객에서 잡은 미팅 일정 (영업부 전달) · note — 참고사항
//   issue · tomorrow 는 ③·④를 줄바꿈으로 이어 붙인 글 (개인비서 브리핑이 읽음, 예전 일지와 호환)
// · 항목마다 고객을 연결할 수 있음 → 고객별로 모아 보고, 직접 쓴 항목은 그 고객 카드(영업부)에 기록으로 보냄(sent)
// · 체크한 항목은 분류(cat)별로 자동 정리되어 저장되고 (counts)
// · 모아보기에서 CSV 로 내려받거나, 구글 시트의 '업무일지_이름' 탭(개인 업무 시트)으로 보냅니다.

export const JCATS = [
  { k: 'sales', n: '영업 (통화·미팅)', dept: '영업부' },
  { k: 'trial', n: '예비샵', dept: '영업부' },
  { k: 'partner', n: '파트너샵 관리', dept: '영업부' },
  { k: 'plan', n: '마케팅·콘텐츠', dept: '기획부' },
  { k: 'logi', n: '재고·출고·택배', dept: '운영관리' },
  { k: 'money', n: '매출·정산·비용', dept: '운영관리' },
  { k: 'meet', n: '회의·교육', dept: '공통' },
  { k: 'etc', n: '행정·기타', dept: '공통' },
]
export const JCAT = Object.fromEntries(JCATS.map((c) => [c.k, c]))

// 일지 4칸 (시트 '구분' 열 · 색)
export const JSECS = [
  { k: 'lead', n: '① 고객', full: '고객 선택', color: '#DBEAFE' },
  { k: 'work', n: '② 주요업무', full: '오늘 한 주요업무', color: '#DCFCE7' },
  { k: 'share', n: '③ 공유·특이', full: '공유 · 특이사항', color: '#FEF3C7' },
  { k: 'next', n: '④ 내일 예정', full: '내일 예정 업무', color: '#EDE9FE' },
]
export const JSEC = Object.fromEntries(JSECS.map((c) => [c.k, c]))
const secOf = (i) => (JSEC[i.sec] ? i.sec : i.leadId ? 'lead' : 'work')
export const newItemId = () => Math.random().toString(36).slice(2, 8)

/** 예전 일지(칸 구분 없음)도 4칸 모양으로: 고객 연결 → ①, 나머지 → ②, 공유·이슈 → ③, 내일 할 일 → ④ */
export function journalItems(j = {}) {
  const items = (j.items || []).map((i, k) => ({ ...i, id: i.id || `i${k}`, sec: secOf(i) }))
  const has = (sec) => items.some((i) => i.sec === sec)
  const lines = (t) => String(t || '').split(/\n+/).map((x) => x.trim()).filter(Boolean)
  if (!has('share')) lines(j.issue).forEach((t, k) => items.push({ id: `s${k}`, sec: 'share', text: t, cat: classify(t), done: false }))
  if (!has('next')) lines(j.tomorrow).forEach((t, k) => items.push({ id: `n${k}`, sec: 'next', text: t, cat: classify(t), done: false }))
  return items
}

// 글자로 분류 고르기 (먼저 맞는 것)
const RULES = [
  ['trial', /예비샵|체험|위탁|7일 ?체크/],
  ['partner', /파트너샵|재발주|재주문|관리 방문|정기 방문/],
  ['logi', /재고|입고|출고|택배|송장|배송|물류|불출/],
  ['money', /정산|영수증|매출|매입|비용|세금|세무|수당|입금|결제/],
  ['plan', /블로그|인스타|유튜브|릴스|콘텐츠|촬영|편집|홍보|SNS|게시|카드뉴스|광고|마케팅|트렌드/i],
  ['meet', /회의|교육|세미나|미팅 준비 회의|주간회의|팀회의|강의/],
  ['sales', /통화|전화|미팅|상담|제안|계약|견적|방문|발굴|TM|콜|고객/],
]
export function classify(text = '') {
  for (const [k, re] of RULES) if (re.test(text)) return k
  return 'etc'
}

// ── ① 고객 오입력 안전장치 (2026-12) ──
// 아직 고객카드가 없는 신규 샵 이름처럼 보이는 글 (예: '찜질카페 숲', '다온찜질카페 /부재')
const SHOP_WORD = /(찜질카페|찜질방|사우나|카페|마사지|필라테스|요가|네일|헤어|미용실|스파|족욕|건강원|한의원|약국|바디샵|피부샵|스튜디오)/
const MEMO_WORD = /(통화|관심|문의|예약|안내|미팅|원장님|말씀|하셨|했음|왔음|드림|보냄|보내|연락|상담|거절|보류|완료|예정)/
export const looksLikeShopName = (text = '') => {
  const t = String(text || '').trim()
  if (!t || t.length > 30 || /\n/.test(t) || /[—·:]/.test(t)) return false
  if (MEMO_WORD.test(t)) return false
  return SHOP_WORD.test(t)
}

/** ① 고객에 적은 내용이 다른 매장명·여러 샵이 섣였을 수 있는지 — 저장 전에 한 번 더 확인 */
export function journalLeadWarnings(items = [], leads = []) {
  const out = []
  for (const it of items) {
    if (it.sec !== 'lead') continue
    const t = String(it.text || '').trim()
    if (!t) continue
    const l = leads.find((x) => x.id === it.leadId)
    if (/\n/.test(t)) { out.push(`여러 줄이 ① 고객 한 칸에 들어 있어요: 「${t.split('\n')[0].trim().slice(0, 20)}…」 — 한 줄에 고객 하나씩, 신규 샵 메모는 ② 주요업무로 나눠 적어 주세요.`); continue }
    if (l && t !== l.name && t.includes(l.name) && t.length > l.name.length + 1) { out.push(`고른 고객 '${l.name}'와 다른 매장명이 섮여 있어요: 「${t.slice(0, 30)}」 — 다른 매장이면 '+ 새 고객 바로 등록'으로 새 고객 카드를 만들거나 ② 주요업무에 적어 주세요.`); continue }
    if (looksLikeShopName(t)) out.push(`「${t.slice(0, 30)}」은(는) 통화 메모보다 매장 이름 같아요. 새 고객이면 '+ 새 고객 바로 등록', 아직 안 만들 단순 TM 콜은 ② 주요업무에 적어 주세요.`)
  }
  return out
}

/** ① 고객 항목을 ② 주요업무(영업 · 완료)로 옮길 때의 값 — 고객 연결을 끊어 다른 고객 카드에 안 붙게 */
export const moveToWork = (it = {}) => ({ sec: 'work', cat: 'sales', done: it.done !== false, leadId: null, leadName: '', at: '', booked: '', sent: false })

// 앱의 기록 종류 → 분류
const TYPE_CAT = { create: 'sales', call: 'sales', book: 'sales', meet: 'sales', contract: 'sales', trial: 'trial', manage: 'partner', order: 'partner', note: null }
const TYPE_N = { create: '발굴 등록', call: '통화', book: '미팅 예약', meet: '미팅', contract: '계약', trial: '예비샵', manage: '관리', order: '주문', note: '메모' }

/** 그날 내가 남긴 기록·일정·끝낸 업무로 일지 항목을 미리 채움 (체크된 상태) */
export function autoItems(uid, date, { activity = [], events = [], jobs = [], stockMoves = [] } = {}) {
  const items = []
  const seen = new Set()
  const add = (text, cat, lead) => { const t = String(text).trim().slice(0, 200); if (!t || seen.has(t)) return; seen.add(t); items.push({ id: newItemId(), sec: lead?.leadId ? 'lead' : 'work', text: t, cat: cat || classify(t), done: true, auto: true, ...(lead?.leadId ? { leadId: lead.leadId, leadName: lead.leadName || '' } : {}) }) }
  for (const a of activity) {
    if (a.by !== uid || String(a.at).slice(0, 10) !== date) continue
    const body = `${a.leadName || ''} ${TYPE_N[a.type] || '기록'}${a.text ? ` — ${String(a.text).slice(0, 80)}` : ''}`
    add(body, TYPE_CAT[a.type] || classify(body), a)
  }
  for (const e of events) {
    if (String(e.at || '').slice(0, 10) !== date) continue
    if (e.who && e.who !== 'all' && e.who !== uid) continue   // 내 일정 + 모두의 일정
    add(`${String(e.at || '').slice(11, 16)} ${e.title || '일정'}`.trim(), null)
  }
  for (const j of jobs) {
    if (j.to !== uid || j.status !== 'done' || String(j.doneAt || j.updatedAt || '').slice(0, 10) !== date) continue
    add(`업무 완료 · ${j.title}`, null)
  }
  for (const m of stockMoves) {
    if (m.by !== uid || String(m.date || m.at || '').slice(0, 10) !== date) continue
    add(`${m.kind === 'in' ? '입고' : '출고'} ${m.item || '미네랄'} ${m.qty || ''}${m.party ? ` · ${m.party}` : ''}`, 'logi', m.leadId ? { leadId: m.leadId, leadName: m.party } : null)
  }
  return items
}

/** 체크된 항목 분류별 개수 */
export function countByCat(items = []) {
  const c = {}
  for (const it of items) if (it.done && it.text?.trim() && !['share', 'next'].includes(it.sec)) c[it.cat || 'etc'] = (c[it.cat || 'etc'] || 0) + 1
  return c
}

/** 저장할 모양으로 정리 — ③·④는 issue·tomorrow 글로도 남김 (브리핑·예전 화면 호환) */
export function journalRow({ uid, name, date, items = [], issue, tomorrow }) {
  const clean = items.filter((i) => String(i.text || '').trim() || i.leadId).slice(0, 80).map((i, k) => {
    const sec = secOf(i)
    const text = String(i.text || '').trim().slice(0, 200)
    return {
      id: String(i.id || `i${k}`).slice(0, 12), sec, text, cat: JCAT[i.cat] ? i.cat : classify(text), done: !!i.done, auto: !!i.auto,
      ...(i.leadId ? { leadId: String(i.leadId), leadName: String(i.leadName || '').slice(0, 40), sent: !!i.sent } : {}),
      ...(sec === 'lead' && i.at ? { at: String(i.at).slice(0, 16), booked: String(i.booked || '').slice(0, 16) } : {}),
      ...(String(i.note || '').trim() ? { note: String(i.note).trim().slice(0, 300) } : {}),
    }
  })
  const join = (sec) => clean.filter((i) => i.sec === sec).map((i) => i.text).join('\n')
  const hasSec = (sec) => items.some((i) => i.sec === sec)
  return {
    uid, name: name || '', date, items: clean, counts: countByCat(clean),
    issue: String(hasSec('share') || issue == null ? join('share') : issue).trim().slice(0, 1000),
    tomorrow: String(hasSec('next') || tomorrow == null ? join('next') : tomorrow).trim().slice(0, 1000),
  }
}

/** 시트 한 줄 = 일지 한 항목 (사람마다 탭: "1. 이소영 업무일지")
 *  상태(진행중·완료) · 참고사항 · 코멘트는 시트에서도 고칠 수 있고, 다시 보내도 시트에서 쓴 값이 지워지지 않아요. */
export const SHEET_HEAD = ['날짜', '구분', '분류', '고객', '내용', '상태', '일정', '참고사항', '코멘트', 'ID']
const STATUS = (i) => (i.sec === 'share' ? '공유' : i.sec === 'next' ? '예정' : i.done ? '완료' : '진행중')
const when = (at) => (at ? `${at.slice(5, 10).replace('-', '/')} ${at.slice(11, 16)}` : '')
export function journalLines(j) {
  const jid = j.id || `${j.uid}_${j.date}`
  const order = Object.fromEntries(JSECS.map((c, k) => [c.k, k]))
  return journalItems(j).map((it, k) => ({ it, k })).sort((a, b) => order[a.it.sec] - order[b.it.sec] || a.k - b.k)
    .map(({ it }, n) => [j.date, JSEC[it.sec].n, ['lead', 'work'].includes(it.sec) ? JCAT[it.cat]?.n || '기타' : '', it.leadName || '', it.at ? `[일정] ${it.text || '미팅'}` : it.text, STATUS(it), when(it.at), it.note || '', '', `${jid}#${String(n).padStart(2, '0')}#${it.id}`])
}
/** 탭 순서 — 이 순서로 번호를 붙이고, 없는 사람은 뒤에 */
export const JOURNAL_ORDER = ['이소영', '이자원', '황은경', '김현수']
export function journalTabs(names = []) {
  const rest = [...new Set(names)].filter((n) => !JOURNAL_ORDER.includes(n))
  return [...JOURNAL_ORDER.map((name, k) => ({ name, no: k + 1 })).filter((x) => names.includes(x.name)), ...rest.map((name, k) => ({ name, no: JOURNAL_ORDER.length + k + 1 }))]
    .map(({ name, no }) => ({ name, tab: `${no}. ${name} 업무일지` }))
}

// 0. 분류별 요약 — 사람 × 월마다 8가지 분류 개수 (체크한 항목만)
export const JSUM_HEAD = ['이름', '월', '일지 쓴 날', ...JCATS.map((c) => `${c.n} (${c.dept})`), '합계', '공유·이슈 건수']
export function journalSummary(journals = []) {
  const by = {}
  for (const j of journals) {
    const key = `${j.name || j.uid}|${String(j.date).slice(0, 7)}`
    const o = (by[key] ||= { name: j.name || j.uid, month: String(j.date).slice(0, 7), days: 0, c: {}, issues: 0 })
    o.days++
    for (const [k, n] of Object.entries(j.counts || countByCat(j.items))) o.c[k] = (o.c[k] || 0) + n
    if (j.issue) o.issues++
  }
  return Object.values(by).sort((a, b) => b.month.localeCompare(a.month) || a.name.localeCompare(b.name, 'ko'))
    .map((o) => [o.name, o.month, o.days, ...JCATS.map((c) => o.c[c.k] || 0), Object.values(o.c).reduce((a, b) => a + b, 0), o.issues])
}

const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
/** 엑셀·구글 시트에서 한글이 안 깨지게 BOM 포함 CSV */
export function journalCsv(journals = []) {
  const lines = [['이름', ...SHEET_HEAD.slice(0, -2)], ...journals.slice().sort((a, b) => (a.date === b.date ? String(a.name).localeCompare(String(b.name), 'ko') : a.date.localeCompare(b.date))).flatMap((j) => journalLines(j).map((r) => [j.name || '', ...r.slice(0, -2)]))]
  return '﻿' + lines.map((r) => r.map(q).join(',')).join('\r\n')
}

/** 고객별로 모아 보기 — 고객이 연결된 체크 항목만, 최근 순 */
export function journalByCustomer(journals = []) {
  const m = {}
  for (const j of journals) for (const it of j.items || []) {
    if (!it.leadId || (!it.done && !it.at)) continue
    const g = (m[it.leadId] ||= { leadId: it.leadId, leadName: it.leadName || '', items: [] })
    g.items.push({ date: j.date, name: j.name || '', text: it.at ? `[일정 ${when(it.at)}] ${it.text || '미팅'}` : it.text, cat: it.cat, auto: !!it.auto })
  }
  return Object.values(m).map((g) => ({ ...g, items: g.items.sort((a, b) => b.date.localeCompare(a.date)) })).sort((a, b) => b.items[0].date.localeCompare(a.items[0].date) || a.leadName.localeCompare(b.leadName, 'ko'))
}

/** 팝업에 띄울 날짜: 오전에 어제 일지가 비어 있으면 어제, 아니면 오늘 */
export function journalDateFor(now, has = () => false) {
  const y = addDays(now.date, -1)
  if (now.hm < 12 * 60 && !has(y)) return y
  return now.date
}
